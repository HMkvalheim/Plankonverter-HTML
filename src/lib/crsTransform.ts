import type { ParsedSosiPlan } from '../types/plan5';

export interface PlanGeographicExtent {
  sourceKoordsys: number;
  sourceEpsg: string;
  sourceCrsName: string;
  verticalCrs: string;
  planBoundsSource: {
    minE: number;
    minN: number;
    maxE: number;
    maxN: number;
  };
  bufferMeters: number;
  bufferedBounds25832: {
    minE: number;
    minN: number;
    maxE: number;
    maxN: number;
  };
  bufferedBoundsWgs84: {
    minLon: number;
    minLat: number;
    maxLon: number;
    maxLat: number;
  };
  widthMeters: number;
  heightMeters: number;
  crsSupportedForWcs: boolean;
}

const GRS80_A = 6378137.0;
const GRS80_F = 1 / 298.257222101;
const GRS80_E2 = 2 * GRS80_F - GRS80_F * GRS80_F;
const GRS80_EP2 = GRS80_E2 / (1 - GRS80_E2);

function tmToLonLat(
  easting: number,
  northing: number,
  lon0Deg: number,
  k0: number,
  falseEasting: number,
  falseNorthing = 0
): [number, number] {
  const x = easting - falseEasting;
  const y = northing - falseNorthing;

  const m = y / k0;
  const e1 = (1 - Math.sqrt(1 - GRS80_E2)) / (1 + Math.sqrt(1 - GRS80_E2));
  const mu =
    m /
    (GRS80_A *
      (1 - GRS80_E2 / 4 - (3 * GRS80_E2 ** 2) / 64 - (5 * GRS80_E2 ** 3) / 256));

  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);

  const sinPhi1 = Math.sin(phi1);
  const cosPhi1 = Math.cos(phi1);
  const tanPhi1 = Math.tan(phi1);

  const n1 = GRS80_A / Math.sqrt(1 - GRS80_E2 * sinPhi1 * sinPhi1);
  const t1 = tanPhi1 * tanPhi1;
  const c1 = GRS80_EP2 * cosPhi1 * cosPhi1;
  const r1 = (GRS80_A * (1 - GRS80_E2)) / Math.pow(1 - GRS80_E2 * sinPhi1 * sinPhi1, 1.5);
  const d = x / (n1 * k0);

  const latRad =
    phi1 -
    ((n1 * tanPhi1) / r1) *
      ((d * d) / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * GRS80_EP2) * d ** 4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * GRS80_EP2 - 3 * c1 * c1) * d ** 6) /
          720);

  const lon0Rad = (lon0Deg * Math.PI) / 180;
  const lonRad =
    lon0Rad +
    (d -
      ((1 + 2 * t1 + c1) * d ** 3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * GRS80_EP2 + 24 * t1 * t1) * d ** 5) / 120) /
      cosPhi1;

  return [(lonRad * 180) / Math.PI, (latRad * 180) / Math.PI];
}

function lonLatToTm(
  lonDeg: number,
  latDeg: number,
  lon0Deg: number,
  k0: number,
  falseEasting: number,
  falseNorthing = 0
): [number, number] {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const lon0 = (lon0Deg * Math.PI) / 180;

  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const tanLat = Math.tan(lat);

  const n = GRS80_A / Math.sqrt(1 - GRS80_E2 * sinLat * sinLat);
  const t = tanLat * tanLat;
  const c = GRS80_EP2 * cosLat * cosLat;
  const a = cosLat * (lon - lon0);

  const m =
    GRS80_A *
    ((1 - GRS80_E2 / 4 - (3 * GRS80_E2 ** 2) / 64 - (5 * GRS80_E2 ** 3) / 256) * lat -
      ((3 * GRS80_E2) / 8 + (3 * GRS80_E2 ** 2) / 32 + (45 * GRS80_E2 ** 3) / 1024) *
        Math.sin(2 * lat) +
      ((15 * GRS80_E2 ** 2) / 256 + (45 * GRS80_E2 ** 3) / 1024) * Math.sin(4 * lat) -
      ((35 * GRS80_E2 ** 3) / 3072) * Math.sin(6 * lat));

  const easting =
    falseEasting +
    k0 *
      n *
      (a +
        ((1 - t + c) * a ** 3) / 6 +
        ((5 - 18 * t + t * t + 72 * c - 58 * GRS80_EP2) * a ** 5) / 120);

  const northing =
    falseNorthing +
    k0 *
      (m +
        n *
          tanLat *
          ((a * a) / 2 +
            ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24 +
            ((61 - 58 * t + t * t + 600 * c - 330 * GRS80_EP2) * a ** 6) / 720));

  return [easting, northing];
}

function getTmParamsForKoordsys(koordsys: number): {
  epsg: string;
  lon0: number;
  k0: number;
  falseE: number;
  falseN: number;
} | null {
  // SOSI 22-25 = EUREF89 UTM 32N-35N
  if (koordsys >= 22 && koordsys <= 25) {
    const zone = koordsys + 10; // 32..35
    return {
      epsg: `EPSG:258${zone}`,
      lon0: (zone - 30) * 6 - 3,
      k0: 0.9996,
      falseE: 500000,
      falseN: 0,
    };
  }
  // SOSI 51-60 = EUREF89 NTM sone 5-14 (EPSG:5105-5114)
  if (koordsys >= 51 && koordsys <= 60) {
    const ntmZone = koordsys - 46; // 5..14
    const lon0 = 5.5 + (ntmZone - 5) * 1.0;
    return {
      epsg: `EPSG:${5100 + ntmZone}`,
      lon0,
      k0: 1.0,
      falseE: 100000,
      falseN: 1000000,
    };
  }
  return null;
}

export function computeBufferedExtentEpsg25832(
  plan: ParsedSosiPlan,
  bufferMeters: number
): PlanGeographicExtent {
  const safeBuffer = Math.max(0, Math.min(2000, Math.round(bufferMeters)));
  const { minOst, minNord, maxOst, maxNord } = plan.boundsReal;
  const koordsys = plan.header.koordsys;

  const tmParams = getTmParamsForKoordsys(koordsys);
  let sourceEpsg = koordsys === 84 ? 'EPSG:4326' : tmParams?.epsg || `SOSI:${koordsys}`;
  let crsSupportedForWcs = koordsys === 22 || koordsys === 84 || tmParams !== null;

  let minE25832: number;
  let minN25832: number;
  let maxE25832: number;
  let maxN25832: number;

  if (koordsys === 22) {
    // Already in native EUREF89 UTM 32N (EPSG:25832)
    minE25832 = minOst - safeBuffer;
    minN25832 = minNord - safeBuffer;
    maxE25832 = maxOst + safeBuffer;
    maxN25832 = maxNord + safeBuffer;
  } else if (koordsys === 84) {
    const sw = lonLatToTm(minOst, minNord, 9, 0.9996, 500000, 0);
    const ne = lonLatToTm(maxOst, maxNord, 9, 0.9996, 500000, 0);
    minE25832 = Math.min(sw[0], ne[0]) - safeBuffer;
    minN25832 = Math.min(sw[1], ne[1]) - safeBuffer;
    maxE25832 = Math.max(sw[0], ne[0]) + safeBuffer;
    maxN25832 = Math.max(sw[1], ne[1]) + safeBuffer;
  } else if (tmParams) {
    const corners: Array<[number, number]> = [
      [minOst, minNord],
      [maxOst, minNord],
      [maxOst, maxNord],
      [minOst, maxNord],
    ];
    const pts25832 = corners.map(([e, n]) => {
      const [lon, lat] = tmToLonLat(e, n, tmParams.lon0, tmParams.k0, tmParams.falseE, tmParams.falseN);
      return lonLatToTm(lon, lat, 9, 0.9996, 500000, 0);
    });
    minE25832 = Math.min(...pts25832.map((p) => p[0])) - safeBuffer;
    minN25832 = Math.min(...pts25832.map((p) => p[1])) - safeBuffer;
    maxE25832 = Math.max(...pts25832.map((p) => p[0])) + safeBuffer;
    maxN25832 = Math.max(...pts25832.map((p) => p[1])) + safeBuffer;
  } else {
    crsSupportedForWcs = false;
    sourceEpsg = `Ukjend (${koordsys})`;
    minE25832 = minOst - safeBuffer;
    minN25832 = minNord - safeBuffer;
    maxE25832 = maxOst + safeBuffer;
    maxN25832 = maxNord + safeBuffer;
  }

  const [swLon, swLat] = tmToLonLat(minE25832, minN25832, 9, 0.9996, 500000, 0);
  const [neLon, neLat] = tmToLonLat(maxE25832, maxN25832, 9, 0.9996, 500000, 0);

  return {
    sourceKoordsys: koordsys,
    sourceEpsg,
    sourceCrsName: plan.header.koordsysBeskrivelse,
    verticalCrs: 'NN2000 (EPSG:5941)',
    planBoundsSource: {
      minE: Number(minOst.toFixed(2)),
      minN: Number(minNord.toFixed(2)),
      maxE: Number(maxOst.toFixed(2)),
      maxN: Number(maxNord.toFixed(2)),
    },
    bufferMeters: safeBuffer,
    bufferedBounds25832: {
      minE: Number(minE25832.toFixed(2)),
      minN: Number(minN25832.toFixed(2)),
      maxE: Number(maxE25832.toFixed(2)),
      maxN: Number(maxN25832.toFixed(2)),
    },
    bufferedBoundsWgs84: {
      minLon: Number(Math.min(swLon, neLon).toFixed(6)),
      minLat: Number(Math.min(swLat, neLat).toFixed(6)),
      maxLon: Number(Math.max(swLon, neLon).toFixed(6)),
      maxLat: Number(Math.max(swLat, neLat).toFixed(6)),
    },
    widthMeters: Number((maxE25832 - minE25832).toFixed(1)),
    heightMeters: Number((maxN25832 - minN25832).toFixed(1)),
    crsSupportedForWcs,
  };
}

export function projectSourceToEpsg25832(
  koordsys: number,
  easting: number,
  northing: number
): [number, number] {
  if (koordsys === 22) {
    return [easting, northing];
  }
  if (koordsys === 84) {
    return lonLatToTm(easting, northing, 9, 0.9996, 500000, 0);
  }
  const tmParams = getTmParamsForKoordsys(koordsys);
  if (tmParams) {
    const [lon, lat] = tmToLonLat(
      easting,
      northing,
      tmParams.lon0,
      tmParams.k0,
      tmParams.falseE,
      tmParams.falseN
    );
    return lonLatToTm(lon, lat, 9, 0.9996, 500000, 0);
  }
  return [easting, northing];
}

export function epsg25832ToLonLat(easting: number, northing: number): [number, number] {
  return tmToLonLat(easting, northing, 9, 0.9996, 500000, 0);
}

const EARTH_RADIUS_3857 = 6378137.0;
const MAX_MERCATOR_LAT = 85.0511287798;

export function lonLatToEpsg3857(lonDeg: number, latDeg: number): [number, number] {
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, latDeg));
  const x = (lonDeg * Math.PI * EARTH_RADIUS_3857) / 180;
  const latRad = (clampedLat * Math.PI) / 180;
  const y = EARTH_RADIUS_3857 * Math.log(Math.tan(Math.PI / 4 + latRad / 2));
  return [x, y];
}

export function sourceXYToLonLat(
  koordsys: number,
  easting: number,
  northing: number
): [number, number] {
  if (koordsys === 84) {
    return [easting, northing];
  }
  const tmParams = getTmParamsForKoordsys(koordsys);
  if (tmParams) {
    return tmToLonLat(
      easting,
      northing,
      tmParams.lon0,
      tmParams.k0,
      tmParams.falseE,
      tmParams.falseN
    );
  }
  return epsg25832ToLonLat(easting, northing);
}

export function lonLatToLocalPlanXY(
  lonDeg: number,
  latDeg: number,
  plan: ParsedSosiPlan
): [number, number] {
  const koordsys = plan.header.koordsys;
  const { centerOst, centerNord } = plan.boundsReal;
  if (koordsys === 84) {
    return [lonDeg - centerOst, latDeg - centerNord];
  }
  const tmParams = getTmParamsForKoordsys(koordsys);
  if (tmParams) {
    const [e, n] = lonLatToTm(
      lonDeg,
      latDeg,
      tmParams.lon0,
      tmParams.k0,
      tmParams.falseE,
      tmParams.falseN
    );
    return [e - centerOst, n - centerNord];
  }
  const [e, n] = lonLatToTm(lonDeg, latDeg, 9, 0.9996, 500000, 0);
  return [e - centerOst, n - centerNord];
}


