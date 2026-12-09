export type Coordinate2D = [number, number]; // [East (X), North (Y)] in meters (e.g. UTM/NTM)
export type Coordinate3D = [number, number, number]; // [East, North, Elevation]

export interface SosiHeader {
  tegnsett: string;
  koordsys: number;
  koordsysBeskrivelse: string;
  enhet: number;
  origoNord: number;
  origoOst: number;
  kommunenummer: string;
  kommunenavn: string;
  planid: string;
  plannavn: string;
  plantype: string;
  lovreferanse: string;
  omraadeMin: Coordinate2D;
  omraadeMax: Coordinate2D;
}

export interface TerrainContour {
  id: string;
  elevationM: number;
  points: Coordinate2D[];
  localPoints: Coordinate2D[];
  isMaster: boolean;
}

export interface ElevationPoint {
  id: string;
  elevationM: number;
  position: Coordinate2D;
  localPosition: Coordinate2D;
}

export interface PlanPolygon {
  id: string;
  sosiId?: string;
  objtype: string;
  category: 'formaal' | 'hensyn' | 'bestemmelse' | 'omraade' | 'annet';
  formaalKode?: string;
  formaalNavn?: string;
  hovedformaalKode?: string;
  hensynsKode?: string;
  hensynsNavn?: string;
  feltkode: string;
  eierform?: string;
  beskrivelse?: string;
  maxHoydeMeter?: number;
  maxKoteMeter?: number;
  gesimsHoydeMeter?: number;
  maxEtasjer?: number;
  hoydeKilde?: 'sosi' | 'foeresegner' | 'etasjer';
  utnyttingBYA?: number; // Percentage 0-100
  utnyttingBRA?: number;
  vertikalnivaa: number; // 1 = på grunnen, 2 = under, 3 = over
  outerRing: Coordinate2D[]; // Real-world [Ost, Nord]
  innerRings: Coordinate2D[][];
  localOuterRing: Coordinate2D[]; // Centered around plan centroid for 3D/2D rendering
  localInnerRings: Coordinate2D[][];
  centroidLocal: Coordinate2D;
  areaSqm: number;
}

export interface PlanLine {
  id: string;
  objtype: string;
  points: Coordinate2D[];
  localPoints: Coordinate2D[];
  subtype?: string;
}

export interface PlanPoint {
  id: string;
  objtype: string;
  position: Coordinate2D;
  localPosition: Coordinate2D;
  text?: string;
  hoyde?: number;
}

export interface ParsedSosiPlan {
  header: SosiHeader;
  polygons: PlanPolygon[];
  lines: PlanLine[];
  points: PlanPoint[];
  contours: TerrainContour[];
  elevationPoints: ElevationPoint[];
  hasRealContours: boolean;
  boundsReal: {
    minOst: number;
    minNord: number;
    maxOst: number;
    maxNord: number;
    centerOst: number;
    centerNord: number;
    width: number;
    height: number;
  };
  stats: {
    totalFeatures: number;
    formaalCount: number;
    hensynCount: number;
    contourCount: number;
    totalAreaSqm: number;
    uniqueFeltkoder: string[];
  };
  warnings: string[];
}

export interface Identifikasjon {
  lokalId: string;
  navnerom: string;
  versjonId?: string;
}

export interface KodeBeskrivelse {
  kode: string;
  beskrivelse?: string;
}

export interface FormatertTekst {
  tekstInnhold: string;
  tekstFormat?: KodeBeskrivelse;
}

export interface PlanBestemmelseBase {
  identifikasjon: Identifikasjon;
  oppdateringsdato: string;
  nummerering: string;
  overskrift?: string;
  tekst: FormatertTekst;
  sorteringsrekkefoelge: number;
  versjonsdato?: string;
  versjonsnummer?: string;
  alternativReferanse?: string;
}

export interface BestemmelseTilArealformaal extends PlanBestemmelseBase {
  gjelderHovedformaal?: KodeBeskrivelse;
  fellesForHovedformaal?: boolean;
  feltkode: string[];
  // Extracted 3D parameters for visualization
  maxHoydeMeter?: number;
  maxKoteMeter?: number;
  gesimsHoydeMeter?: number;
  maxEtasjer?: number;
  utnyttingBYA?: number;
  takform?: 'saltak' | 'flatt' | 'pulttak';
}

export interface BestemmelseTilHensynssone extends PlanBestemmelseBase {
  hensynskategori?: KodeBeskrivelse;
  feltkode: string[];
}

export interface BestemmelseTilBestOmraade extends PlanBestemmelseBase {
  feltkode: string[];
  maxHoydeMeter?: number;
  maxKoteMeter?: number;
  utnyttingBYA?: number;
}

export interface BestemmelseOmRekkefoelge extends PlanBestemmelseBase {
  rekkefoelgeangivelse: KodeBeskrivelse;
  feltkode: string[];
}

export interface KravOmDetaljregulering extends PlanBestemmelseBase {
  feltkode: string[];
}

export interface JuridiskBindendeDokument {
  identifikasjon: Identifikasjon;
  oppdateringsdato: string;
  tittel: string;
  dokumentreferanse: string;
  sammendrag?: string;
  rapportnummer?: string;
  dokumentetsDato?: string;
}

export interface Reguleringsplanbestemmelser {
  identifikasjon: Identifikasjon;
  oppdateringsdato: string;
  nasjonalArealplanId: {
    kommunenummer?: KodeBeskrivelse;
    landkode: 'NO';
    planid: string;
  };
  plantype: KodeBeskrivelse;
  plannavn: string;
  lovreferanse: KodeBeskrivelse;
  versjonsdato?: string;
  versjonsnummer?: string;
  alternativReferanse?: string;
  juridiskDokument: JuridiskBindendeDokument[];
  kravOmDetaljregulering: KravOmDetaljregulering[];
  fellesbestemmelse: PlanBestemmelseBase[];
  rekkefoelgebestemmelse: BestemmelseOmRekkefoelge[];
  planhensikt?: PlanBestemmelseBase;
  omraadebestemmelse: BestemmelseTilBestOmraade[];
  formaalsbestemmelse: BestemmelseTilArealformaal[];
  hensynsbestemmelse: BestemmelseTilHensynssone[];
}

export interface XsdValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  checkedElements: number;
}

export type TerrainMode = 'kartverket-dtm' | 'cesium-world' | 'none';

export interface TerrainToolingComponent {
  id: 'gdal' | 'ctb-tile' | 'cesium-viewer';
  name: string;
  available: boolean;
  version?: string;
  details: string;
}

export interface TerrainToolingSummary {
  gdalAvailable: boolean;
  ctbAvailable: boolean;
  cesiumViewerAvailable: boolean;
  canGenerateQuantizedMesh: boolean;
  canLoadCesiumTerrainProvider: boolean;
  components: TerrainToolingComponent[];
  missingComponents: string[];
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

export interface TerrainPrepareResult {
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
  tooling: TerrainToolingSummary;
  message: string;
}

export type BasemapMode = 'none' | 'ortofoto' | 'topograatone' | 'topo';

export interface OsmBuilding {
  id: string;
  buildingType: string;
  name?: string;
  bygningsnr?: string;
  levels?: number;
  heightM: number;
  heightSource: 'osm-height' | 'osm-levels' | 'estimert';
  roofShape?: string;
  outerRingWgs84: Coordinate2D[];
  innerRingsWgs84: Coordinate2D[][];
}

export type UncertainLinkKind =
  | 'unlinked-polygon'
  | 'broad-fallback-polygon'
  | 'orphan-rule-feltkode'
  | 'rule-without-feltkode';

export type RegulationRuleGroup = 'formaal' | 'hensyn' | 'omraade';

export interface RegulationCandidateOption {
  ruleGroup: RegulationRuleGroup;
  ruleId: string;
  nummerering: string;
  overskrift: string;
  excerpt: string;
  score: number;
  reason: string;
}

export interface PolygonCandidateOption {
  polygonId: string;
  feltkode: string;
  category: PlanPolygon['category'];
  kode: string;
  navn: string;
  score: number;
  reason: string;
}

export interface UncertainLinkItem {
  key: string;
  kind: UncertainLinkKind;
  title: string;
  description: string;
  polygon?: PlanPolygon;
  ruleGroup?: RegulationRuleGroup;
  ruleId?: string;
  ruleNummerering?: string;
  ruleOverskrift?: string;
  ruleExcerpt?: string;
  orphanFeltkode?: string;
  candidateRules: RegulationCandidateOption[];
  candidatePolygons: PolygonCandidateOption[];
}


