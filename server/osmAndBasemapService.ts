import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { TERRAIN_CACHE_ROOT } from './terrainService.ts';

export type BasemapLayerId = 'ortofoto' | 'topograatone' | 'topo';

export interface OsmBuildingFeature {
  id: string;
  buildingType: string;
  name?: string;
  bygningsnr?: string;
  levels?: number;
  heightM: number;
  heightSource: 'osm-height' | 'osm-levels' | 'estimert';
  roofShape?: string;
  outerRingWgs84: Array<[number, number]>; // [lon, lat]
  innerRingsWgs84: Array<Array<[number, number]>>;
}

export interface OsmBuildingsResponse {
  buildings: OsmBuildingFeature[];
  totalCount: number;
  cached: boolean;
  fetchedAtIso: string;
  bboxWgs84: {
    minLon: number;
    minLat: number;
    maxLon: number;
    maxLat: number;
  };
}

const ALLOWED_BASEMAP_LAYERS = new Set<BasemapLayerId>(['ortofoto', 'topograatone', 'topo']);
const OSM_CACHE_TTL_MS = 30 * 60 * 1000;

function ensureSubdir(sub: string): string {
  const dir = path.resolve(TERRAIN_CACHE_ROOT, sub);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function estimateBuildingHeight(
  tags: Record<string, string>
): { heightM: number; levels?: number; heightSource: OsmBuildingFeature['heightSource'] } {
  const rawHeight = tags.height || tags['building:height'];
  if (rawHeight) {
    const parsed = Number.parseFloat(String(rawHeight).replace(',', '.').replace(/[^0-9.]/g, ''));
    if (Number.isFinite(parsed) && parsed >= 1.5 && parsed <= 200) {
      const levelsRaw = tags['building:levels'];
      const levelsNum = levelsRaw ? Number.parseInt(levelsRaw, 10) : undefined;
      return {
        heightM: Number(parsed.toFixed(1)),
        levels: levelsNum && Number.isFinite(levelsNum) ? levelsNum : undefined,
        heightSource: 'osm-height',
      };
    }
  }

  const rawLevels = tags['building:levels'];
  if (rawLevels) {
    const levelsNum = Number.parseInt(rawLevels, 10);
    if (Number.isFinite(levelsNum) && levelsNum >= 1 && levelsNum <= 60) {
      return {
        heightM: Number((levelsNum * 3.1 + 0.8).toFixed(1)),
        levels: levelsNum,
        heightSource: 'osm-levels',
      };
    }
  }

  const bType = (tags.building || 'yes').toLowerCase();
  if (bType === 'garage' || bType === 'garages' || bType === 'shed' || bType === 'cabin' || bType === 'hut') {
    return { heightM: 3.4, heightSource: 'estimert' };
  }
  if (bType === 'house' || bType === 'detached' || bType === 'semidetached_house' || bType === 'terrace') {
    return { heightM: 6.5, heightSource: 'estimert' };
  }
  if (bType === 'apartments' || bType === 'civic' || bType === 'public' || bType === 'school' || bType === 'office') {
    return { heightM: 10.5, heightSource: 'estimert' };
  }
  if (bType === 'commercial' || bType === 'retail' || bType === 'industrial' || bType === 'warehouse') {
    return { heightM: 8.5, heightSource: 'estimert' };
  }
  return { heightM: 7.0, heightSource: 'estimert' };
}

interface OsmRawNode {
  type: 'node';
  id: number;
  lon: number;
  lat: number;
}

interface OsmRawWay {
  type: 'way';
  id: number;
  nodes?: number[];
  tags?: Record<string, string>;
}

interface OsmRawRelation {
  type: 'relation';
  id: number;
  members?: Array<{ type: string; ref: number; role: string }>;
  tags?: Record<string, string>;
}

type OsmRawElement = OsmRawNode | OsmRawWay | OsmRawRelation;

function wayNodesToRing(
  nodeIds: number[] | undefined,
  nodeMap: Map<number, [number, number]>
): Array<[number, number]> {
  if (!nodeIds || nodeIds.length < 3) return [];
  const ring: Array<[number, number]> = [];
  for (const nid of nodeIds) {
    const pt = nodeMap.get(nid);
    if (pt) ring.push(pt);
  }
  if (ring.length >= 2) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.abs(first[0] - last[0]) < 1e-8 && Math.abs(first[1] - last[1]) < 1e-8) {
      ring.pop();
    }
  }
  return ring.length >= 3 ? ring : [];
}

function stitchWaySegments(
  segments: Array<Array<[number, number]>>
): Array<Array<[number, number]>> {
  const rings: Array<Array<[number, number]>> = [];
  const remaining = segments.map((s) => [...s]).filter((s) => s.length >= 2);

  const samePt = (a: [number, number], b: [number, number]) =>
    Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;

  while (remaining.length > 0) {
    const current = remaining.shift()!;
    let progressed = true;
    while (progressed && !samePt(current[0], current[current.length - 1])) {
      progressed = false;
      const tail = current[current.length - 1];
      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        if (samePt(tail, cand[0])) {
          current.push(...cand.slice(1));
          remaining.splice(i, 1);
          progressed = true;
          break;
        }
        if (samePt(tail, cand[cand.length - 1])) {
          const rev = [...cand].reverse();
          current.push(...rev.slice(1));
          remaining.splice(i, 1);
          progressed = true;
          break;
        }
      }
    }
    if (current.length >= 2 && samePt(current[0], current[current.length - 1])) {
      current.pop();
    }
    if (current.length >= 3) {
      rings.push(current);
    }
  }
  return rings;
}

export async function fetchOsmBuildings(bbox: {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}): Promise<OsmBuildingsResponse> {
  const minLon = Number(bbox.minLon);
  const minLat = Number(bbox.minLat);
  const maxLon = Number(bbox.maxLon);
  const maxLat = Number(bbox.maxLat);

  if (
    ![minLon, minLat, maxLon, maxLat].every(Number.isFinite) ||
    maxLon <= minLon ||
    maxLat <= minLat ||
    minLon < -180 ||
    maxLon > 180 ||
    minLat < -90 ||
    maxLat > 90
  ) {
    throw new Error('Ugyldig WGS84 BBOX for henting av OSM-bygg.');
  }

  // Clamp span safely to stay well inside OpenStreetMap /api/0.6/map limits (max 0.25 sq deg)
  const spanLon = maxLon - minLon;
  const spanLat = maxLat - minLat;
  if (spanLon > 0.08 || spanLat > 0.08 || spanLon * spanLat > 0.004) {
    throw new Error('Planområdet er for stort til direkte OSM-henting (maks ~5 × 5 km).');
  }

  const rounded = {
    minLon: Number(minLon.toFixed(5)),
    minLat: Number(minLat.toFixed(5)),
    maxLon: Number(maxLon.toFixed(5)),
    maxLat: Number(maxLat.toFixed(5)),
  };

  const cacheDir = ensureSubdir('osm');
  const cacheKey = crypto
    .createHash('sha256')
    .update(JSON.stringify(rounded))
    .digest('hex')
    .slice(0, 20);
  const cacheFile = path.resolve(cacheDir, `osm_${cacheKey}.json`);

  if (fs.existsSync(cacheFile)) {
    try {
      const stat = fs.statSync(cacheFile);
      if (Date.now() - stat.mtimeMs < OSM_CACHE_TTL_MS) {
        const cachedData = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as OsmBuildingsResponse;
        return { ...cachedData, cached: true };
      }
    } catch {
      // Ignore corrupt cache file and refetch
    }
  }

  const url =
    `https://api.openstreetmap.org/api/0.6/map.json?bbox=` +
    `${rounded.minLon},${rounded.minLat},${rounded.maxLon},${rounded.maxLat}`;

  const resp = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Plankart50-PlanViewer/1.0 (+https://geonorge.no)',
    },
    signal: AbortSignal.timeout(18000),
  });

  if (!resp.ok) {
    throw new Error(`OpenStreetMap API svara med HTTP ${resp.status}.`);
  }

  const json = (await resp.json()) as { elements?: OsmRawElement[] };
  const elements = Array.isArray(json.elements) ? json.elements : [];

  const nodeMap = new Map<number, [number, number]>();
  const wayMap = new Map<number, OsmRawWay>();
  const relations: OsmRawRelation[] = [];

  for (const el of elements) {
    if (el.type === 'node' && Number.isFinite(el.lon) && Number.isFinite(el.lat)) {
      nodeMap.set(el.id, [el.lon, el.lat]);
    } else if (el.type === 'way') {
      wayMap.set(el.id, el);
    } else if (el.type === 'relation') {
      relations.push(el);
    }
  }

  const relationWayIds = new Set<number>();
  const buildings: OsmBuildingFeature[] = [];

  // Process multipolygon building relations first
  for (const rel of relations) {
    const tags = rel.tags || {};
    if (!tags.building || tags.building === 'no') continue;

    const outerSegments: Array<Array<[number, number]>> = [];
    const innerSegments: Array<Array<[number, number]>> = [];

    for (const member of rel.members || []) {
      if (member.type !== 'way') continue;
      const w = wayMap.get(member.ref);
      if (!w || !w.nodes) continue;
      relationWayIds.add(w.id);

      const pts: Array<[number, number]> = [];
      for (const nid of w.nodes) {
        const pt = nodeMap.get(nid);
        if (pt) pts.push(pt);
      }
      if (pts.length < 2) continue;
      if (member.role === 'inner') innerSegments.push(pts);
      else outerSegments.push(pts);
    }

    const outerRings = stitchWaySegments(outerSegments);
    if (outerRings.length === 0) continue;
    const innerRings = stitchWaySegments(innerSegments);
    const { heightM, levels, heightSource } = estimateBuildingHeight(tags);

    outerRings.forEach((outerRing, idx) => {
      buildings.push({
        id: `rel/${rel.id}${outerRings.length > 1 ? `#${idx}` : ''}`,
        buildingType: tags.building,
        name: tags.name,
        bygningsnr: tags['ref:bygningsnr'],
        levels,
        heightM,
        heightSource,
        roofShape: tags['roof:shape'],
        outerRingWgs84: outerRing,
        innerRingsWgs84: idx === 0 ? innerRings : [],
      });
    });
  }

  // Process standalone building ways
  for (const way of wayMap.values()) {
    const tags = way.tags || {};
    if (!tags.building || tags.building === 'no') continue;
    if (relationWayIds.has(way.id) && !tags.building) continue;

    const outerRing = wayNodesToRing(way.nodes, nodeMap);
    if (outerRing.length < 3) continue;
    const { heightM, levels, heightSource } = estimateBuildingHeight(tags);

    buildings.push({
      id: `way/${way.id}`,
      buildingType: tags.building,
      name: tags.name,
      bygningsnr: tags['ref:bygningsnr'],
      levels,
      heightM,
      heightSource,
      roofShape: tags['roof:shape'],
      outerRingWgs84: outerRing,
      innerRingsWgs84: [],
    });
  }

  const responsePayload: OsmBuildingsResponse = {
    buildings,
    totalCount: buildings.length,
    cached: false,
    fetchedAtIso: new Date().toISOString(),
    bboxWgs84: rounded,
  };

  try {
    fs.writeFileSync(cacheFile, JSON.stringify(responsePayload));
  } catch {
    // Non-fatal cache write error
  }

  return responsePayload;
}

export async function fetchBasemapImageBuffer(params: {
  layer: BasemapLayerId;
  srs: '25832' | '3857';
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  size?: number;
}): Promise<{ buffer: Buffer; contentType: string }> {
  if (!ALLOWED_BASEMAP_LAYERS.has(params.layer)) {
    throw new Error('Ugyldig bakgrunnskart-lag.');
  }

  const { minX, minY, maxX, maxY } = params;
  if (
    ![minX, minY, maxX, maxY].every(Number.isFinite) ||
    maxX <= minX ||
    maxY <= minY
  ) {
    throw new Error('Ugyldig BBOX for bakgrunnskart.');
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  if (spanX < 10 || spanY < 10 || spanX > 50000 || spanY > 50000) {
    throw new Error('BBOX-storleik for bakgrunnskart er utanfor tillate område (10 m – 50 km).');
  }

  const pxSize = Math.max(512, Math.min(1536, Math.round(params.size || 1280)));
  const rounded = {
    layer: params.layer,
    srs: params.srs,
    minX: Number(minX.toFixed(2)),
    minY: Number(minY.toFixed(2)),
    maxX: Number(maxX.toFixed(2)),
    maxY: Number(maxY.toFixed(2)),
    pxSize,
  };

  const cacheDir = ensureSubdir('basemaps');
  const cacheKey = crypto
    .createHash('sha256')
    .update(JSON.stringify(rounded))
    .digest('hex')
    .slice(0, 24);
  const ext = params.layer === 'ortofoto' ? 'jpg' : 'png';
  const cacheFile = path.resolve(cacheDir, `${params.layer}_${cacheKey}.${ext}`);
  const contentType = params.layer === 'ortofoto' ? 'image/jpeg' : 'image/png';

  if (fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 256) {
    return {
      buffer: fs.readFileSync(cacheFile),
      contentType,
    };
  }

  let upstreamUrl: string;
  if (params.layer === 'ortofoto') {
    const sr = params.srs === '3857' ? '3857' : '25832';
    upstreamUrl =
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export` +
      `?bbox=${rounded.minX},${rounded.minY},${rounded.maxX},${rounded.maxY}` +
      `&bboxSR=${sr}&imageSR=${sr}&size=${pxSize},${pxSize}&format=jpg&f=image`;
  } else {
    const wmsLayer = params.layer === 'topograatone' ? 'topograatone' : 'topo';
    const srsCode = params.srs === '3857' ? 'EPSG:3857' : 'EPSG:25832';
    upstreamUrl =
      `https://wms.geonorge.no/skwms1/wms.${wmsLayer}` +
      `?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=${wmsLayer}` +
      `&STYLES=&SRS=${srsCode}` +
      `&BBOX=${rounded.minX},${rounded.minY},${rounded.maxX},${rounded.maxY}` +
      `&WIDTH=${pxSize}&HEIGHT=${pxSize}&FORMAT=image/png`;
  }

  const resp = await fetch(upstreamUrl, {
    headers: {
      'User-Agent': 'Plankart50-PlanViewer/1.0',
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) {
    throw new Error(`Bakgrunnskart-teneste svara med HTTP ${resp.status}.`);
  }

  const arrayBuf = await resp.arrayBuffer();
  const buf = Buffer.from(arrayBuf);

  const isPng =
    buf.length > 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47;
  const isJpeg = buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8;

  if ((ext === 'png' && !isPng) || (ext === 'jpg' && !isJpeg)) {
    throw new Error('Karttenesta returnerte ikkje eit gyldig bilete.');
  }

  try {
    fs.writeFileSync(cacheFile, buf);
  } catch {
    // Ignore cache write errors
  }

  return { buffer: buf, contentType };
}
