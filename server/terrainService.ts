import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const execFileAsync = promisify(execFile);

export const KARTVERKET_WCS_BASE_URL =
  'https://wcs.geonorge.no/skwms1/wcs.hoyde-dtm-nhm-25832';
export const PREFERRED_COVERAGE_ID = 'nhm_dtm_topo_25832';
export const TERRAIN_CACHE_ROOT = path.resolve(process.cwd(), '.terrain-cache');

export interface WcsCoverageSummary {
  identifier: string;
  title: string;
  abstractText: string;
  wgs84LowerCorner?: [number, number];
  wgs84UpperCorner?: [number, number];
}

export interface WcsCapabilitiesSummary {
  serviceUrl: string;
  capabilitiesUrl: string;
  serviceTitle: string;
  providerName: string;
  version: string;
  coverages: WcsCoverageSummary[];
  supportedCRSs: string[];
  supportedFormats: string[];
  fetchedAtIso: string;
}

export interface WcsCoverageDescription {
  coverageId: string;
  nativeCrs: string;
  supportedCRSs: string[];
  supportedFormats: string[];
  maxRows: number;
  maxColumns: number;
  envelope25832?: {
    minE: number;
    minN: number;
    maxE: number;
    maxN: number;
  };
}

export interface ToolCheckStatus {
  id: 'gdal' | 'ctb-tile' | 'cesium-viewer';
  name: string;
  available: boolean;
  version?: string;
  details: string;
}

export interface TerrainToolingReport {
  gdalAvailable: boolean;
  ctbAvailable: boolean;
  cesiumViewerAvailable: boolean;
  canGenerateQuantizedMesh: boolean;
  canLoadCesiumTerrainProvider: boolean;
  components: ToolCheckStatus[];
  missingComponents: string[];
}

export interface TerrainPrepareRequest {
  planId: string;
  coverageId?: string;
  bbox25832: {
    minE: number;
    minN: number;
    maxE: number;
    maxN: number;
  };
  bufferMeters: number;
  sourceEpsg: string;
}

export interface TerrainElevationGrid {
  width: number;
  height: number;
  minE: number;
  minN: number;
  maxE: number;
  maxN: number;
  minElevM: number;
  maxElevM: number;
  verticalCrs: string;
  elevations: number[];
}

export interface TerrainPrepareResponse {
  status: 'ready' | 'tooling_missing' | 'out_of_coverage' | 'wcs_error';
  cacheKey: string;
  coverageId: string;
  bbox25832: {
    minE: number;
    minN: number;
    maxE: number;
    maxN: number;
  };
  bufferMeters: number;
  requestedGrid: {
    width: number;
    height: number;
    resolutionMeters: number;
  };
  horizontalCrs: string;
  verticalCrs: string;
  targetQuantizedMeshCrs: string;
  wcsDownloaded: boolean;
  wcsCachedFromDisk: boolean;
  geoTiffBytes?: number;
  tilesCachedFromDisk: boolean;
  tileUrl?: string;
  elevationGrid?: TerrainElevationGrid;
  tooling: TerrainToolingReport;
  capabilities?: WcsCapabilitiesSummary;
  message: string;
}

let cachedCaps: { expiresAt: number; data: WcsCapabilitiesSummary } | null = null;
const cachedDescriptions = new Map<string, { expiresAt: number; data: WcsCoverageDescription }>();

function ensureCacheDir(): void {
  if (!fs.existsSync(TERRAIN_CACHE_ROOT)) {
    fs.mkdirSync(TERRAIN_CACHE_ROOT, { recursive: true });
  }
}

function extractElevationGridFromGeoTiff(
  buf: Buffer,
  fallbackBox: { minE: number; minN: number; maxE: number; maxN: number },
  targetSize = 81
): TerrainElevationGrid | undefined {
  try {
    if (buf.length < 16) return undefined;
    const isLe = buf[0] === 0x49 && buf[1] === 0x49;
    const isBe = buf[0] === 0x4d && buf[1] === 0x4d;
    if (!isLe && !isBe) return undefined;

    const readU16 = (o: number) => (isLe ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
    const readU32 = (o: number) => (isLe ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
    const readF64 = (o: number) => (isLe ? buf.readDoubleLE(o) : buf.readDoubleBE(o));

    if (readU16(2) !== 42) return undefined;
    const ifdOff = readU32(4);
    if (ifdOff + 2 > buf.length) return undefined;
    const tagCount = readU16(ifdOff);

    interface TiffTag {
      type: number;
      cnt: number;
      rawOffset: number;
      inlineVal: number;
    }
    const tags = new Map<number, TiffTag>();
    for (let i = 0; i < tagCount; i++) {
      const e = ifdOff + 2 + i * 12;
      if (e + 12 > buf.length) break;
      const tag = readU16(e);
      const type = readU16(e + 2);
      const cnt = readU32(e + 4);
      const valOff = e + 8;
      const inlineVal = type === 3 && cnt === 1 ? readU16(valOff) : readU32(valOff);
      tags.set(tag, { type, cnt, rawOffset: valOff, inlineVal });
    }

    const readNumberArray = (tagId: number): number[] => {
      const t = tags.get(tagId);
      if (!t) return [];
      const typeSizes: Record<number, number> = { 1: 1, 3: 2, 4: 4, 12: 8 };
      const elemSize = typeSizes[t.type] || 4;
      const totalBytes = elemSize * t.cnt;
      const baseOff = totalBytes <= 4 ? t.rawOffset : t.inlineVal;
      const out: number[] = [];
      for (let i = 0; i < t.cnt; i++) {
        const p = baseOff + i * elemSize;
        if (p + elemSize > buf.length) break;
        if (t.type === 3) out.push(readU16(p));
        else if (t.type === 4) out.push(readU32(p));
        else if (t.type === 12) out.push(readF64(p));
        else out.push(buf[p]);
      }
      return out;
    };

    const imgWidth = tags.get(256)?.inlineVal || 0;
    const imgHeight = tags.get(257)?.inlineVal || 0;
    const bitsPerSample = tags.get(258)?.inlineVal || 32;
    const compression = tags.get(259)?.inlineVal || 1;
    const sampleFormat = tags.get(339)?.inlineVal || 3;
    if (imgWidth < 2 || imgHeight < 2) return undefined;
    if (compression !== 1 && compression !== 8 && compression !== 32946) return undefined;

    let nodataVal: number | undefined;
    const nodataTag = tags.get(42113);
    if (nodataTag && nodataTag.cnt > 1 && nodataTag.inlineVal + nodataTag.cnt <= buf.length) {
      const str = buf
        .toString('ascii', nodataTag.inlineVal, nodataTag.inlineVal + nodataTag.cnt)
        .replace(/\0/g, '')
        .trim();
      const parsed = Number.parseFloat(str);
      if (Number.isFinite(parsed)) nodataVal = parsed;
    }

    const pixelScale = readNumberArray(33550);
    const tiepoint = readNumberArray(33922);

    let minE = fallbackBox.minE;
    let maxN = fallbackBox.maxN;
    let scaleX = (fallbackBox.maxE - fallbackBox.minE) / imgWidth;
    let scaleY = (fallbackBox.maxN - fallbackBox.minN) / imgHeight;

    if (pixelScale.length >= 2 && tiepoint.length >= 6 && pixelScale[0] > 0 && pixelScale[1] > 0) {
      scaleX = pixelScale[0];
      scaleY = pixelScale[1];
      minE = tiepoint[3] - tiepoint[0] * scaleX;
      maxN = tiepoint[4] + tiepoint[1] * scaleY;
    }
    const maxE = minE + imgWidth * scaleX;
    const minN = maxN - imgHeight * scaleY;

    const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
    const readSampleFromBlock = (block: Buffer, idx: number): number => {
      const byteOff = idx * bytesPerSample;
      if (byteOff + bytesPerSample > block.length) return Number.NaN;
      if (sampleFormat === 3 && bytesPerSample === 4) {
        return isLe ? block.readFloatLE(byteOff) : block.readFloatBE(byteOff);
      }
      if (sampleFormat === 2 && bytesPerSample === 2) {
        return isLe ? block.readInt16LE(byteOff) : block.readInt16BE(byteOff);
      }
      if (sampleFormat === 2 && bytesPerSample === 4) {
        return isLe ? block.readInt32LE(byteOff) : block.readInt32BE(byteOff);
      }
      if (bytesPerSample === 2) {
        return isLe ? block.readUInt16LE(byteOff) : block.readUInt16BE(byteOff);
      }
      return Number.NaN;
    };

    const isTiled = tags.has(322) && tags.has(324);
    const tileW = isTiled ? tags.get(322)!.inlineVal : imgWidth;
    const tileH = isTiled ? tags.get(323)!.inlineVal : tags.get(278)?.inlineVal || imgHeight;
    const blockOffsets = readNumberArray(isTiled ? 324 : 273);
    const blockByteCounts = readNumberArray(isTiled ? 325 : 279);
    if (blockOffsets.length === 0) return undefined;

    const blockCache = new Map<number, Buffer>();
    const getBlock = (idx: number): Buffer | null => {
      const hit = blockCache.get(idx);
      if (hit) return hit;
      const off = blockOffsets[idx];
      const len = blockByteCounts[idx] ?? buf.length - off;
      if (off === undefined || off < 0 || off + len > buf.length) return null;
      const raw = buf.subarray(off, off + len);
      const decoded = compression === 8 || compression === 32946 ? zlib.inflateSync(raw) : raw;
      blockCache.set(idx, decoded);
      return decoded;
    };

    const tilesX = Math.ceil(imgWidth / tileW);
    const samplePixel = (col: number, row: number): number => {
      const c = Math.max(0, Math.min(imgWidth - 1, col));
      const r = Math.max(0, Math.min(imgHeight - 1, row));
      const blockIdx = isTiled
        ? Math.floor(r / tileH) * tilesX + Math.floor(c / tileW)
        : Math.floor(r / tileH);
      const block = getBlock(blockIdx);
      if (!block) return Number.NaN;
      const localC = isTiled ? c % tileW : c;
      const localR = r % tileH;
      const z = readSampleFromBlock(block, localR * tileW + localC);
      if (!Number.isFinite(z)) return Number.NaN;
      if (nodataVal !== undefined && Math.abs(z - nodataVal) < 1e-3) return Number.NaN;
      if (z < -500 || z > 9000) return Number.NaN;
      return z;
    };

    // Resample onto regular targetSize x targetSize grid (iy=0 -> minN, iy=targetSize-1 -> maxN)
    const elevations = new Array<number>(targetSize * targetSize);
    let minElevM = Infinity;
    let maxElevM = -Infinity;
    const validSamples: number[] = [];

    for (let iy = 0; iy < targetSize; iy++) {
      const north = minN + (iy / (targetSize - 1)) * (maxN - minN);
      const rawRow = (maxN - north) / scaleY;
      const r0 = Math.max(0, Math.min(imgHeight - 1, Math.floor(rawRow)));
      const r1 = Math.max(0, Math.min(imgHeight - 1, r0 + 1));
      const ty = Math.max(0, Math.min(1, rawRow - r0));

      for (let ix = 0; ix < targetSize; ix++) {
        const east = minE + (ix / (targetSize - 1)) * (maxE - minE);
        const rawCol = (east - minE) / scaleX;
        const c0 = Math.max(0, Math.min(imgWidth - 1, Math.floor(rawCol)));
        const c1 = Math.max(0, Math.min(imgWidth - 1, c0 + 1));
        const tx = Math.max(0, Math.min(1, rawCol - c0));

        const z00 = samplePixel(c0, r0);
        const z10 = samplePixel(c1, r0);
        const z01 = samplePixel(c0, r1);
        const z11 = samplePixel(c1, r1);

        let z: number;
        if (
          Number.isFinite(z00) &&
          Number.isFinite(z10) &&
          Number.isFinite(z01) &&
          Number.isFinite(z11)
        ) {
          const z0 = z00 + (z10 - z00) * tx;
          const z1 = z01 + (z11 - z01) * tx;
          z = z0 + (z1 - z0) * ty;
        } else {
          const finite = [z00, z10, z01, z11].filter(Number.isFinite);
          z = finite.length > 0 ? finite.reduce((a, b) => a + b, 0) / finite.length : Number.NaN;
        }

        const idx = iy * targetSize + ix;
        elevations[idx] = z;
        if (Number.isFinite(z)) {
          validSamples.push(z);
          if (z < minElevM) minElevM = z;
          if (z > maxElevM) maxElevM = z;
        }
      }
    }

    if (validSamples.length === 0 || !Number.isFinite(minElevM)) {
      return undefined;
    }

    const fallbackZ = minElevM;
    for (let i = 0; i < elevations.length; i++) {
      elevations[i] = Number.isFinite(elevations[i])
        ? Number(elevations[i].toFixed(2))
        : Number(fallbackZ.toFixed(2));
    }

    return {
      width: targetSize,
      height: targetSize,
      minE: Number(minE.toFixed(2)),
      minN: Number(minN.toFixed(2)),
      maxE: Number(maxE.toFixed(2)),
      maxN: Number(maxN.toFixed(2)),
      minElevM: Number(minElevM.toFixed(2)),
      maxElevM: Number(maxElevM.toFixed(2)),
      verticalCrs: 'NN2000 (EPSG:5941)',
      elevations,
    };
  } catch {
    return undefined;
  }
}

function extractTagText(xml: string, tagName: string): string | undefined {
  const re = new RegExp(`<(?:[a-z0-9_-]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-z0-9_-]+:)?${tagName}>`, 'i');
  const m = xml.match(re);
  return m ? m[1].trim() : undefined;
}

function extractAllTagTexts(xml: string, tagName: string): string[] {
  const re = new RegExp(`<(?:[a-z0-9_-]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-z0-9_-]+:)?${tagName}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1].trim());
  }
  return out;
}

function parseCornerPair(raw?: string): [number, number] | undefined {
  if (!raw) return undefined;
  const parts = raw.trim().split(/\s+/).map(Number);
  if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
    return [parts[0], parts[1]];
  }
  return undefined;
}

export async function fetchWcsCapabilities(): Promise<WcsCapabilitiesSummary> {
  const now = Date.now();
  if (cachedCaps && cachedCaps.expiresAt > now) {
    return cachedCaps.data;
  }

  const capabilitiesUrl = `${KARTVERKET_WCS_BASE_URL}?service=wcs&request=getcapabilities`;
  const resp = await fetch(capabilitiesUrl, {
    headers: { Accept: 'application/xml, text/xml' },
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    throw new Error(`Kartverket WCS GetCapabilities svara med HTTP ${resp.status}.`);
  }
  const xml = await resp.text();
  if (!xml.includes('Capabilities') && !xml.includes('WCS_Capabilities')) {
    throw new Error('Ugyldig WCS GetCapabilities-respons frå Kartverket.');
  }

  const versionMatch = xml.match(/version="([^"]+)"/i);
  const serviceTitle = extractTagText(xml, 'Title') || 'NHM_DTM_25832';
  const providerName = extractTagText(xml, 'ProviderName') || 'Kartverket';

  const summaryBlocks =
    xml.match(/<(?:[a-z0-9_-]+:)?CoverageSummary\b[^>]*>[\s\S]*?<\/(?:[a-z0-9_-]+:)?CoverageSummary>/gi) ||
    [];
  const coverages: WcsCoverageSummary[] = summaryBlocks.map((block) => ({
    identifier: extractTagText(block, 'Identifier') || '',
    title: extractTagText(block, 'Title') || '',
    abstractText: extractTagText(block, 'Abstract') || '',
    wgs84LowerCorner: parseCornerPair(extractTagText(block, 'LowerCorner')),
    wgs84UpperCorner: parseCornerPair(extractTagText(block, 'UpperCorner')),
  })).filter((c) => Boolean(c.identifier));

  const supportedCRSs = Array.from(new Set(extractAllTagTexts(xml, 'SupportedCRS')));
  const supportedFormats = Array.from(new Set(extractAllTagTexts(xml, 'SupportedFormat')));

  const data: WcsCapabilitiesSummary = {
    serviceUrl: KARTVERKET_WCS_BASE_URL,
    capabilitiesUrl,
    serviceTitle,
    providerName,
    version: versionMatch?.[1] || '1.1.2',
    coverages,
    supportedCRSs,
    supportedFormats,
    fetchedAtIso: new Date().toISOString(),
  };

  cachedCaps = { expiresAt: now + 30 * 60 * 1000, data };
  return data;
}

export async function describeWcsCoverage(
  coverageId: string
): Promise<WcsCoverageDescription> {
  if (!/^[a-zA-Z0-9_.-]+$/.test(coverageId)) {
    throw new Error('Ugyldig coverage-identifikator.');
  }

  const now = Date.now();
  const hit = cachedDescriptions.get(coverageId);
  if (hit && hit.expiresAt > now) {
    return hit.data;
  }

  const url = `${KARTVERKET_WCS_BASE_URL}?service=WCS&version=1.0.0&request=DescribeCoverage&coverage=${encodeURIComponent(
    coverageId
  )}`;
  const resp = await fetch(url, {
    headers: { Accept: 'application/xml, text/xml' },
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    throw new Error(`Kartverket DescribeCoverage svara med HTTP ${resp.status}.`);
  }
  const xml = await resp.text();
  if (xml.includes('ServiceExceptionReport')) {
    const errText = extractTagText(xml, 'ServiceException') || 'Ukjend WCS-feil.';
    throw new Error(`Kartverket DescribeCoverage-feil: ${errText}`);
  }

  const rowsRaw = extractTagText(xml, 'rows');
  const colsRaw = extractTagText(xml, 'columns');
  const maxRows = rowsRaw && Number.isFinite(Number(rowsRaw)) ? Number(rowsRaw) : 2160;
  const maxColumns = colsRaw && Number.isFinite(Number(colsRaw)) ? Number(colsRaw) : 3840;

  const posMatches = extractAllTagTexts(xml, 'pos');
  let envelope25832: WcsCoverageDescription['envelope25832'];
  if (posMatches.length >= 2) {
    const p0 = parseCornerPair(posMatches[0]);
    const p1 = parseCornerPair(posMatches[1]);
    // Ensure we select the EPSG:25832 envelope (coordinates > 1000 meters, not lon/lat)
    const epsgPos = posMatches
      .map((p) => parseCornerPair(p))
      .filter((p): p is [number, number] => Boolean(p && p[0] > 1000 && p[1] > 100000));
    if (epsgPos.length >= 2) {
      envelope25832 = {
        minE: epsgPos[0][0],
        minN: epsgPos[0][1],
        maxE: epsgPos[1][0],
        maxN: epsgPos[1][1],
      };
    } else if (p0 && p1 && p0[0] > 1000) {
      envelope25832 = { minE: p0[0], minN: p0[1], maxE: p1[0], maxN: p1[1] };
    }
  }

  const data: WcsCoverageDescription = {
    coverageId,
    nativeCrs: extractTagText(xml, 'nativeCRSs') || 'EPSG:25832',
    supportedCRSs: Array.from(new Set(extractAllTagTexts(xml, 'requestResponseCRSs'))),
    supportedFormats: Array.from(new Set(extractAllTagTexts(xml, 'formats'))),
    maxRows,
    maxColumns,
    envelope25832,
  };

  cachedDescriptions.set(coverageId, { expiresAt: now + 30 * 60 * 1000, data });
  return data;
}

async function probeBinary(
  cmd: string,
  args: string[]
): Promise<{ available: boolean; version?: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: 3000,
    });
    const out = (stdout || stderr || '').trim().split('\n')[0];
    return { available: true, version: out || 'tilgjengeleg' };
  } catch {
    return { available: false };
  }
}

export async function detectTerrainTooling(): Promise<TerrainToolingReport> {
  const [gdalWarpProbe, gdalInfoProbe, ctbProbe] = await Promise.all([
    probeBinary('gdalwarp', ['--version']),
    probeBinary('gdalinfo', ['--version']),
    probeBinary('ctb-tile', ['--version']),
  ]);

  const gdalAvailable = gdalWarpProbe.available && gdalInfoProbe.available;
  const ctbAvailable = ctbProbe.available;

  // Check whether CesiumJS (CesiumTerrainProvider) is installed in the frontend dependencies
  let cesiumViewerAvailable = false;
  try {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
      dependencies?: Record<string, string>;
    };
    cesiumViewerAvailable = Boolean(pkg.dependencies?.cesium);
  } catch {
    cesiumViewerAvailable = false;
  }

  const components: ToolCheckStatus[] = [
    {
      id: 'gdal',
      name: 'GDAL (gdalwarp / gdalinfo)',
      available: gdalAvailable,
      version: gdalWarpProbe.version,
      details: gdalAvailable
        ? 'Klar til reprojisering (EPSG:25832 → EPSG:4326) og høgdesjekk av GeoTIFF frå WCS.'
        : 'Manglar på tenaren. Krevst for å lese, reprojisere og klargjere Kartverket GeoTIFF-raster.',
    },
    {
      id: 'ctb-tile',
      name: 'Cesium Terrain Builder (ctb-tile)',
      available: ctbAvailable,
      version: ctbProbe.version,
      details: ctbAvailable
        ? 'Klar til å generere quantized-mesh .terrain-fliser og layer.json.'
        : 'Manglar på tenaren. Krevst for å konvertere høgderaster til Cesium quantized-mesh terrain tiles.',
    },
    {
      id: 'cesium-viewer',
      name: 'CesiumJS (CesiumTerrainProvider)',
      available: cesiumViewerAvailable,
      details: cesiumViewerAvailable
        ? 'CesiumJS er installert for vising av quantized-mesh terrengfliser.'
        : 'Applikasjonen nyttar Three.js (Plankart3D) og har ikkje CesiumJS / CesiumTerrainProvider installert.',
    },
  ];

  const missingComponents = components
    .filter((c) => !c.available)
    .map((c) => c.name);

  return {
    gdalAvailable,
    ctbAvailable,
    cesiumViewerAvailable,
    canGenerateQuantizedMesh: gdalAvailable && ctbAvailable,
    canLoadCesiumTerrainProvider: cesiumViewerAvailable,
    components,
    missingComponents,
  };
}

export async function prepareKartverketTerrain(
  req: TerrainPrepareRequest
): Promise<TerrainPrepareResponse> {
  const { bbox25832, bufferMeters } = req;
  const minE = Number(bbox25832.minE);
  const minN = Number(bbox25832.minN);
  const maxE = Number(bbox25832.maxE);
  const maxN = Number(bbox25832.maxN);

  if (
    ![minE, minN, maxE, maxN].every(Number.isFinite) ||
    maxE <= minE ||
    maxN <= minN
  ) {
    throw new Error('Ugyldig geografisk avgrensing (BBOX) for terrengførespurnad.');
  }

  const spanE = maxE - minE;
  const spanN = maxN - minN;
  if (spanE > 25000 || spanN > 25000) {
    throw new Error('Planområdet med buffer er større enn maksgrensa på 25 × 25 km.');
  }

  const [capabilities, tooling] = await Promise.all([
    fetchWcsCapabilities(),
    detectTerrainTooling(),
  ]);

  const requestedCoverage = req.coverageId || PREFERRED_COVERAGE_ID;
  const validCoverage = capabilities.coverages.find(
    (c) => c.identifier === requestedCoverage
  );
  const coverageId = validCoverage ? validCoverage.identifier : PREFERRED_COVERAGE_ID;

  const desc = await describeWcsCoverage(coverageId);

  // Compute grid size targeting ~1m native resolution, respecting WCS dimension limits
  const scaleFactor = Math.max(
    1,
    spanE / Math.max(1, desc.maxColumns),
    spanN / Math.max(1, desc.maxRows)
  );
  const width = Math.max(16, Math.min(desc.maxColumns, Math.round(spanE / scaleFactor)));
  const height = Math.max(16, Math.min(desc.maxRows, Math.round(spanN / scaleFactor)));
  const resolutionMeters = Number(Math.max(spanE / width, spanN / height).toFixed(2));

  const roundedBox = {
    minE: Number(minE.toFixed(2)),
    minN: Number(minN.toFixed(2)),
    maxE: Number(maxE.toFixed(2)),
    maxN: Number(maxN.toFixed(2)),
  };

  const cacheKey = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        coverageId,
        bbox: roundedBox,
        width,
        height,
        crs: 'EPSG:25832',
        vertical: 'NN2000',
      })
    )
    .digest('hex')
    .slice(0, 24);

  const entryDir = path.resolve(TERRAIN_CACHE_ROOT, cacheKey);
  const rawTifPath = path.resolve(entryDir, 'dtm_25832.tif');
  const gridJsonPath = path.resolve(entryDir, 'grid_81.json');
  const warpedTifPath = path.resolve(entryDir, 'dtm_4326_ellipsoid.tif');
  const tilesDir = path.resolve(entryDir, 'tiles');
  const layerJsonPath = path.resolve(tilesDir, 'layer.json');

  // Verify BBOX falls within Kartverket NHM DTM EPSG:25832 domain
  if (desc.envelope25832) {
    const dom = desc.envelope25832;
    const intersects =
      roundedBox.maxE >= dom.minE &&
      roundedBox.minE <= dom.maxE &&
      roundedBox.maxN >= dom.minN &&
      roundedBox.minN <= dom.maxN;
    if (!intersects) {
      return {
        status: 'out_of_coverage',
        cacheKey,
        coverageId,
        bbox25832: roundedBox,
        bufferMeters,
        requestedGrid: { width, height, resolutionMeters },
        horizontalCrs: 'EPSG:25832 (EUREF89 UTM sone 32N)',
        verticalCrs: 'NN2000 (EPSG:5941)',
        targetQuantizedMeshCrs: 'EPSG:4326 / WGS84 ellipsoidhøgd',
        wcsDownloaded: false,
        wcsCachedFromDisk: false,
        tilesCachedFromDisk: false,
        tooling,
        capabilities,
        message:
          'Planområdet ligg utanfor dekningsområdet til Kartverket NHM DTM (EPSG:25832). Vel Cesium World Terrain som reservekjelde.',
      };
    }
  }

  ensureCacheDir();
  if (!fs.existsSync(entryDir)) {
    fs.mkdirSync(entryDir, { recursive: true });
  }

  const loadOrBuildElevationGrid = (tifBuffer?: Buffer): TerrainElevationGrid | undefined => {
    if (fs.existsSync(gridJsonPath)) {
      try {
        return JSON.parse(fs.readFileSync(gridJsonPath, 'utf-8')) as TerrainElevationGrid;
      } catch {
        // Rebuild from GeoTIFF if cache JSON is corrupted
      }
    }
    const sourceBuf =
      tifBuffer || (fs.existsSync(rawTifPath) ? fs.readFileSync(rawTifPath) : undefined);
    if (!sourceBuf) return undefined;
    const grid = extractElevationGridFromGeoTiff(sourceBuf, roundedBox, 81);
    if (grid) {
      fs.writeFileSync(gridJsonPath, JSON.stringify(grid));
    }
    return grid;
  };

  // Check if quantized-mesh tiles are already cached and valid
  if (fs.existsSync(layerJsonPath)) {
    const tifBytes = fs.existsSync(rawTifPath) ? fs.statSync(rawTifPath).size : undefined;
    const elevationGrid = loadOrBuildElevationGrid();
    return {
      status: 'ready',
      cacheKey,
      coverageId,
      bbox25832: roundedBox,
      bufferMeters,
      requestedGrid: { width, height, resolutionMeters },
      horizontalCrs: 'EPSG:25832 (EUREF89 UTM sone 32N)',
      verticalCrs: 'NN2000 (EPSG:5941)',
      targetQuantizedMeshCrs: 'EPSG:4326 / WGS84 ellipsoidhøgd',
      wcsDownloaded: Boolean(tifBytes),
      wcsCachedFromDisk: Boolean(tifBytes),
      geoTiffBytes: tifBytes,
      tilesCachedFromDisk: true,
      tileUrl: `/api/terrain/tiles/${cacheKey}`,
      elevationGrid,
      tooling,
      capabilities,
      message: 'Quantized-mesh terrengfliser lasta frå mellomlager.',
    };
  }

  // Step 3 & 4: Download GeoTIFF from Kartverket WCS (or reuse cached GeoTIFF)
  let wcsCachedFromDisk = false;
  let geoTiffBytes = 0;
  let tifBuf: Buffer | undefined;

  if (fs.existsSync(rawTifPath) && fs.statSync(rawTifPath).size > 64) {
    wcsCachedFromDisk = true;
    geoTiffBytes = fs.statSync(rawTifPath).size;
  } else {
    const getCoverageUrl =
      `${KARTVERKET_WCS_BASE_URL}?service=WCS&version=1.0.0&request=GetCoverage` +
      `&coverage=${encodeURIComponent(coverageId)}` +
      `&CRS=EPSG:25832` +
      `&BBOX=${roundedBox.minE},${roundedBox.minN},${roundedBox.maxE},${roundedBox.maxN}` +
      `&WIDTH=${width}&HEIGHT=${height}&FORMAT=GeoTIFF`;

    const covResp = await fetch(getCoverageUrl, {
      signal: AbortSignal.timeout(25000),
    });
    if (!covResp.ok) {
      throw new Error(`Kartverket GetCoverage feila med HTTP ${covResp.status}.`);
    }

    const contentType = covResp.headers.get('content-type') || '';
    const arrayBuf = await covResp.arrayBuffer();
    const buf = Buffer.from(arrayBuf);

    // Detect WCS XML ServiceExceptionReport instead of GeoTIFF
    const isTiffMagic =
      buf.length >= 4 &&
      ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
        (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a));

    if (!isTiffMagic || contentType.includes('xml')) {
      const errXml = buf.toString('utf-8').slice(0, 1200);
      const msg = extractTagText(errXml, 'ServiceException') || 'Kartverket returnerte ikkje gyldig GeoTIFF.';
      return {
        status: 'wcs_error',
        cacheKey,
        coverageId,
        bbox25832: roundedBox,
        bufferMeters,
        requestedGrid: { width, height, resolutionMeters },
        horizontalCrs: 'EPSG:25832 (EUREF89 UTM sone 32N)',
        verticalCrs: 'NN2000 (EPSG:5941)',
        targetQuantizedMeshCrs: 'EPSG:4326 / WGS84 ellipsoidhøgd',
        wcsDownloaded: false,
        wcsCachedFromDisk: false,
        tilesCachedFromDisk: false,
        tooling,
        capabilities,
        message: msg,
      };
    }

    tifBuf = buf;
    fs.writeFileSync(rawTifPath, buf);
    geoTiffBytes = buf.length;
    fs.writeFileSync(
      path.resolve(entryDir, 'wcs_meta.json'),
      JSON.stringify(
        {
          planId: req.planId,
          coverageId,
          bbox25832: roundedBox,
          bufferMeters,
          width,
          height,
          resolutionMeters,
          horizontalCrs: 'EPSG:25832',
          verticalCrs: 'NN2000 (EPSG:5941)',
          downloadedAtIso: new Date().toISOString(),
          geoTiffBytes,
        },
        null,
        2
      )
    );
  }

  const elevationGrid = loadOrBuildElevationGrid(tifBuf);

  // Step 5 & 6: Check GDAL + Cesium Terrain Builder availability (NO fabrication if missing!)
  if (!tooling.canGenerateQuantizedMesh) {
    return {
      status: 'tooling_missing',
      cacheKey,
      coverageId,
      bbox25832: roundedBox,
      bufferMeters,
      requestedGrid: { width, height, resolutionMeters },
      horizontalCrs: 'EPSG:25832 (EUREF89 UTM sone 32N)',
      verticalCrs: 'NN2000 (EPSG:5941)',
      targetQuantizedMeshCrs: 'EPSG:4326 / WGS84 ellipsoidhøgd',
      wcsDownloaded: true,
      wcsCachedFromDisk,
      geoTiffBytes,
      tilesCachedFromDisk: false,
      elevationGrid,
      tooling,
      capabilities,
      message: elevationGrid
        ? `GeoTIFF frå Kartverket WCS (${(geoTiffBytes / 1024).toFixed(1)} KB, kote ${elevationGrid.minElevM.toFixed(1)}–${elevationGrid.maxElevM.toFixed(1)} m) er henta inn i Three.js-visinga, men Cesium quantized-mesh konvertering manglar: ${tooling.missingComponents.join(', ')}.`
        : `GeoTIFF frå Kartverket WCS (${(geoTiffBytes / 1024).toFixed(1)} KB) er lasta ned og mellomlagra, men konvertering til Cesium quantized-mesh kan ikkje fullførast fordi følgjande komponentar manglar: ${tooling.missingComponents.join(', ')}.`,
    };
  }

  // Run genuine GDAL + ctb-tile pipeline when tooling IS installed
  try {
    if (!fs.existsSync(tilesDir)) {
      fs.mkdirSync(tilesDir, { recursive: true });
    }

    await execFileAsync('gdalwarp', [
      '-overwrite',
      '-s_srs',
      'EPSG:25832',
      '-t_srs',
      'EPSG:4326',
      '-r',
      'bilinear',
      '-dstnodata',
      '-9999',
      '-of',
      'GTiff',
      rawTifPath,
      warpedTifPath,
    ]);

    await execFileAsync('ctb-tile', ['-f', 'Mesh', '-C', '-N', '-o', tilesDir, warpedTifPath]);
    await execFileAsync('ctb-tile', ['-f', 'Mesh', '-l', '-o', tilesDir, warpedTifPath]);

    if (!fs.existsSync(layerJsonPath)) {
      throw new Error('ctb-tile fullførte utan å skrive layer.json.');
    }

    return {
      status: 'ready',
      cacheKey,
      coverageId,
      bbox25832: roundedBox,
      bufferMeters,
      requestedGrid: { width, height, resolutionMeters },
      horizontalCrs: 'EPSG:25832 (EUREF89 UTM sone 32N)',
      verticalCrs: 'NN2000 (EPSG:5941)',
      targetQuantizedMeshCrs: 'EPSG:4326 / WGS84 ellipsoidhøgd',
      wcsDownloaded: true,
      wcsCachedFromDisk,
      geoTiffBytes,
      tilesCachedFromDisk: false,
      tileUrl: `/api/terrain/tiles/${cacheKey}`,
      elevationGrid,
      tooling,
      capabilities,
      message: 'Kartverket DTM konvertert med GDAL og klargjort som quantized-mesh terrengfliser.',
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    throw new Error(`Feil under GDAL / ctb-tile terrengprosessering: ${errMsg}`);
  }
}

export function resolveSafeTerrainTilePath(
  cacheKey: string,
  relativeTilePath: string
): { filePath: string; contentType: string; isGzipped: boolean } | null {
  if (!/^[a-f0-9]{16,64}$/.test(cacheKey)) {
    return null;
  }

  const cleanRel = relativeTilePath.replace(/^\/+/, '');
  if (!cleanRel || cleanRel.includes('..') || cleanRel.includes('\0')) {
    return null;
  }

  const tilesRoot = path.resolve(TERRAIN_CACHE_ROOT, cacheKey, 'tiles');
  const resolved = path.resolve(tilesRoot, cleanRel);
  if (!resolved.startsWith(tilesRoot + path.sep)) {
    return null;
  }

  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return null;
  }

  if (cleanRel.endsWith('.json')) {
    return {
      filePath: resolved,
      contentType: 'application/json; charset=utf-8',
      isGzipped: false,
    };
  }

  if (cleanRel.endsWith('.terrain')) {
    const head = Buffer.alloc(2);
    const fd = fs.openSync(resolved, 'r');
    try {
      fs.readSync(fd, head, 0, 2, 0);
    } finally {
      fs.closeSync(fd);
    }
    const isGzipped = head[0] === 0x1f && head[1] === 0x8b;
    return {
      filePath: resolved,
      contentType: 'application/vnd.quantized-mesh',
      isGzipped,
    };
  }

  return null;
}
