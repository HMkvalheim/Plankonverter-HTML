import { EIERFORM_KODEVERK, FORMAAL_KODEVERK, HENSYN_KODEVERK, KOORDSYS_NAVN, lookupFormaal } from './kodeverk';
import {
  expandFeltkodeList,
  extractHeightAndByaFromText,
  findRulesForPolygon,
} from './mergePlanAndRegulations';
import type {
  ParsedSosiPlan,
  PlanPolygon,
  Reguleringsplanbestemmelser,
  TerrainMode,
  TerrainPrepareResult,
} from '../types/plan5';

export type UncertaintyCategory = 'kart' | 'modell3d' | 'foeresegner';
export type UncertaintySeverity = 'hoyg' | 'middels' | 'merknad';

export interface UncertaintyItem {
  id: string;
  category: UncertaintyCategory;
  severity: UncertaintySeverity;
  title: string;
  description: string;
  technicalDetail?: string;
  recommendation: string;
  affectedFeltkoder: string[];
  targetTab?: 'plankart' | 'foeresegner' | 'eksport';
}

export interface ZoneTraceRow {
  id: string;
  feltkode: string;
  category: PlanPolygon['category'];
  kode: string;
  navn: string;
  hasRegulatedHeight: boolean;
  heightSummary: string;
  hoydeKildeLabel: string;
  linkedRuleNumbers: string[];
  hasDirectRuleLink: boolean;
  issueCount: number;
  highestSeverity: UncertaintySeverity | 'ok';
}

export interface UncertaintyReport {
  planId: string;
  plannavn: string;
  generatedAtIso: string;
  items: UncertaintyItem[];
  zoneMatrix: ZoneTraceRow[];
  summary: {
    total: number;
    hoyg: number;
    middels: number;
    merknad: number;
    byCategory: Record<UncertaintyCategory, number>;
    linkedZonesCount: number;
    totalZonesCount: number;
    buildingZonesWithHeightCount: number;
    buildingZonesTotalCount: number;
    terrainSource: 'kartverket-dtm' | 'sosi-koter' | 'syntetisk' | 'ingen';
  };
}

function normalizeCode(code: string): string {
  return code.trim().toLowerCase().replace(/\s+/g, '');
}

function bboxesOverlap(a: PlanPolygon, b: PlanPolygon): boolean {
  const getBox = (ring: [number, number][]) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return { minX, minY, maxX, maxY };
  };
  const ba = getBox(a.localOuterRing);
  const bb = getBox(b.localOuterRing);
  // Shrink slightly to avoid touching-edge false positives
  const eps = 0.5;
  return (
    ba.minX + eps < bb.maxX &&
    ba.maxX - eps > bb.minX &&
    ba.minY + eps < bb.maxY &&
    ba.maxY - eps > bb.minY
  );
}

export function analyzePlanUncertainties(
  basePlan: ParsedSosiPlan,
  enrichedPlan: ParsedSosiPlan,
  bestemmelser: Reguleringsplanbestemmelser | null,
  options?: {
    isAiParsedBestemmelser?: boolean;
    terrainMode?: TerrainMode;
    terrainResult?: TerrainPrepareResult | null;
    confirmedLinkKeys?: Set<string>;
  }
): UncertaintyReport {
  const confirmedKeys = options?.confirmedLinkKeys;
  const items: UncertaintyItem[] = [];
  const nonBoundaryPolys = enrichedPlan.polygons.filter((p) => p.category !== 'omraade');
  const formaalPolys = nonBoundaryPolys.filter((p) => p.category === 'formaal');
  const hensynPolys = nonBoundaryPolys.filter((p) => p.category === 'hensyn');

  // ---------------------------------------------------------------------------
  // 1. KART OG SOSI-GEOMETRI
  // ---------------------------------------------------------------------------

  for (let i = 0; i < basePlan.warnings.length; i++) {
    items.push({
      id: `kart-sosi-warn-${i}`,
      category: 'kart',
      severity: 'hoyg',
      title: 'Åtvaring ved tolking av SOSI-geometri',
      description: basePlan.warnings[i],
      recommendation: 'Kontroller at alle .KURVE-referansar og .FLATE-objekt er komplette i SOSI-fila.',
      affectedFeltkoder: [],
      targetTab: 'eksport',
    });
  }

  const hasPlanBoundary = enrichedPlan.polygons.some((p) => p.category === 'omraade');
  if (!hasPlanBoundary) {
    items.push({
      id: 'kart-no-rpomraade',
      category: 'kart',
      severity: 'middels',
      title: 'Manglar ytre planavgrensing (RpOmråde)',
      description:
        'SOSI-fila inneheld inga flate med OBJTYPE RpOmråde. Planavgrensinga i GML og 3D-kartet byggjer berre på yttergrensene til enkeltflater.',
      recommendation: 'Legg inn ei gyldig RpOmråde-flate i SOSI-fila før endeleg Plan 5.0-eksport.',
      affectedFeltkoder: [],
      targetTab: 'eksport',
    });
  }

  const isGeoreferencedInProjectedCrs =
    basePlan.header.koordsys === 84 ||
    (basePlan.boundsReal.centerOst > 10000 && basePlan.boundsReal.centerNord > 100000);

  if (
    basePlan.header.origoOst === 0 &&
    basePlan.header.origoNord === 0 &&
    !isGeoreferencedInProjectedCrs
  ) {
    items.push({
      id: 'kart-zero-origo',
      category: 'kart',
      severity: 'middels',
      title: 'Manglande eller nullstilt ORIGO-NØ i SOSI-hovud',
      description:
        'ORIGO-NØ er 0 0 og koordinatane ser ut til å vere lokale. Dei kan mangle full georeferering ved samanlikning med Kartverket DTM eller eksterne FKB-koter.',
      technicalDetail: `Koordsys ${basePlan.header.koordsys} · Enhet ${basePlan.header.enhet}`,
      recommendation:
        'Kontroller ..TRANSPAR / ...ORIGO-NØ dersom du kombinerer plankartet med separat FKB-høgdekotefil eller Kartverket WCS.',
      affectedFeltkoder: [],
      targetTab: 'plankart',
    });
  }

  if (!KOORDSYS_NAVN[basePlan.header.koordsys]) {
    items.push({
      id: 'kart-unknown-koordsys',
      category: 'kart',
      severity: 'hoyg',
      title: `Ukjend koordinatsystemkode (${basePlan.header.koordsys})`,
      description:
        'SOSI-koordinatsystemet ligg ikkje i standardtabellen. Ved GML 3.2.1-eksport fell generatoren tilbake til EPSG:25832.',
      technicalDetail: `KOORDSYS ${basePlan.header.koordsys} → fallback EPSG:25832`,
      recommendation: 'Verifiser korrekt EPSG-kode i GML-eksporten før innsending til kommunen.',
      affectedFeltkoder: [],
      targetTab: 'eksport',
    });
  }

  const unknownFormaalPolys = formaalPolys.filter(
    (p) => !p.formaalKode || !FORMAAL_KODEVERK[p.formaalKode]
  );
  if (unknownFormaalPolys.length > 0) {
    items.push({
      id: 'kart-unknown-formaal',
      category: 'kart',
      severity: 'middels',
      title: `${unknownFormaalPolys.length} formålsflate(r) med manglande eller utvida SOSI-kode`,
      description:
        'Formålskoden manglar i det innebygde standardkodeverket. Farge, byggehøgde-klassifisering og GML-skildring er utleidd frå hovudkoden (første siffer).',
      technicalDetail: unknownFormaalPolys
        .map((p) => `${p.feltkode} (${p.formaalKode || 'manglar'})`)
        .join(', '),
      recommendation: 'Kontroller SOSI-attributten ..RPAREALFORMÅL i fana Kodeverk.',
      affectedFeltkoder: unknownFormaalPolys.map((p) => p.feltkode),
      targetTab: 'plankart',
    });
  }

  const unknownHensynPolys = hensynPolys.filter(
    (p) => !p.hensynsKode || !HENSYN_KODEVERK[p.hensynsKode.toUpperCase()]
  );
  if (unknownHensynPolys.length > 0) {
    items.push({
      id: 'kart-unknown-hensyn',
      category: 'kart',
      severity: 'middels',
      title: `${unknownHensynPolys.length} omsynssone(r) utan standardkode`,
      description:
        'Omsynssona nyttar ei kode som ikkje finst i standardoppslaget for PBL § 12-6 og får reservefarge og -kategori.',
      technicalDetail: unknownHensynPolys
        .map((p) => `${p.feltkode} (${p.hensynsKode || 'manglar'})`)
        .join(', '),
      recommendation: 'Kontroller ..HENSYNSSONE / ..HENSYNSKATEGORI i SOSI-fila.',
      affectedFeltkoder: unknownHensynPolys.map((p) => p.feltkode),
      targetTab: 'plankart',
    });
  }

  const autoGeneratedFeltPolys = nonBoundaryPolys.filter((p) => /^F\d+$/.test(p.feltkode));
  if (autoGeneratedFeltPolys.length > 0) {
    items.push({
      id: 'kart-autogen-feltkode',
      category: 'kart',
      severity: 'hoyg',
      title: `${autoGeneratedFeltPolys.length} flate(r) manglar FELTNAVN i SOSI`,
      description:
        'Flata har ikkje ..FELTNAVN eller ..FELTKODE i SOSI-fila og har fått tildelt mellombels namn (F1, F2 ...). Dette hindrar automatisk kopling mot føresegner.',
      technicalDetail: autoGeneratedFeltPolys.map((p) => p.feltkode).join(', '),
      recommendation: 'Legg inn offisielt feltnamn i SOSI eller sjekk koplinga manuelt.',
      affectedFeltkoder: autoGeneratedFeltPolys.map((p) => p.feltkode),
      targetTab: 'plankart',
    });
  }

  const missingEierformPolys = formaalPolys.filter(
    (p) => !p.eierform || !EIERFORM_KODEVERK[p.eierform]
  );
  if (missingEierformPolys.length > 0) {
    items.push({
      id: 'kart-missing-eierform',
      category: 'kart',
      severity: 'merknad',
      title: `${missingEierformPolys.length} formål utan oppgjeven eigarform`,
      description:
        'Eigarform (offentleg, felles eller annan) er ikkje oppgjeven i SOSI eller via prefiks (o_ / f_). GML-eksporten utelèt difor <app:eierform>.',
      technicalDetail: missingEierformPolys.map((p) => p.feltkode).join(', '),
      recommendation: 'Legg inn ..EIERFORM (1, 2 eller 3) dersom kommunen krev dette i Plan 5.0 GML.',
      affectedFeltkoder: missingEierformPolys.map((p) => p.feltkode),
      targetTab: 'eksport',
    });
  }

  const tinyPolys = nonBoundaryPolys.filter((p) => p.areaSqm < 5);
  if (tinyPolys.length > 0) {
    items.push({
      id: 'kart-tiny-polygons',
      category: 'kart',
      severity: 'middels',
      title: `${tinyPolys.length} svært små eller degenererte flater (< 5 m²)`,
      description:
        'Flater med svært lite areal kan skuldast opne kurver eller toppologifeil i SOSI-fila og kan gje artifaktar i 3D-drapering.',
      technicalDetail: tinyPolys
        .map((p) => `${p.feltkode}: ${p.areaSqm.toFixed(1)} m²`)
        .join(', '),
      recommendation: 'Kontroller flateavgrensinga i GIS-verktøy før endeleg godkjenning.',
      affectedFeltkoder: tinyPolys.map((p) => p.feltkode),
      targetTab: 'plankart',
    });
  }

  const invalidLines = enrichedPlan.lines.filter((l) => l.points.length < 2);
  if (invalidLines.length > 0) {
    items.push({
      id: 'kart-invalid-lines',
      category: 'kart',
      severity: 'merknad',
      title: `${invalidLines.length} linjeobjekt manglar fullstendig geometri`,
      description: 'Linjeobjekt med færre enn 2 koordinatpunkt vert utelatne frå GML-eksporten.',
      recommendation: 'Kontroller og evt. slett ufullstendige linjeobjekt i SOSI-grunnlaget.',
      affectedFeltkoder: [],
      targetTab: 'eksport',
    });
  }

  // ---------------------------------------------------------------------------
  // 2. 3D-MODELL OG TERRENG
  // ---------------------------------------------------------------------------

  const hasKartverketDtmGrid =
    options?.terrainMode === 'kartverket-dtm' &&
    Boolean(options?.terrainResult?.elevationGrid);

  if (options?.terrainMode === 'none') {
    items.push({
      id: '3d-terrain-disabled',
      category: 'modell3d',
      severity: 'middels',
      title: 'Terrengmodus sett til «Ingen terreng»',
      description:
        '3D-modellen viser alle formål på eit flatt nullplan utan terrengrelieff. Relative byggehøgder og sol/skugge tek ikkje omsyn til skrånande terreng.',
      recommendation:
        'Vel Kartverket DTM eller Cesium World Terrain i terrengpanelet når høgdekoter eller tenester er tilgjengelege.',
      affectedFeltkoder: [],
      targetTab: 'plankart',
    });
  } else if (
    options?.terrainMode === 'kartverket-dtm' &&
    options?.terrainResult &&
    options.terrainResult.status === 'tooling_missing'
  ) {
    items.push({
      id: '3d-kartverket-tooling-missing',
      category: 'modell3d',
      severity: hasKartverketDtmGrid ? 'merknad' : 'hoyg',
      title: hasKartverketDtmGrid
        ? 'Cesium quantized-mesh flisegenerering manglar serververktøy'
        : 'Kartverket DTM-konvertering til quantized-mesh manglar verktøy',
      description: options.terrainResult.message,
      technicalDetail: `Manglar for Cesium-fliser: ${options.terrainResult.tooling.missingComponents.join(' · ')}`,
      recommendation: hasKartverketDtmGrid
        ? 'Three.js-visinga nyttar ekte Kartverket DTM frå WCS GeoTIFF. Installer GDAL, ctb-tile og CesiumJS dersom du også treng Cesium quantized-mesh fliser.'
        : 'Installer GDAL og cesium-terrain-builder (ctb-tile) på tenaren og bruk CesiumTerrainProvider, eller byt til Cesium World Terrain.',
      affectedFeltkoder: [],
      targetTab: 'plankart',
    });
  }

  if (options?.terrainMode !== 'none' && hasKartverketDtmGrid && options?.terrainResult?.elevationGrid) {
    const g = options.terrainResult.elevationGrid;
    items.push({
      id: '3d-kartverket-dtm-active',
      category: 'modell3d',
      severity: 'merknad',
      title: '3D-terrenget brukar nasjonal høgdemodell frå Kartverket WCS',
      description: `Terrengoverflata er henta direkte frå Kartverket DTM GeoTIFF (nhm_dtm_topo_25832) på eit ${g.width}×${g.height} rutenett i ${g.verticalCrs}.`,
      technicalDetail: `Kote ${g.minElevM.toFixed(1)}–${g.maxElevM.toFixed(1)} m (${g.verticalCrs}) · EPSG:25832`,
      recommendation: 'Høgdene er ekte terrengverdiar frå Kartverket, men bør supplerast med prosjekterte vegdata ved detaljprosjektering.',
      affectedFeltkoder: [],
      targetTab: 'plankart',
    });
  } else if (options?.terrainMode !== 'none' && !enrichedPlan.hasRealContours) {
    items.push({
      id: '3d-synthetic-terrain',
      category: 'modell3d',
      severity: 'hoyg',
      title: 'Syntetisk terrengmodell (ingen høgdekoter funne)',
      description:
        'Det finst ingen høgdekurver (Høydekurve) eller terrengpunkt (Terrengpunkt / NØH) i plankartet, og Kartverket DTM-rutenett er ikkje lasta. 3D-modellen genererer eit kunstig skråplan som berre er illustrativt.',
      recommendation:
        'Aktiver Kartverket DTM i terrengpanelet eller last opp ei separat FKB-høgdekotefil (.sos).',
      affectedFeltkoder: [],
      targetTab: 'plankart',
    });
  } else if (options?.terrainMode !== 'none' && enrichedPlan.hasRealContours) {
    const rawSampleEstimate =
      enrichedPlan.contours.reduce((acc, c) => acc + c.localPoints.length, 0) +
      enrichedPlan.elevationPoints.length;
    const isDownsampled = rawSampleEstimate > 360;
    items.push({
      id: '3d-terrain-interpolation',
      category: 'modell3d',
      severity: isDownsampled ? 'middels' : 'merknad',
      title: 'Terrengoverflate interpolert på 65×65 rutenett (IDW)',
      description: isDownsampled
        ? 'Høgdekurver er nedsampla til maks 360 punkt og glatta med invers avstandsvekting (IDW). Bratte skrentar, murar og lokale søkk mellom kotene vert avrunda.'
        : 'Terrenget er rekonstruert frå SOSI-høgdekurver med invers avstandsvekting (IDW) på eit 65×65 rutenett. Detaljar mellom koteintervalla er estimerte.',
      technicalDetail: `${enrichedPlan.contours.length} høgdekurver · ${enrichedPlan.elevationPoints.length} terrengpunkt`,
      recommendation:
        'Ikkje bruk 3D-modellen åleine for eksakt masseberekning eller prosjektering av drenering.',
      affectedFeltkoder: [],
      targetTab: 'plankart',
    });
  }

  const buildingZonesMissingHeight = formaalPolys.filter((p) => {
    const spec = lookupFormaal(p.formaalKode);
    const hasHeight =
      (p.maxHoydeMeter !== undefined && p.maxHoydeMeter > 0.2) ||
      p.maxKoteMeter !== undefined;
    return spec.isBuildingZone && !hasHeight;
  });

  if (buildingZonesMissingHeight.length > 0) {
    items.push({
      id: '3d-missing-building-height',
      category: 'modell3d',
      severity: 'hoyg',
      title: `${buildingZonesMissingHeight.length} byggeområde manglar regulert høgde`,
      description:
        'Desse formåla er byggeområde, men verken SOSI eller føresegnene inneheld talverdi for maks byggehøgde eller makskote. Felta vert viste flate utan 3D-moglegheitsrom.',
      technicalDetail: buildingZonesMissingHeight.map((p) => p.feltkode).join(', '),
      recommendation:
        'Legg inn maks byggehøgde i fana Føresegner for å synleggjere byggevolumet i 3D.',
      affectedFeltkoder: buildingZonesMissingHeight.map((p) => p.feltkode),
      targetTab: 'foeresegner',
    });
  }

  const floorDerivedPolys = formaalPolys.filter((p) => p.hoydeKilde === 'etasjer');
  if (floorDerivedPolys.length > 0) {
    items.push({
      id: '3d-floor-height-assumption',
      category: 'modell3d',
      severity: 'middels',
      title: `${floorDerivedPolys.length} byggehøgde(r) estimert frå etasjetal`,
      description:
        'Eksakt meterhøgde mangla, så 3D-høgda er berekna med sjablongen 3,2 meter per etasje. Reell møne- eller gesimshøgd kan avvike vesentleg etter takform og etasjehøgd.',
      technicalDetail: floorDerivedPolys
        .map((p) => `${p.feltkode}: ${p.maxEtasjer} etg → ${p.maxHoydeMeter?.toFixed(1)} m`)
        .join(' · '),
      recommendation: 'Kontroller faktisk meterhøgde i planføresegnene og oppdater talverdien ved behov.',
      affectedFeltkoder: floorDerivedPolys.map((p) => p.feltkode),
      targetTab: 'foeresegner',
    });
  }

  const koteOnlyPolys = formaalPolys.filter(
    (p) => p.maxKoteMeter !== undefined && p.maxHoydeMeter === undefined
  );
  if (koteOnlyPolys.length > 0) {
    items.push({
      id: '3d-kote-datum-dependency',
      category: 'modell3d',
      severity: 'middels',
      title: `${koteOnlyPolys.length} felt med makskote (NN2000) utan relativ høgde`,
      description:
        'Byggehøgda er berekna relativt til minste terrenghøgde i modellen. Manglande eller unøyaktige terrengkoter påverkar høgda på 3D-volumet direkte.',
      technicalDetail: koteOnlyPolys
        .map((p) => `${p.feltkode}: kote +${p.maxKoteMeter?.toFixed(1)} m`)
        .join(' · '),
      recommendation: 'Verifiser at SOSI-terrengkotene bruker same høgdedatum (NN2000) som makskota.',
      affectedFeltkoder: koteOnlyPolys.map((p) => p.feltkode),
      targetTab: 'plankart',
    });
  }

  const envelopePolys = formaalPolys.filter(
    (p) =>
      (p.maxHoydeMeter !== undefined && p.maxHoydeMeter > 0.2) ||
      p.maxKoteMeter !== undefined
  );
  const byaPolys = envelopePolys.filter((p) => p.utnyttingBYA !== undefined);
  if (envelopePolys.length > 0) {
    const takformMismatchPolys = bestemmelser
      ? envelopePolys.filter((p) => {
          const r = findRulesForPolygon(p, bestemmelser).formaalRules[0];
          return r?.takform && r.takform !== 'flatt';
        })
      : [];

    items.push({
      id: '3d-envelope-simplification',
      category: 'modell3d',
      severity: 'merknad',
      title: '3D-moglegheitsrom viser maksimalt ytre volum, ikkje konkret bygg',
      description: `Alle ${envelopePolys.length} byggevolum vert ekstruderte over 100 % av formålsflata med flatt tak frå lågaste terrengpunkt til gjennomsnittleg terrenghøgde + makshøgde.${
        byaPolys.length > 0
          ? ` Avgrensing på %-BYA (${byaPolys
              .map((p) => `${p.feltkode}: ${p.utnyttingBYA}%`)
              .join(', ')}) og eventuelle byggegrenser reduserer ikkje fotavtrykket i 3D.`
          : ''
      }${
        takformMismatchPolys.length > 0
          ? ` Oppgjeven takform (saltak/pulttak) for ${takformMismatchPolys
              .map((p) => p.feltkode)
              .join(', ')} vert vist som flatt prisme.`
          : ''
      }`,
      recommendation:
        'Bruk sol- og skyggestudien som eit øvre moglegheitsrom og vurder faktisk BYA og byggegrenser i tillegg.',
      affectedFeltkoder: envelopePolys.map((p) => p.feltkode),
      targetTab: 'plankart',
    });
  }

  const nonGroundPolys = nonBoundaryPolys.filter((p) => p.vertikalnivaa !== 1);
  if (nonGroundPolys.length > 0) {
    items.push({
      id: '3d-vertikalnivaa',
      category: 'modell3d',
      severity: 'middels',
      title: `${nonGroundPolys.length} område med vertikalnivå ulikt «på grunnen»`,
      description:
        'Flater under eller over terrengoverflata (t.d. underjordisk parkering eller bru) vert i 3D-modellen viste på terrengnivå.',
      technicalDetail: nonGroundPolys
        .map((p) => `${p.feltkode} (vertikalnivå ${p.vertikalnivaa})`)
        .join(', '),
      recommendation: 'Kontroller vertikalnivå i eigenskapspanelet eller GML-eksporten.',
      affectedFeltkoder: nonGroundPolys.map((p) => p.feltkode),
      targetTab: 'plankart',
    });
  }

  // Check overlapping hensynssoner over building zones
  if (hensynPolys.length > 0 && envelopePolys.length > 0) {
    const overlappingPairs: string[] = [];
    const affectedOverlapSet = new Set<string>();
    for (const hz of hensynPolys) {
      for (const bp of envelopePolys) {
        if (bboxesOverlap(hz, bp)) {
          overlappingPairs.push(`${hz.feltkode} ∩ ${bp.feltkode}`);
          affectedOverlapSet.add(hz.feltkode);
          affectedOverlapSet.add(bp.feltkode);
        }
      }
    }
    if (overlappingPairs.length > 0) {
      items.push({
        id: '3d-hensyn-overlap',
        category: 'modell3d',
        severity: 'middels',
        title: 'Omsynssoner avgrensar ikkje 3D-byggevolumet automatisk',
        description:
          'Omsynssoner (t.d. flaumfare, skredfare eller støy) vert teikna som gjennomsiktig skravur på bakken og trekkjer ikkje frå areal eller høgde på overlappande byggeområde.',
        technicalDetail: overlappingPairs.slice(0, 6).join(' · ') + (overlappingPairs.length > 6 ? ' ...' : ''),
        recommendation:
          'Kontroller særskilde krav i § 6 / føresegnene for bygging innanfor desse omsynssonene.',
        affectedFeltkoder: Array.from(affectedOverlapSet),
        targetTab: 'foeresegner',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. KOPLING TIL FØRESEGNER
  // ---------------------------------------------------------------------------

  if (!bestemmelser) {
    items.push({
      id: 'reg-none-loaded',
      category: 'foeresegner',
      severity: 'hoyg',
      title: 'Ingen reguleringsføresegner kopla til planen',
      description:
        'Det er ikkje lasta inn PDF- eller tekstføresegner for denne planen. Planbestemmelser XML vert berre syntetisert frå SOSI-hovudet, og 3D-høgder manglar juridisk forankring i føresegnene.',
      recommendation:
        'Last opp reguleringsføresegnene i PDF eller lim inn tekst via «Last opp SOSI og PDF».',
      affectedFeltkoder: [],
      targetTab: 'foeresegner',
    });
  } else {
    if (options?.isAiParsedBestemmelser) {
      items.push({
        id: 'reg-ai-extraction',
        category: 'foeresegner',
        severity: 'middels',
        title: 'Føresegner tolka automatisk frå PDF/tekst',
        description:
          'Paragrafstruktur, feltkodar, byggehøgder og %-BYA er ekstraherte automatisk frå dokumentet. Tolkingsfeil i skanna PDF-ar, tabellar eller samansette feltkodar kan førekome.',
        recommendation:
          'Gå gjennom tala i fana Føresegner og samanlikn med originaldokumentet før endeleg eksport.',
        affectedFeltkoder: [],
        targetTab: 'foeresegner',
      });
    }

    // Header mismatches between SOSI and Bestemmelser
    const sosiPlanId = basePlan.header.planid.trim();
    const regPlanId = bestemmelser.nasjonalArealplanId.planid.trim();
    if (sosiPlanId && regPlanId && sosiPlanId !== regPlanId) {
      items.push({
        id: 'reg-planid-mismatch',
        category: 'foeresegner',
        severity: 'hoyg',
        title: 'Ulik Plan-ID i SOSI og føresegner',
        description:
          'Plan-ID i SOSI-fila samsvarar ikkje med Plan-ID i føresegnene. Dette kan tyde på at filene tilhøyrer ulike planforslag eller versjonar.',
        technicalDetail: `SOSI: ${sosiPlanId} · Føresegner: ${regPlanId}`,
        recommendation: 'Kontroller at rett SOSI-fil og rett føresegndokument er lasta opp.',
        affectedFeltkoder: [],
        targetTab: 'eksport',
      });
    }

    // Unlinked polygons in SOSI (no formaalRules, no hensynRules, and no omraadeRules)
    const unlinkedPolys = nonBoundaryPolys.filter((poly) => {
      if (confirmedKeys?.has(`unlinked:${poly.id}`)) return false;
      const linked = findRulesForPolygon(poly, bestemmelser);
      return (
        linked.formaalRules.length === 0 &&
        linked.hensynRules.length === 0 &&
        linked.omraadeRules.length === 0
      );
    });

    if (unlinkedPolys.length > 0) {
      const hasBuildingUnlinked = unlinkedPolys.some(
        (p) => p.category === 'formaal' && lookupFormaal(p.formaalKode).isBuildingZone
      );
      items.push({
        id: 'reg-unlinked-polygons',
        category: 'foeresegner',
        severity: hasBuildingUnlinked ? 'hoyg' : 'middels',
        title: `${unlinkedPolys.length} felt i plankartet manglar kopla føresegn`,
        description:
          'Desse felta i SOSI-kartet har inga direkte eller felles føresegn knytt til feltkoden sin i Planbestemmelser XML.',
        technicalDetail: unlinkedPolys
          .map((p) => `${p.feltkode} (${p.formaalNavn || p.hensynsNavn || p.objtype})`)
          .join(' · '),
        recommendation:
          'Vel kva føresegn som skal gjelde for felta, eller stadfest at feltet ikkje skal ha eiga føresegn.',
        affectedFeltkoder: unlinkedPolys.map((p) => p.feltkode),
        targetTab: 'foeresegner',
      });
    }

    // Fallback matching via fellesForHovedformaal without explicit feltkode
    const broadFallbackPolys = formaalPolys.filter((poly) => {
      if (confirmedKeys?.has(`broad:${poly.id}`)) return false;
      const normFelt = normalizeCode(poly.feltkode);
      const explicitMatch = bestemmelser.formaalsbestemmelse.some((fb) =>
        expandFeltkodeList(fb.feltkode).some((fk) => normalizeCode(fk) === normFelt)
      );
      if (explicitMatch) return false;
      return bestemmelser.formaalsbestemmelse.some(
        (fb) => fb.fellesForHovedformaal && fb.gjelderHovedformaal?.kode === poly.hovedformaalKode
      );
    });

    if (broadFallbackPolys.length > 0) {
      items.push({
        id: 'reg-broad-hovedformaal-link',
        category: 'foeresegner',
        severity: 'merknad',
        title: `${broadFallbackPolys.length} felt kopla via felles hovedformål`,
        description:
          'Feltkoden står ikkje direkte i paragrafteksten si feltliste, men vart kopla automatisk fordi ei føresegn gjeld felles for hovudformålet.',
        technicalDetail: broadFallbackPolys.map((p) => p.feltkode).join(', '),
        recommendation: 'Verifiser eller vel spesifikk føresegn for felta.',
        affectedFeltkoder: broadFallbackPolys.map((p) => p.feltkode),
        targetTab: 'foeresegner',
      });
    }

    // Orphan feltkoder referenced in regulations that do NOT exist in SOSI polygons
    const sosiFeltSet = new Set(nonBoundaryPolys.map((p) => normalizeCode(p.feltkode)));
    const orphanFeltReferences: Array<{ felt: string; ruleNum: string }> = [];
    const seenOrphanKey = new Set<string>();

    const checkRuleFelts = (
      ruleGroup: string,
      ruleId: string,
      feltList: string[],
      ruleNum: string
    ) => {
      for (const fk of expandFeltkodeList(feltList)) {
        const clean = fk.trim();
        if (!clean) continue;
        const norm = normalizeCode(clean);
        if (confirmedKeys?.has(`orphan:${ruleGroup}:${ruleId}:${norm}`)) continue;
        if (!sosiFeltSet.has(norm)) {
          const key = `${norm}|${ruleNum}`;
          if (!seenOrphanKey.has(key)) {
            seenOrphanKey.add(key);
            orphanFeltReferences.push({ felt: clean, ruleNum });
          }
        }
      }
    };

    bestemmelser.formaalsbestemmelse.forEach((r) =>
      checkRuleFelts('formaal', r.identifikasjon.lokalId, r.feltkode, r.nummerering)
    );
    bestemmelser.hensynsbestemmelse.forEach((r) =>
      checkRuleFelts('hensyn', r.identifikasjon.lokalId, r.feltkode, r.nummerering)
    );
    bestemmelser.omraadebestemmelse.forEach((r) =>
      checkRuleFelts('omraade', r.identifikasjon.lokalId, r.feltkode, r.nummerering)
    );
    bestemmelser.rekkefoelgebestemmelse.forEach((r) =>
      checkRuleFelts('rekkefoelge', r.identifikasjon.lokalId, r.feltkode, r.nummerering)
    );
    bestemmelser.kravOmDetaljregulering.forEach((r) =>
      checkRuleFelts('detalj', r.identifikasjon.lokalId, r.feltkode, r.nummerering)
    );

    if (orphanFeltReferences.length > 0) {
      items.push({
        id: 'reg-orphan-feltkoder',
        category: 'foeresegner',
        severity: 'hoyg',
        title: `${orphanFeltReferences.length} feltreferanse(r) i føresegner manglar i SOSI`,
        description:
          'Føresegnene refererer til feltkodar som ikkje finst att i SOSI-plankartet. Dette kan skuldast ulik skrivemåte (t.d. B/K1 vs BK1, H320 vs H320_1) eller manglande flate i kartet.',
        technicalDetail: orphanFeltReferences
          .map((o) => `${o.felt} (${o.ruleNum})`)
          .join(' · '),
        recommendation:
          'Samordne feltkodane mellom SOSI-plankart og reguleringsføresegner for å sikre gyldig kopling.',
        affectedFeltkoder: [],
        targetTab: 'foeresegner',
      });
    }

    // Discrepancies between SOSI attributes and Regulation values (height, BYA, floors)
    const heightDiffs: string[] = [];
    const heightDiffFelts: string[] = [];
    const byaDiffs: string[] = [];
    const byaDiffFelts: string[] = [];

    for (const basePoly of basePlan.polygons) {
      if (basePoly.category !== 'formaal') continue;
      const normFelt = normalizeCode(basePoly.feltkode);
      const regRule =
        bestemmelser.formaalsbestemmelse.find((fb) =>
          expandFeltkodeList(fb.feltkode).some((fk) => normalizeCode(fk) === normFelt)
        ) ||
        bestemmelser.formaalsbestemmelse.find(
          (fb) => fb.fellesForHovedformaal && fb.gjelderHovedformaal?.kode === basePoly.hovedformaalKode
        );
      if (!regRule) continue;

      if (
        basePoly.maxHoydeMeter !== undefined &&
        regRule.maxHoydeMeter !== undefined &&
        Math.abs(basePoly.maxHoydeMeter - regRule.maxHoydeMeter) > 0.05
      ) {
        heightDiffs.push(
          `${basePoly.feltkode}: SOSI ${basePoly.maxHoydeMeter.toFixed(1)} m vs. føresegn ${regRule.maxHoydeMeter.toFixed(1)} m`
        );
        heightDiffFelts.push(basePoly.feltkode);
      }

      if (
        basePoly.utnyttingBYA !== undefined &&
        regRule.utnyttingBYA !== undefined &&
        Math.abs(basePoly.utnyttingBYA - regRule.utnyttingBYA) > 0.5
      ) {
        byaDiffs.push(
          `${basePoly.feltkode}: SOSI ${basePoly.utnyttingBYA}% vs. føresegn ${regRule.utnyttingBYA}%`
        );
        byaDiffFelts.push(basePoly.feltkode);
      }
    }

    if (heightDiffs.length > 0) {
      items.push({
        id: 'reg-height-conflict',
        category: 'foeresegner',
        severity: 'hoyg',
        title: `Avvik i byggehøgde mellom SOSI og føresegner (${heightDiffs.length} felt)`,
        description:
          'SOSI-fila og føresegnene oppgjev ulike maks byggehøgder. I 3D-modellen og GML overstyrer føresegnene automatisk verdien frå SOSI.',
        technicalDetail: heightDiffs.join(' · '),
        recommendation:
          'Kontroller kva høgde som er juridisk rett og oppdater enten SOSI-attributten eller føresegna.',
        affectedFeltkoder: heightDiffFelts,
        targetTab: 'foeresegner',
      });
    }

    if (byaDiffs.length > 0) {
      items.push({
        id: 'reg-bya-conflict',
        category: 'foeresegner',
        severity: 'middels',
        title: `Avvik i %-BYA mellom SOSI og føresegner (${byaDiffs.length} felt)`,
        description:
          'Utnyttingsgrad i SOSI avvik frå verdien i føresegnene. Verdien frå føresegnene vert brukt i GML-eksporten.',
        technicalDetail: byaDiffs.join(' · '),
        recommendation: 'Samordne %-BYA i SOSI og føresegner.',
        affectedFeltkoder: byaDiffFelts,
        targetTab: 'foeresegner',
      });
    }

    // Rules that mention heights/kote/BYA in prose without structured numeric fields (or auto-parsed)
    const unparsedNumericRules = bestemmelser.formaalsbestemmelse.filter((fb) => {
      if (fb.fellesForHovedformaal) return false;
      const txt = fb.tekst.tekstInnhold.toLowerCase();
      const extracted = extractHeightAndByaFromText(fb.tekst.tekstInnhold);
      const mentionsHeight = /\b(\d+[,.]?\d*)\s*(m|meter|etasj)/.test(txt) || /kote\s*[+-]?\d+/.test(txt);
      const mentionsBya = /bya\s*[=:]?\s*\d+/.test(txt) || /\d+\s*%\s*-?\s*bya/.test(txt);
      const missingHeight =
        mentionsHeight &&
        fb.maxHoydeMeter === undefined &&
        fb.maxKoteMeter === undefined &&
        fb.maxEtasjer === undefined &&
        extracted.maxHoydeMeter === undefined &&
        extracted.maxKoteMeter === undefined &&
        extracted.maxEtasjer === undefined;
      const missingBya =
        mentionsBya &&
        fb.utnyttingBYA === undefined &&
        extracted.utnyttingBYA === undefined;
      return missingHeight || missingBya;
    });

    if (unparsedNumericRules.length > 0) {
      items.push({
        id: 'reg-unparsed-numbers',
        category: 'foeresegner',
        severity: 'middels',
        title: `${unparsedNumericRules.length} formålsføresegn(er) har tal i tekst som ikkje er strukturert`,
        description:
          'Paragrafteksten nemner høgde, kote, etasjar eller %-BYA, men dei strukturerte felta for 3D-visualisering manglar verdi.',
        technicalDetail: unparsedNumericRules
          .map((r) => `${r.nummerering} (${r.feltkode.join(', ') || 'ingen feltkode'})`)
          .join(' · '),
        recommendation: 'Fyll inn tala manuelt under Føresegner for å få rett 3D-moglegheitsrom.',
        affectedFeltkoder: unparsedNumericRules.flatMap((r) => r.feltkode),
        targetTab: 'foeresegner',
      });
    }

    // Hensyn rules mentioning kote restrictions (e.g. stormflo kote +3.2 m)
    const hensynKoteRules = bestemmelser.hensynsbestemmelse.filter((hb) =>
      /kote\s*[+-]?\d+/i.test(hb.tekst.tekstInnhold)
    );
    if (hensynKoteRules.length > 0) {
      items.push({
        id: 'reg-hensyn-kote',
        category: 'foeresegner',
        severity: 'merknad',
        title: 'Høgdekrav i omsynssone er ikkje geometrisk modellert',
        description:
          'Omsynssone-føresegn inneheld minste golvkote eller sikringshøgde (NN2000). Planbestemmelser XML lagrar berre teksten, og 3D-modellen kontrollerer ikkje kote-kravet mot byggeområda.',
        technicalDetail: hensynKoteRules
          .map((r) => `${r.nummerering} (${r.feltkode.join(', ')})`)
          .join(' · '),
        recommendation: 'Kontroller terrengkotene og gjeldande golvkote manuelt i 3D-kartet.',
        affectedFeltkoder: hensynKoteRules.flatMap((r) => r.feltkode),
        targetTab: 'plankart',
      });
    }

    // Rules with empty feltkode array
    const emptyFeltFormaal = bestemmelser.formaalsbestemmelse.filter(
      (fb) =>
        fb.feltkode.length === 0 &&
        !fb.fellesForHovedformaal &&
        !confirmedKeys?.has(`emptyrule:formaal:${fb.identifikasjon.lokalId}`)
    );
    const emptyFeltHensyn = bestemmelser.hensynsbestemmelse.filter(
      (hb) =>
        hb.feltkode.length === 0 &&
        !confirmedKeys?.has(`emptyrule:hensyn:${hb.identifikasjon.lokalId}`)
    );
    if (emptyFeltFormaal.length + emptyFeltHensyn.length > 0) {
      const nums = [...emptyFeltFormaal, ...emptyFeltHensyn].map((r) => r.nummerering);
      items.push({
        id: 'reg-rules-without-feltkode',
        category: 'foeresegner',
        severity: 'middels',
        title: `${nums.length} føresegn(er) manglar feltkode-referanse`,
        description:
          'Desse føresegnene er klassifiserte som formåls- eller omsynsføresegner, men har tom feltkode-liste og kan ikkje koplast til kartflater.',
        technicalDetail: nums.join(', '),
        recommendation: 'Kontroller paragrafane i originaldokumentet og knytt dei til rett feltkode.',
        affectedFeltkoder: [],
        targetTab: 'foeresegner',
      });
    }

    if (bestemmelser.juridiskDokument.length === 0) {
      items.push({
        id: 'reg-no-juridisk-doc',
        category: 'foeresegner',
        severity: 'merknad',
        title: 'Ingen juridisk dokumentreferanse i Planbestemmelser XML',
        description:
          'Elementet <pb:juridiskDokument> er tomt. Dersom planen har vedtekne illustrasjonsplanar eller rapportar med juridisk verknad, bør dei refererast i XML-eksporten.',
        recommendation: 'Legg til dokumentreferanse ved eksport dersom planen har vedlegg.',
        affectedFeltkoder: [],
        targetTab: 'eksport',
      });
    }
  }

  // Sort items by severity: hoyg -> middels -> merknad
  const severityOrder: Record<UncertaintySeverity, number> = {
    hoyg: 0,
    middels: 1,
    merknad: 2,
  };
  items.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  // Build Zone-by-Zone Traceability Matrix
  const zoneMatrix: ZoneTraceRow[] = nonBoundaryPolys.map((poly) => {
    const isHensyn = poly.category === 'hensyn';
    const kode = isHensyn ? poly.hensynsKode || '—' : poly.formaalKode || '—';
    const navn = isHensyn
      ? poly.hensynsNavn || poly.hensynsKode || 'Omsynssone'
      : poly.formaalNavn || poly.formaalKode || 'Arealformål';

    const linked = findRulesForPolygon(poly, bestemmelser);
    const linkedRuleNumbers = [
      ...linked.formaalRules.map((r) => r.nummerering),
      ...linked.hensynRules.map((r) => r.nummerering),
      ...linked.omraadeRules.map((r) => r.nummerering),
    ];
    const hasDirectRuleLink = linkedRuleNumbers.length > 0;

    const hasRegulatedHeight =
      (poly.maxHoydeMeter !== undefined && poly.maxHoydeMeter > 0.2) ||
      poly.maxKoteMeter !== undefined;

    let heightSummary = '—';
    if (poly.maxHoydeMeter !== undefined) {
      heightSummary = `${poly.maxHoydeMeter.toFixed(1)} m`;
    } else if (poly.maxKoteMeter !== undefined) {
      heightSummary = `Kote +${poly.maxKoteMeter.toFixed(1)} m`;
    } else if (poly.category === 'formaal' && lookupFormaal(poly.formaalKode).isBuildingZone) {
      heightSummary = 'Ikkje regulert';
    }

    const hoydeKildeLabel =
      poly.hoydeKilde === 'foeresegner'
        ? 'Føresegner'
        : poly.hoydeKilde === 'sosi'
          ? 'SOSI'
          : poly.hoydeKilde === 'etasjer'
            ? 'Etasje-estimat'
            : hasRegulatedHeight
              ? 'SOSI kote'
              : '—';

    const normFelt = normalizeCode(poly.feltkode);
    const matchingItems = items.filter((it) =>
      it.affectedFeltkoder.some((fk) => normalizeCode(fk) === normFelt)
    );

    let highestSeverity: ZoneTraceRow['highestSeverity'] = 'ok';
    for (const it of matchingItems) {
      if (it.severity === 'hoyg') {
        highestSeverity = 'hoyg';
        break;
      }
      if (it.severity === 'middels') {
        highestSeverity = 'middels';
      } else if (it.severity === 'merknad' && highestSeverity === 'ok') {
        highestSeverity = 'merknad';
      }
    }

    return {
      id: poly.id,
      feltkode: poly.feltkode,
      category: poly.category,
      kode,
      navn,
      hasRegulatedHeight,
      heightSummary,
      hoydeKildeLabel,
      linkedRuleNumbers,
      hasDirectRuleLink,
      issueCount: matchingItems.length,
      highestSeverity,
    };
  });

  const buildingZones = formaalPolys.filter((p) => lookupFormaal(p.formaalKode).isBuildingZone);
  const buildingZonesWithHeightCount = buildingZones.filter(
    (p) =>
      (p.maxHoydeMeter !== undefined && p.maxHoydeMeter > 0.2) ||
      p.maxKoteMeter !== undefined
  ).length;

  const linkedZonesCount = zoneMatrix.filter((z) => z.hasDirectRuleLink).length;

  const byCategory: Record<UncertaintyCategory, number> = {
    kart: items.filter((i) => i.category === 'kart').length,
    modell3d: items.filter((i) => i.category === 'modell3d').length,
    foeresegner: items.filter((i) => i.category === 'foeresegner').length,
  };

  const terrainSource: UncertaintyReport['summary']['terrainSource'] =
    options?.terrainMode === 'none'
      ? 'ingen'
      : hasKartverketDtmGrid
        ? 'kartverket-dtm'
        : enrichedPlan.hasRealContours
          ? 'sosi-koter'
          : 'syntetisk';

  return {
    planId: enrichedPlan.header.planid,
    plannavn: enrichedPlan.header.plannavn,
    generatedAtIso: new Date().toISOString(),
    items,
    zoneMatrix,
    summary: {
      total: items.length,
      hoyg: items.filter((i) => i.severity === 'hoyg').length,
      middels: items.filter((i) => i.severity === 'middels').length,
      merknad: items.filter((i) => i.severity === 'merknad').length,
      byCategory,
      linkedZonesCount,
      totalZonesCount: zoneMatrix.length,
      buildingZonesWithHeightCount,
      buildingZonesTotalCount: buildingZones.length,
      terrainSource,
    },
  };
}

export function formatUncertaintyReportMarkdown(report: UncertaintyReport): string {
  const lines: string[] = [];
  lines.push(`# Usikkerheitsrapport — ${report.plannavn} (${report.planId})`);
  lines.push(`Generert: ${report.generatedAtIso.slice(0, 16).replace('T', ' ')} UTC`);
  lines.push('');
  lines.push('## Samandrag');
  lines.push(`- Totale funn: ${report.summary.total} (${report.summary.hoyg} høg, ${report.summary.middels} middels, ${report.summary.merknad} merknad)`);
  lines.push(`- Kopling til føresegner: ${report.summary.linkedZonesCount} av ${report.summary.totalZonesCount} kartfelt har direkte kopla føresegn`);
  lines.push(`- Byggeområde med høgde i 3D: ${report.summary.buildingZonesWithHeightCount} av ${report.summary.buildingZonesTotalCount}`);
  const terrainLabel =
    report.summary.terrainSource === 'kartverket-dtm'
      ? 'Kartverket DTM (WCS GeoTIFF NN2000)'
      : report.summary.terrainSource === 'sosi-koter'
        ? 'SOSI høgdekoter'
        : report.summary.terrainSource === 'ingen'
          ? 'Ingen terreng (flatt plan)'
          : 'Syntetisk terreng';
  lines.push(`- Terrenggrunnlag: ${terrainLabel}`);
  lines.push('');

  const catLabels: Record<UncertaintyCategory, string> = {
    kart: 'Kart og SOSI-geometri',
    modell3d: '3D-modell og terreng',
    foeresegner: 'Kopling til føresegner',
  };

  (['kart', 'modell3d', 'foeresegner'] as const).forEach((cat) => {
    const catItems = report.items.filter((i) => i.category === cat);
    lines.push(`## ${catLabels[cat]} (${catItems.length})`);
    if (catItems.length === 0) {
      lines.push('Ingen usikkerheiter registrerte i denne kategorien.');
      lines.push('');
      return;
    }
    for (const item of catItems) {
      const sevLabel =
        item.severity === 'hoyg' ? 'HØG' : item.severity === 'middels' ? 'MIDDELS' : 'MERKNAD';
      lines.push(`### [${sevLabel}] ${item.title}`);
      lines.push(item.description);
      if (item.technicalDetail) {
        lines.push(`- Detaljar: ${item.technicalDetail}`);
      }
      if (item.affectedFeltkoder.length > 0) {
        lines.push(`- Ramma felt: ${item.affectedFeltkoder.join(', ')}`);
      }
      lines.push(`- Tilråding: ${item.recommendation}`);
      lines.push('');
    }
  });

  return lines.join('\n');
}
