import type {
  Coordinate2D,
  ElevationPoint,
  ParsedSosiPlan,
  PlanLine,
  PlanPoint,
  PlanPolygon,
  SosiHeader,
  TerrainContour,
} from '../types/plan5';
import { KOORDSYS_NAVN, lookupFormaal, lookupHensyn } from './kodeverk';

interface RawCoord3D {
  ost: number;
  nord: number;
  hoyde?: number;
}

interface RawSosiRecord {
  kind: string;
  serial: string;
  attributes: Record<string, string[]>;
  coords: RawCoord3D[];
  refTokens: string[];
}

function stripQuotes(val: string): string {
  const t = val.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

function parseNumber(val?: string): number | undefined {
  if (!val) return undefined;
  const cleaned = val.replace(',', '.').replace(/[^0-9.\-]/g, '');
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

function computePolygonArea(ring: Coordinate2D[]): number {
  if (ring.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5;
}

function computeCentroid(ring: Coordinate2D[]): Coordinate2D {
  if (ring.length === 0) return [0, 0];
  let sx = 0;
  let sy = 0;
  for (const [x, y] of ring) {
    sx += x;
    sy += y;
  }
  return [sx / ring.length, sy / ring.length];
}

function pointsClose(a: Coordinate2D, b: Coordinate2D, eps = 0.05): boolean {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) <= eps;
}

function pointInRingReal(x: number, y: number, ring: Coordinate2D[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isContourObjtype(objtype: string, hasHoydeAttr: boolean, has3dCoords: boolean): boolean {
  const u = objtype.toUpperCase();
  if (
    u.includes('HØYDEKURVE') ||
    u.includes('HØJDEKURVE') ||
    u.includes('HOYDEKURVE') ||
    u.includes('FORSENKNING') ||
    u.includes('TERRENGLINJE') ||
    u.includes('KOTEKURVE') ||
    u.includes('DYBDEKURVE') ||
    u.includes('ISOBAT') ||
    u === 'KOTE'
  ) {
    return true;
  }
  // Curves with explicit elevation that are not regulatory boundaries
  const isRegulatoryBoundary =
    u.includes('FORMÅL') ||
    u.includes('FORMAAL') ||
    u.includes('HENSYN') ||
    u.includes('SIKRING') ||
    u.includes('FARE') ||
    u.includes('RP') ||
    u.includes('GRENSE') ||
    u.includes('BESTEMMELSE');
  if (!isRegulatoryBoundary && (hasHoydeAttr || has3dCoords)) {
    return true;
  }
  return false;
}

function isElevationPointObjtype(objtype: string, hasHoydeAttr: boolean, has3dCoords: boolean): boolean {
  const u = objtype.toUpperCase();
  if (
    u.includes('TERRENGPUNKT') ||
    u.includes('HØYDEPUNKT') ||
    u.includes('HOYDEPUNKT') ||
    u.includes('TRIGPUNKT') ||
    u.includes('FASTPUNKT')
  ) {
    return true;
  }
  if (!u.includes('PÅSKRIFT') && !u.includes('RP') && (hasHoydeAttr || has3dCoords)) {
    return true;
  }
  return false;
}

/**
 * Decodes SOSI raw bytes (UTF-8 or ISO-8859-1 / ANSI) into clean text.
 */
export function decodeSosiBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const asciiProbe = new TextDecoder('latin1').decode(bytes.slice(0, Math.min(bytes.length, 4096)));
  if (/UTF-8/i.test(asciiProbe)) {
    return new TextDecoder('utf-8').decode(bytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('iso-8859-1').decode(bytes);
  }
}

export function parseSosiFile(rawText: string, fallbackName = 'Reguleringsplan'): ParsedSosiPlan {
  const warnings: string[] = [];
  const lines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  const records: RawSosiRecord[] = [];
  let current: RawSosiRecord | null = null;
  let readingCoords = false;
  let coordHasZ = false;
  let activeAttrKey: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const commentIdx = rawLine.indexOf('!');
    const line = (commentIdx >= 0 ? rawLine.slice(0, commentIdx) : rawLine).trim();
    if (!line) continue;

    if (line.startsWith('.') && !line.startsWith('..')) {
      readingCoords = false;
      coordHasZ = false;
      activeAttrKey = null;
      const match = line.match(/^\.([A-ZÆØÅ0-9_-]+)\s*(.*)$/i);
      if (match) {
        const kind = match[1].toUpperCase();
        const rest = match[2].replace(':', '').trim();
        if (kind === 'SLUTT') {
          current = null;
          continue;
        }
        current = {
          kind,
          serial: rest,
          attributes: {},
          coords: [],
          refTokens: [],
        };
        records.push(current);
      }
      continue;
    }

    if (!current) continue;

    if (line.startsWith('..') && !line.startsWith('...')) {
      const match = line.match(/^\.\.([A-ZÆØÅ0-9_-]+)\s*(.*)$/i);
      if (match) {
        const key = match[1].toUpperCase();
        const val = match[2].trim();
        activeAttrKey = key;

        if (key === 'NØ' || key === 'NØH') {
          readingCoords = true;
          coordHasZ = key === 'NØH';
          if (val) {
            const nums = val.split(/\s+/).map(Number);
            if (nums.length >= 2 && Number.isFinite(nums[0]) && Number.isFinite(nums[1])) {
              current.coords.push({
                ost: nums[1],
                nord: nums[0],
                hoyde: coordHasZ && nums.length >= 3 && Number.isFinite(nums[2]) ? nums[2] : undefined,
              });
            }
          }
        } else if (key === 'REF') {
          readingCoords = false;
          if (val) {
            const tokens = val.replace(/:/g, ' ').trim().split(/\s+/).filter(Boolean);
            current.refTokens.push(...tokens);
          }
        } else {
          readingCoords = false;
          if (!current.attributes[key]) current.attributes[key] = [];
          if (val) current.attributes[key].push(stripQuotes(val));
        }
      }
      continue;
    }

    if (line.startsWith('...')) {
      readingCoords = false;
      const match = line.match(/^\.{3,}([A-ZÆØÅ0-9_-]+)\s*(.*)$/i);
      if (match) {
        const key = match[1].toUpperCase();
        const val = stripQuotes(match[2]);
        activeAttrKey = key;
        if (!current.attributes[key]) current.attributes[key] = [];
        if (val) current.attributes[key].push(val);
      }
      continue;
    }

    if (readingCoords) {
      const nums = line.split(/\s+/).map(Number);
      if (nums.length >= 2 && Number.isFinite(nums[0]) && Number.isFinite(nums[1])) {
        current.coords.push({
          ost: nums[1],
          nord: nums[0],
          hoyde: coordHasZ && nums.length >= 3 && Number.isFinite(nums[2]) ? nums[2] : undefined,
        });
      }
    } else if (activeAttrKey === 'REF') {
      const tokens = line.replace(/:/g, ' ').trim().split(/\s+/).filter(Boolean);
      current.refTokens.push(...tokens);
    } else if (activeAttrKey) {
      if (!current.attributes[activeAttrKey]) current.attributes[activeAttrKey] = [];
      current.attributes[activeAttrKey].push(stripQuotes(line));
    }
  }

  const hode = records.find((r) => r.kind === 'HODE');
  const getHodeAttr = (keys: string[], def = ''): string => {
    if (!hode) return def;
    for (const k of keys) {
      if (hode.attributes[k]?.length) return hode.attributes[k][0];
    }
    return def;
  };

  const enhet = parseNumber(getHodeAttr(['ENHET'], '0.01')) || 0.01;
  const vertEnhetExplicit = parseNumber(getHodeAttr(['HØYDE-ENHET', 'VERT-ENHET', 'ENHET-H']));
  const koordsys = Math.round(parseNumber(getHodeAttr(['KOORDSYS'], '22')) || 22);

  let origoNord = 0;
  let origoOst = 0;
  const origoStr = getHodeAttr(['ORIGO-NØ', 'ORIGO-NO', 'ORIGO_NØ', 'ORIGO']);
  if (origoStr) {
    const parts = origoStr.trim().split(/\s+/).map(Number);
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      origoNord = parts[0];
      origoOst = parts[1];
    }
  }

  const toRealCoord = (rawOst: number, rawNord: number): Coordinate2D => {
    const ost = origoOst + rawOst * enhet;
    const nord = origoNord + rawNord * enhet;
    return [ost, nord];
  };

  const toRealZ = (rawZ: number): number => {
    if (vertEnhetExplicit !== undefined) return rawZ * vertEnhetExplicit;
    if (enhet < 1 && Math.abs(rawZ) > 2500) return rawZ * enhet;
    return rawZ;
  };

  const planMetaRec = records.find((r) => {
    const obj = (r.attributes['OBJTYPE']?.[0] || '').toUpperCase();
    return obj === 'AREALPLAN' || obj === 'RPOMRÅDE' || obj === 'RPOMRAADE';
  });

  const header: SosiHeader = {
    tegnsett: getHodeAttr(['TEGNSETT'], 'UTF-8'),
    koordsys,
    koordsysBeskrivelse: KOORDSYS_NAVN[koordsys] || `Koordinatsystem ${koordsys}`,
    enhet,
    origoNord,
    origoOst,
    kommunenummer:
      getHodeAttr(['KOMM', 'KOMMUNENUMMER']) ||
      planMetaRec?.attributes['KOMM']?.[0] ||
      planMetaRec?.attributes['KOMMUNENUMMER']?.[0] ||
      '1520',
    kommunenavn: getHodeAttr(['KOMMUNENAVN'], 'Ørsta'),
    planid:
      getHodeAttr(['PLANID', 'NASJONALAREALPLANID']) ||
      planMetaRec?.attributes['PLANID']?.[0] ||
      'PLAN-2025-01',
    plannavn:
      getHodeAttr(['PLANNAVN']) ||
      planMetaRec?.attributes['PLANNAVN']?.[0] ||
      fallbackName,
    plantype:
      getHodeAttr(['PLANTYPE', 'RPPLANTYPE']) ||
      planMetaRec?.attributes['PLANTYPE']?.[0] ||
      '34',
    lovreferanse:
      getHodeAttr(['LOVREF', 'LOVREFERANSE']) ||
      planMetaRec?.attributes['LOVREF']?.[0] ||
      '6',
    omraadeMin: [0, 0],
    omraadeMax: [0, 0],
  };

  const curveMap = new Map<string, Coordinate2D[]>();
  const planLines: PlanLine[] = [];
  const planPoints: PlanPoint[] = [];
  const contours: Omit<TerrainContour, 'localPoints'>[] = [];
  const elevationPoints: Omit<ElevationPoint, 'localPosition'>[] = [];

  for (const rec of records) {
    if (rec.kind === 'KURVE' || rec.kind === 'BUEP') {
      const realPts = rec.coords.map((c) => toRealCoord(c.ost, c.nord));
      if (rec.serial) {
        curveMap.set(rec.serial, realPts);
      }
      const objtype = rec.attributes['OBJTYPE']?.[0] || 'RpGrense';
      const hoydeAttr = parseNumber(
        rec.attributes['HØYDE']?.[0] || rec.attributes['KOTE']?.[0]
      );
      const zValues = rec.coords
        .map((c) => c.hoyde)
        .filter((z): z is number => z !== undefined)
        .map(toRealZ);

      if (
        realPts.length >= 2 &&
        isContourObjtype(objtype, hoydeAttr !== undefined, zValues.length > 0)
      ) {
        const elevM =
          hoydeAttr !== undefined
            ? hoydeAttr
            : zValues.reduce((acc, v) => acc + v, 0) / zValues.length;
        const mod5 = Math.abs(elevM % 5);
        contours.push({
          id: `contour-${rec.serial || contours.length + 1}`,
          elevationM: Number(elevM.toFixed(2)),
          points: realPts,
          isMaster: mod5 < 0.05 || Math.abs(mod5 - 5) < 0.05,
        });
      } else if (realPts.length >= 2) {
        planLines.push({
          id: `line-${rec.serial || planLines.length + 1}`,
          objtype,
          points: realPts,
          localPoints: [],
          subtype: rec.attributes['RPFORMÅLGRENSE']?.[0] || rec.attributes['BESKRIVELSE']?.[0],
        });
      }
    } else if (rec.kind === 'PUNKT' || rec.kind === 'TEKST') {
      if (rec.coords.length > 0) {
        const c0 = rec.coords[0];
        const realPos = toRealCoord(c0.ost, c0.nord);
        const objtype = rec.attributes['OBJTYPE']?.[0] || (rec.kind === 'TEKST' ? 'RpPåskrift' : 'Punkt');
        const hoydeAttr = parseNumber(
          rec.attributes['HØYDE']?.[0] || rec.attributes['KOTE']?.[0] || rec.attributes['MAXHØYDE']?.[0]
        );
        const zVal = c0.hoyde !== undefined ? toRealZ(c0.hoyde) : undefined;
        const elev = hoydeAttr ?? zVal;

        if (
          rec.kind === 'PUNKT' &&
          elev !== undefined &&
          isElevationPointObjtype(objtype, hoydeAttr !== undefined, zVal !== undefined)
        ) {
          elevationPoints.push({
            id: `elev-${rec.serial || elevationPoints.length + 1}`,
            elevationM: Number(elev.toFixed(2)),
            position: realPos,
          });
        }

        planPoints.push({
          id: `pt-${rec.serial || planPoints.length + 1}`,
          objtype,
          position: realPos,
          localPosition: [0, 0],
          text:
            rec.attributes['STRENG']?.[0] ||
            rec.attributes['TEKST']?.[0] ||
            rec.attributes['FELTNAVN']?.[0] ||
            rec.attributes['PÅSKRIFT']?.[0],
          hoyde: elev,
        });
      }
    }
  }

  const rawPolygons: Omit<
    PlanPolygon,
    'localOuterRing' | 'localInnerRings' | 'centroidLocal'
  >[] = [];

  const buildRingsFromRefs = (tokens: string[]): { outer: Coordinate2D[]; inners: Coordinate2D[][] } => {
    const groups: string[][] = [[]];
    let inHole = false;

    for (const rawTok of tokens) {
      if (rawTok === '(') {
        inHole = true;
        groups.push([]);
        continue;
      }
      if (rawTok === ')') {
        inHole = false;
        continue;
      }
      const cleaned = rawTok.replace(/[():]/g, '');
      if (!cleaned) continue;
      if (inHole) {
        groups[groups.length - 1].push(cleaned);
      } else {
        groups[0].push(cleaned);
      }
    }

    const assembleRing = (refList: string[]): Coordinate2D[] => {
      const ring: Coordinate2D[] = [];
      for (const ref of refList) {
        const reversed = ref.startsWith('-');
        const id = reversed ? ref.slice(1) : ref;
        const pts = curveMap.get(id);
        if (!pts || pts.length === 0) continue;
        const ordered = reversed ? [...pts].reverse() : pts;
        for (const p of ordered) {
          if (ring.length === 0 || !pointsClose(ring[ring.length - 1], p, 0.01)) {
            ring.push(p);
          }
        }
      }
      if (ring.length > 2 && pointsClose(ring[0], ring[ring.length - 1], 0.5)) {
        ring.pop();
      }
      return ring;
    };

    const outer = assembleRing(groups[0] || []);
    const inners = groups
      .slice(1)
      .map(assembleRing)
      .filter((r) => r.length >= 3);

    return { outer, inners };
  };

  for (const rec of records) {
    if (rec.kind !== 'FLATE') continue;

    let outer: Coordinate2D[] = [];
    let inners: Coordinate2D[][] = [];

    if (rec.refTokens.length > 0) {
      const built = buildRingsFromRefs(rec.refTokens);
      outer = built.outer;
      inners = built.inners;
    } else if (rec.coords.length >= 3) {
      outer = rec.coords.map((c) => toRealCoord(c.ost, c.nord));
      if (outer.length > 2 && pointsClose(outer[0], outer[outer.length - 1], 0.5)) {
        outer.pop();
      }
    }

    if (outer.length < 3) {
      warnings.push(`Flate ${rec.serial || '?'} manglar gyldig ytre avgrensing.`);
      continue;
    }

    const attr = (keys: string[]): string | undefined => {
      for (const k of keys) {
        if (rec.attributes[k]?.length) return rec.attributes[k][0];
      }
      return undefined;
    };

    const objtype = attr(['OBJTYPE']) || 'RpArealformålOmråde';
    const objUpper = objtype.toUpperCase();

    const formaalKode = attr([
      'RPAREALFORMÅL',
      'RPAREALFORMAAL',
      'AREALFORMÅL',
      'KPAREALFORMÅL',
      'FORMÅL',
    ]);
    const hensynsKode = attr([
      'HENSYNSSONE',
      'HENSYNSONE',
      'HENSYNKODE',
      'HENSYNSKATEGORI',
      'RPHENSYNSSONE',
      'ANGITT_HENSYN',
      'SIKRINGSSONE',
      'FARESONE',
      'STØYSONE',
    ]);

    let category: PlanPolygon['category'] = 'formaal';
    if (objUpper.includes('HENSYN') || objUpper.includes('SIKRING') || objUpper.includes('FARE') || hensynsKode) {
      category = 'hensyn';
    } else if (objUpper.includes('BESTEMMELSE')) {
      category = 'bestemmelse';
    } else if (objUpper === 'RPOMRÅDE' || objUpper === 'RPOMRAADE' || objUpper === 'AREALPLAN') {
      category = 'omraade';
    }

    let explicitFeltkode = attr([
      'FELTNAVN',
      'FELTKODE',
      'BESTEMMELSEOMRÅDENAVN',
      'BESTEMMELSEOMRAADENAVN',
      'BESTEMMELSENAVN',
      'BEST_OMR_NAVN',
      'RPBESTEMMELSEOMRÅDE',
      'HENSYNSONENAVN',
      'HENSYNSSONENAVN',
      'OMRÅDENAVN',
      'NAVN',
      'BETEGNELSE',
      'PÅSKRIFT',
    ]);

    // Spatial RpPåskrift / TEKST point-in-polygon fallback when FELTNAVN/BESTEMMELSEOMRÅDENAVN is stored as text label
    if (!explicitFeltkode && category !== 'omraade') {
      const candidates = planPoints.filter((pt) => {
        if (!pt.text) return false;
        const txt = pt.text.trim();
        if (!txt || txt.length > 24) return false;
        if (!pointInRingReal(pt.position[0], pt.position[1], outer)) return false;
        if (inners.some((hole) => pointInRingReal(pt.position[0], pt.position[1], hole))) return false;
        if (category === 'bestemmelse') {
          return /^#\d+[a-z]?$/i.test(txt) || /^[A-ZÆØÅ_#0-9/-]{1,12}$/i.test(txt);
        }
        return /^[A-Za-zæøåÆØÅ0-9_/#-]{1,16}$/.test(txt);
      });
      if (candidates.length > 0) {
        const preferred =
          category === 'bestemmelse'
            ? candidates.find((c) => /^#\d+/i.test(c.text!.trim())) || candidates[0]
            : candidates[0];
        explicitFeltkode = preferred.text!.trim();
      }
    }

    const feltkode =
      explicitFeltkode ||
      (hensynsKode ? `${hensynsKode}_${rec.serial || rawPolygons.length + 1}` : `F${rec.serial || rawPolygons.length + 1}`);

    const formaalSpec = formaalKode ? lookupFormaal(formaalKode) : undefined;
    const hensynSpec = hensynsKode ? lookupHensyn(hensynsKode) : undefined;

    const explicitHoyde = parseNumber(
      attr(['BYGGEHØYDE', 'MAXHØYDE', 'MAKSHØYDE', 'GESIMSHØYDE', 'MØNEHØYDE', 'HØYDE'])
    );
    const gesimsHoydeMeter = parseNumber(attr(['GESIMSHØYDE']));
    const maxKoteMeter = parseNumber(
      attr(['MAKSKOTE', 'MAXKOTE', 'KOTEHØYDE', 'BYGGEKOTE', 'KOTE'])
    );
    const maxEtasjer = parseNumber(attr(['ETASJER', 'ANTALLETASJER']));
    const utnyttingBYA = parseNumber(
      attr(['UTNYTTINGSGRAD', 'PROSENTBYA', 'BYA', 'GRADAVUTNYTTING'])
    );
    const vertikalnivaa = Math.round(parseNumber(attr(['VERTNIVÅ', 'VERTIKALNIVÅ'])) || 1);

    let maxHoydeMeter: number | undefined;
    let hoydeKilde: PlanPolygon['hoydeKilde'];
    if (explicitHoyde !== undefined && explicitHoyde > 0) {
      maxHoydeMeter = explicitHoyde;
      hoydeKilde = 'sosi';
    } else if (maxEtasjer !== undefined && maxEtasjer > 0) {
      maxHoydeMeter = Number((maxEtasjer * 3.2).toFixed(1));
      hoydeKilde = 'etasjer';
    }

    const eierformRaw = attr(['EIERFORM', 'RPEIERFORM']);
    let eierform = eierformRaw;
    if (!eierform && feltkode.startsWith('o_')) eierform = '1';
    else if (!eierform && feltkode.startsWith('f_')) eierform = '2';

    rawPolygons.push({
      id: `poly-${rec.serial || rawPolygons.length + 1}`,
      sosiId: attr(['SOSI-ID', 'LOKALID']) || rec.serial,
      objtype,
      category,
      formaalKode: formaalSpec?.kode || formaalKode,
      formaalNavn: formaalSpec?.navn,
      hovedformaalKode: formaalSpec?.hovedformaalKode,
      hensynsKode: hensynSpec?.kode || hensynsKode,
      hensynsNavn: hensynSpec?.navn,
      feltkode,
      eierform,
      beskrivelse: attr(['BESKRIVELSE', 'MERKNAD']),
      maxHoydeMeter,
      maxKoteMeter,
      gesimsHoydeMeter,
      maxEtasjer,
      hoydeKilde,
      utnyttingBYA,
      vertikalnivaa,
      outerRing: outer,
      innerRings: inners,
      areaSqm: computePolygonArea(outer) - inners.reduce((acc, r) => acc + computePolygonArea(r), 0),
    });
  }

  let minOst = Infinity;
  let minNord = Infinity;
  let maxOst = -Infinity;
  let maxNord = -Infinity;

  const expandBounds = ([o, n]: Coordinate2D) => {
    if (o < minOst) minOst = o;
    if (o > maxOst) maxOst = o;
    if (n < minNord) minNord = n;
    if (n > maxNord) maxNord = n;
  };

  for (const p of rawPolygons) {
    p.outerRing.forEach(expandBounds);
  }
  for (const l of planLines) {
    l.points.forEach(expandBounds);
  }
  for (const pt of planPoints) {
    expandBounds(pt.position);
  }

  // If no plan geometry was found (e.g. standalone terrain contour SOSI), use contours for bounds
  if (!Number.isFinite(minOst)) {
    for (const c of contours) {
      c.points.forEach(expandBounds);
    }
    for (const ep of elevationPoints) {
      expandBounds(ep.position);
    }
  }

  if (!Number.isFinite(minOst)) {
    minOst = 0;
    maxOst = 100;
    minNord = 0;
    maxNord = 100;
    warnings.push('Ingen geometri funne i SOSI-fila.');
  }

  const centerOst = (minOst + maxOst) * 0.5;
  const centerNord = (minNord + maxNord) * 0.5;

  const toLocal = ([o, n]: Coordinate2D): Coordinate2D => [o - centerOst, n - centerNord];

  const polygons: PlanPolygon[] = rawPolygons.map((p) => {
    const localOuterRing = p.outerRing.map(toLocal);
    const localInnerRings = p.innerRings.map((r) => r.map(toLocal));
    return {
      ...p,
      localOuterRing,
      localInnerRings,
      centroidLocal: computeCentroid(localOuterRing),
    };
  });

  for (const l of planLines) {
    l.localPoints = l.points.map(toLocal);
  }
  for (const pt of planPoints) {
    pt.localPosition = toLocal(pt.position);
  }

  const localContours: TerrainContour[] = contours.map((c) => ({
    ...c,
    localPoints: c.points.map(toLocal),
  }));

  const localElevationPoints: ElevationPoint[] = elevationPoints.map((ep) => ({
    ...ep,
    localPosition: toLocal(ep.position),
  }));

  header.omraadeMin = [minOst, minNord];
  header.omraadeMax = [maxOst, maxNord];

  const formaalPolys = polygons.filter((p) => p.category === 'formaal');
  const hensynPolys = polygons.filter((p) => p.category === 'hensyn');

  const uniqueFeltkoder = Array.from(
    new Set(polygons.filter((p) => p.category !== 'omraade').map((p) => p.feltkode))
  );

  return {
    header,
    polygons,
    lines: planLines,
    points: planPoints,
    contours: localContours,
    elevationPoints: localElevationPoints,
    hasRealContours: localContours.length > 0 || localElevationPoints.length > 0,
    boundsReal: {
      minOst,
      minNord,
      maxOst,
      maxNord,
      centerOst,
      centerNord,
      width: Math.max(maxOst - minOst, 10),
      height: Math.max(maxNord - minNord, 10),
    },
    stats: {
      totalFeatures:
        polygons.length +
        planLines.length +
        planPoints.length +
        localContours.length +
        localElevationPoints.length,
      formaalCount: formaalPolys.length,
      hensynCount: hensynPolys.length,
      contourCount: localContours.length,
      totalAreaSqm: formaalPolys.reduce((acc, p) => acc + Math.max(p.areaSqm, 0), 0),
      uniqueFeltkoder,
    },
    warnings,
  };
}

/**
 * Merges elevation contours and terrain points from a separate FKB SOSI file onto an existing plan.
 */
export function mergeContourSosi(plan: ParsedSosiPlan, contourSosiText: string): ParsedSosiPlan {
  const parsedContours = parseSosiFile(contourSosiText, 'Høgdekoter');
  const { centerOst, centerNord, width, height } = plan.boundsReal;
  const maxReach = Math.max(width, height, 100) * 1.6;
  const toLocal = ([o, n]: Coordinate2D): Coordinate2D => [o - centerOst, n - centerNord];

  const mappedContours: TerrainContour[] = [];
  for (const c of parsedContours.contours) {
    const localPts = c.points.map(toLocal);
    const inRange = localPts.some(
      ([lx, ly]) => Math.abs(lx) <= maxReach && Math.abs(ly) <= maxReach
    );
    if (inRange) {
      mappedContours.push({
        ...c,
        id: `ext-${c.id}`,
        localPoints: localPts,
      });
    }
  }

  // Fallback if contours exist in another local origin / coordinate offset: keep all mapped contours
  const finalContours =
    mappedContours.length > 0
      ? mappedContours
      : parsedContours.contours.map((c) => ({
          ...c,
          id: `ext-${c.id}`,
          localPoints: c.points.map(toLocal),
        }));

  const mappedElevPoints: ElevationPoint[] = parsedContours.elevationPoints.map((ep) => ({
    ...ep,
    id: `ext-${ep.id}`,
    localPosition: toLocal(ep.position),
  }));

  const hasReal = finalContours.length > 0 || mappedElevPoints.length > 0;
  return {
    ...plan,
    contours: finalContours,
    elevationPoints: mappedElevPoints,
    hasRealContours: hasReal || plan.hasRealContours,
    stats: {
      ...plan.stats,
      contourCount: finalContours.length,
    },
  };
}

