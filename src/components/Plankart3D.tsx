import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Box,
  Building2,
  ChevronDown,
  ChevronUp,
  Compass,
  Layers,
  Loader2,
  Map as MapIcon,
  Mountain,
  ShieldAlert,
  Sun,
  Tag,
  Trees,
} from 'lucide-react';
import type {
  BasemapMode,
  Coordinate2D,
  OsmBuilding,
  ParsedSosiPlan,
  PlanPolygon,
  Reguleringsplanbestemmelser,
  TerrainElevationGrid,
  TerrainMode,
} from '../types/plan5';
import {
  lonLatToEpsg3857,
  lonLatToLocalPlanXY,
  projectSourceToEpsg25832,
  sourceXYToLonLat,
} from '../lib/crsTransform';
import { lookupFormaal, lookupHensyn } from '../lib/kodeverk';

interface Plankart3DProps {
  plan: ParsedSosiPlan;
  bestemmelser: Reguleringsplanbestemmelser | null;
  selectedPolygonId: string | null;
  onSelectPolygon: (poly: PlanPolygon | null) => void;
  focusRequestId?: { id: string; nonce: number } | null;
  terrainMode?: TerrainMode;
  terrainElevationGrid?: TerrainElevationGrid | null;
  onOpenTerrainPanel?: () => void;
  basemapMode?: BasemapMode;
  onChangeBasemapMode?: (mode: BasemapMode) => void;
  osmBuildings?: OsmBuilding[];
  showOsmBuildings?: boolean;
  onToggleOsmBuildings?: () => void;
  osmLoading?: boolean;
  osmError?: string | null;
  selectedOsmBuildingId?: string | null;
  onSelectOsmBuilding?: (building: OsmBuilding | null) => void;
}

type CameraPreset = '3d' | '2d' | 'iso' | 'street';

interface ProjectedLabel {
  id: string;
  feltkode: string;
  formaalKode?: string;
  heightM?: number;
  x: number;
  y: number;
  visible: boolean;
  isSelected: boolean;
  isHensyn: boolean;
}

interface TerrainField {
  minElevM: number;
  maxElevM: number;
  isSynthetic: boolean;
  isKartverketDtm: boolean;
  extent: number;
  getElevM: (localX: number, localY: number) => number;
  getWorldY: (localX: number, localY: number) => number;
}

const _vec3 = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createHensynHatchTexture(hexColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = hexColor;
  ctx.lineWidth = 4;
  ctx.globalAlpha = 0.72;

  for (let i = -128; i < 256; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 128, 128);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.15, 0.15);
  return tex;
}

function makeShapeFromRing(outer: Coordinate2D[], inners: Coordinate2D[][]): THREE.Shape {
  const shape = new THREE.Shape();
  if (outer.length < 3) return shape;
  shape.moveTo(outer[0][0], outer[0][1]);
  for (let i = 1; i < outer.length; i++) {
    shape.lineTo(outer[i][0], outer[i][1]);
  }
  shape.closePath();

  for (const holeRing of inners) {
    if (holeRing.length < 3) continue;
    const hole = new THREE.Path();
    hole.moveTo(holeRing[0][0], holeRing[0][1]);
    for (let i = 1; i < holeRing.length; i++) {
      hole.lineTo(holeRing[i][0], holeRing[i][1]);
    }
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

function subdivideRingPoints(
  ring: Coordinate2D[],
  maxSegLen: number,
  closed = true
): Coordinate2D[] {
  if (ring.length < 2) return ring;
  const out: Coordinate2D[] = [];
  const count = closed ? ring.length : ring.length - 1;
  for (let i = 0; i < count; i++) {
    const p0 = ring[i];
    const p1 = ring[(i + 1) % ring.length];
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(len / maxSegLen));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push([p0[0] + dx * t, p0[1] + dy * t]);
    }
  }
  if (!closed) {
    out.push(ring[ring.length - 1]);
  }
  return out;
}

/**
 * Refines triangles via 4-way midpoint subdivision until edges fit maxEdgeLen
 * so flat 2D ShapeGeometry conforms smoothly across 3D terrain relief.
 */
function subdivideNonIndexedGeometry(
  rawGeom: THREE.BufferGeometry,
  maxEdgeLen: number,
  maxTriangles = 3200
): THREE.BufferGeometry {
  let geom = rawGeom.index ? rawGeom.toNonIndexed() : rawGeom.clone();
  for (let pass = 0; pass < 4; pass++) {
    const posAttr = geom.getAttribute('position');
    const uvAttr = geom.getAttribute('uv');
    const triCount = Math.floor(posAttr.count / 3);
    if (triCount === 0 || triCount * 4 > maxTriangles) break;

    let anySplit = false;
    const nextPos: number[] = [];
    const nextUv: number[] = [];

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      const i1 = i0 + 1;
      const i2 = i0 + 2;

      const x0 = posAttr.getX(i0);
      const y0 = posAttr.getY(i0);
      const z0 = posAttr.getZ(i0);
      const x1 = posAttr.getX(i1);
      const y1 = posAttr.getY(i1);
      const z1 = posAttr.getZ(i1);
      const x2 = posAttr.getX(i2);
      const y2 = posAttr.getY(i2);
      const z2 = posAttr.getZ(i2);

      const d01 = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
      const d12 = Math.hypot(x2 - x1, y2 - y1, z2 - z1);
      const d20 = Math.hypot(x0 - x2, y0 - y2, z0 - z2);

      if (Math.max(d01, d12, d20) <= maxEdgeLen) {
        nextPos.push(x0, y0, z0, x1, y1, z1, x2, y2, z2);
        if (uvAttr) {
          nextUv.push(
            uvAttr.getX(i0),
            uvAttr.getY(i0),
            uvAttr.getX(i1),
            uvAttr.getY(i1),
            uvAttr.getX(i2),
            uvAttr.getY(i2)
          );
        }
        continue;
      }

      anySplit = true;
      const mx01 = (x0 + x1) * 0.5;
      const my01 = (y0 + y1) * 0.5;
      const mz01 = (z0 + z1) * 0.5;
      const mx12 = (x1 + x2) * 0.5;
      const my12 = (y1 + y2) * 0.5;
      const mz12 = (z1 + z2) * 0.5;
      const mx20 = (x2 + x0) * 0.5;
      const my20 = (y2 + y0) * 0.5;
      const mz20 = (z2 + z0) * 0.5;

      // 4 sub-triangles
      nextPos.push(
        x0, y0, z0, mx01, my01, mz01, mx20, my20, mz20,
        mx01, my01, mz01, x1, y1, z1, mx12, my12, mz12,
        mx20, my20, mz20, mx12, my12, mz12, x2, y2, z2,
        mx01, my01, mz01, mx12, my12, mz12, mx20, my20, mz20
      );

      if (uvAttr) {
        const u0 = uvAttr.getX(i0);
        const v0 = uvAttr.getY(i0);
        const u1 = uvAttr.getX(i1);
        const v1 = uvAttr.getY(i1);
        const u2 = uvAttr.getX(i2);
        const v2 = uvAttr.getY(i2);
        const mu01 = (u0 + u1) * 0.5;
        const mv01 = (v0 + v1) * 0.5;
        const mu12 = (u1 + u2) * 0.5;
        const mv12 = (v1 + v2) * 0.5;
        const mu20 = (u2 + u0) * 0.5;
        const mv20 = (v2 + v0) * 0.5;
        nextUv.push(
          u0, v0, mu01, mv01, mu20, mv20,
          mu01, mv01, u1, v1, mu12, mv12,
          mu20, mv20, mu12, mv12, u2, v2,
          mu01, mv01, mu12, mv12, mu20, mv20
        );
      }
    }

    geom.dispose();
    geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(nextPos, 3));
    if (nextUv.length > 0) {
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(nextUv, 2));
    }
    if (!anySplit) break;
  }
  return geom;
}

function computeRingBoundingBox(ring: Coordinate2D[]) {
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
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(maxX - minX, 1),
    depth: Math.max(maxY - minY, 1),
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5,
  };
}

function pointInPolygon(x: number, y: number, ring: Coordinate2D[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function createTerrainField(
  plan: ParsedSosiPlan,
  span: number,
  terrainMode: TerrainMode,
  elevationGrid?: TerrainElevationGrid | null
): TerrainField {
  const extent = span * 1.45;
  if (terrainMode === 'none') {
    return {
      minElevM: 0,
      maxElevM: 0,
      isSynthetic: false,
      isKartverketDtm: false,
      extent,
      getElevM: () => 0,
      getWorldY: () => 0,
    };
  }

  if (
    terrainMode === 'kartverket-dtm' &&
    elevationGrid &&
    elevationGrid.width >= 2 &&
    elevationGrid.height >= 2 &&
    elevationGrid.elevations.length === elevationGrid.width * elevationGrid.height
  ) {
    const { width, height, minE, minN, maxE, maxN, elevations } = elevationGrid;
    const spanE = Math.max(maxE - minE, 1);
    const spanN = Math.max(maxN - minN, 1);
    const { centerOst, centerNord } = plan.boundsReal;
    const koordsys = plan.header.koordsys;

    const getElevM = (localX: number, localY: number): number => {
      const [e25832, n25832] = projectSourceToEpsg25832(
        koordsys,
        centerOst + localX,
        centerNord + localY
      );
      const fx = THREE.MathUtils.clamp(((e25832 - minE) / spanE) * (width - 1), 0, width - 1.0001);
      const fy = THREE.MathUtils.clamp(((n25832 - minN) / spanN) * (height - 1), 0, height - 1.0001);
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;

      const z00 = elevations[iy * width + ix];
      const z10 = elevations[iy * width + ix + 1];
      const z01 = elevations[(iy + 1) * width + ix];
      const z11 = elevations[(iy + 1) * width + ix + 1];

      const z0 = z00 + (z10 - z00) * tx;
      const z1 = z01 + (z11 - z01) * tx;
      return z0 + (z1 - z0) * ty;
    };

    const half = extent * 0.5;
    let minElevM = Infinity;
    let maxElevM = -Infinity;
    const sampleSteps = 32;
    for (let iy = 0; iy <= sampleSteps; iy++) {
      const ly = -half + (iy / sampleSteps) * extent;
      for (let ix = 0; ix <= sampleSteps; ix++) {
        const lx = -half + (ix / sampleSteps) * extent;
        const z = getElevM(lx, ly);
        if (z < minElevM) minElevM = z;
        if (z > maxElevM) maxElevM = z;
      }
    }
    if (!Number.isFinite(minElevM)) {
      minElevM = elevationGrid.minElevM;
      maxElevM = elevationGrid.maxElevM;
    }

    return {
      minElevM,
      maxElevM,
      isSynthetic: false,
      isKartverketDtm: true,
      extent,
      getElevM,
      getWorldY: (localX: number, localY: number) => Math.max(0, getElevM(localX, localY) - minElevM),
    };
  }
  const half = extent * 0.5;
  const rawSamples: Array<{ x: number; y: number; z: number }> = [];

  const stepSeg = Math.max(8, span / 28);
  for (const c of plan.contours) {
    const pts = c.localPoints;
    for (let i = 0; i < pts.length; i++) {
      rawSamples.push({ x: pts[i][0], y: pts[i][1], z: c.elevationM });
      if (i < pts.length - 1) {
        const dx = pts[i + 1][0] - pts[i][0];
        const dy = pts[i + 1][1] - pts[i][1];
        const segLen = Math.hypot(dx, dy);
        const sub = Math.floor(segLen / stepSeg);
        for (let s = 1; s < sub; s++) {
          const t = s / sub;
          rawSamples.push({
            x: pts[i][0] + dx * t,
            y: pts[i][1] + dy * t,
            z: c.elevationM,
          });
        }
      }
    }
  }

  for (const ep of plan.elevationPoints) {
    rawSamples.push({
      x: ep.localPosition[0],
      y: ep.localPosition[1],
      z: ep.elevationM,
    });
  }

  const isSynthetic = rawSamples.length === 0;
  if (isSynthetic) {
    // Gentle baseline terrain slope when no SOSI contours exist
    for (let gx = -half; gx <= half; gx += extent / 6) {
      for (let gy = -half; gy <= half; gy += extent / 6) {
        const slope = Math.max(0, (gy + half) * 0.025 + (gx + half) * 0.008);
        rawSamples.push({ x: gx, y: gy, z: slope });
      }
    }
  }

  // Cap sample count cleanly for instant IDW interpolation on large FKB SOSI files
  const maxSamples = 360;
  const stride = Math.max(1, Math.ceil(rawSamples.length / maxSamples));
  const samples = stride === 1 ? rawSamples : rawSamples.filter((_, idx) => idx % stride === 0);

  let minElevM = Infinity;
  let maxElevM = -Infinity;
  for (const s of samples) {
    if (s.z < minElevM) minElevM = s.z;
    if (s.z > maxElevM) maxElevM = s.z;
  }
  if (!Number.isFinite(minElevM)) {
    minElevM = 0;
    maxElevM = 5;
  }

  const GRID_N = 65;
  const grid = new Float32Array(GRID_N * GRID_N);
  const smoothingSq = Math.pow(Math.max(4, span * 0.03), 2);

  for (let iy = 0; iy < GRID_N; iy++) {
    const wy = -half + (iy / (GRID_N - 1)) * extent;
    for (let ix = 0; ix < GRID_N; ix++) {
      const wx = -half + (ix / (GRID_N - 1)) * extent;
      let wSum = 0;
      let zSum = 0;
      for (let k = 0; k < samples.length; k++) {
        const s = samples[k];
        const dx = wx - s.x;
        const dy = wy - s.y;
        const d2 = dx * dx + dy * dy + smoothingSq;
        const w = 1 / (d2 * d2);
        wSum += w;
        zSum += w * s.z;
      }
      grid[iy * GRID_N + ix] = wSum > 0 ? zSum / wSum : minElevM;
    }
  }

  const getElevM = (localX: number, localY: number): number => {
    const fx = THREE.MathUtils.clamp(((localX + half) / extent) * (GRID_N - 1), 0, GRID_N - 1.0001);
    const fy = THREE.MathUtils.clamp(((localY + half) / extent) * (GRID_N - 1), 0, GRID_N - 1.0001);
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;

    const z00 = grid[iy * GRID_N + ix];
    const z10 = grid[iy * GRID_N + ix + 1];
    const z01 = grid[(iy + 1) * GRID_N + ix];
    const z11 = grid[(iy + 1) * GRID_N + ix + 1];

    const z0 = z00 + (z10 - z00) * tx;
    const z1 = z01 + (z11 - z01) * tx;
    return z0 + (z1 - z0) * ty;
  };

  return {
    minElevM,
    maxElevM,
    isSynthetic,
    isKartverketDtm: false,
    extent,
    getElevM,
    getWorldY: (localX: number, localY: number) => Math.max(0, getElevM(localX, localY) - minElevM),
  };
}

export const Plankart3D: React.FC<Plankart3DProps> = ({
  plan,
  selectedPolygonId,
  onSelectPolygon,
  focusRequestId,
  terrainMode = 'kartverket-dtm',
  terrainElevationGrid = null,
  onOpenTerrainPanel,
  basemapMode = 'none',
  onChangeBasemapMode,
  osmBuildings = [],
  showOsmBuildings = true,
  onToggleOsmBuildings,
  osmLoading = false,
  osmError = null,
  selectedOsmBuildingId = null,
  onSelectOsmBuilding,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('3d');
  const [sunHour, setSunHour] = useState<number>(13.5);
  const [explodeFactor, setExplodeFactor] = useState<number>(0);
  const [parcelOpacity, setParcelOpacity] = useState<number>(0.48);
  const [showEnvelopes, setShowEnvelopes] = useState<boolean>(true);
  const [showContours, setShowContours] = useState<boolean>(true);
  const [showHensyn, setShowHensyn] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showNature, setShowNature] = useState<boolean>(true);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [basemapLoading, setBasemapLoading] = useState<boolean>(false);
  const [basemapError, setBasemapError] = useState<string | null>(null);
  const [renderedOsmCount, setRenderedOsmCount] = useState<number>(0);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [terrainInfo, setTerrainInfo] = useState<{
    minM: number;
    maxM: number;
    isSynthetic: boolean;
    isKartverketDtm: boolean;
    contourCount: number;
  }>({ minM: 0, maxM: 0, isSynthetic: true, isKartverketDtm: false, contourCount: 0 });

  const selectedIdRef = useRef<string | null>(selectedPolygonId);
  selectedIdRef.current = selectedPolygonId;

  const onSelectRef = useRef(onSelectPolygon);
  onSelectRef.current = onSelectPolygon;

  const onSelectOsmRef = useRef(onSelectOsmBuilding);
  onSelectOsmRef.current = onSelectOsmBuilding;

  const showLabelsRef = useRef(showLabels);
  showLabelsRef.current = showLabels;

  const terrainFieldRef = useRef<TerrainField | null>(null);

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    renderer: THREE.WebGLRenderer;
    sunLight: THREE.DirectionalLight;
    envelopeGroup: THREE.Group;
    contoursGroup: THREE.Group;
    hensynGroup: THREE.Group;
    natureGroup: THREE.Group;
    osmBuildingsGroup: THREE.Group;
    terrainMesh: THREE.Mesh | null;
    basemapTexture: THREE.Texture | null;
    parcelMeshes: Map<string, THREE.Mesh>;
    outlineMeshes: Map<string, THREE.Line>;
    envelopeMeshes: Map<string, { mesh: THREE.Mesh; edges: THREE.LineSegments; baseBorderColor: string }>;
    osmBuildingMeshes: Map<string, { bodyMat: THREE.MeshStandardMaterial; baseColor: number }>;
    labelAnchors: Array<{
      id: string;
      feltkode: string;
      formaalKode?: string;
      heightM?: number;
      isHensyn: boolean;
      pos: THREE.Vector3;
    }>;
    isTransitioning: boolean;
    requestRender: () => void;
    planSpan: number;
    midTerrainY: number;
  } | null>(null);

  // Initialize Three.js renderer, scene, lights, and controls once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 300);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeef2f6);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 4500);
    camera.position.set(160, 170, 210);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 20;
    controls.maxDistance = 1400;

    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x64748b, 0.72);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff7ed, 1.85);
    sunLight.position.set(140, 220, 110);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const rimLight = new THREE.DirectionalLight(0xe0f2fe, 0.55);
    rimLight.position.set(-150, 90, -140);
    scene.add(rimLight);

    const contoursGroup = new THREE.Group();
    const envelopeGroup = new THREE.Group();
    const hensynGroup = new THREE.Group();
    const natureGroup = new THREE.Group();
    const osmBuildingsGroup = new THREE.Group();
    scene.add(contoursGroup);
    scene.add(envelopeGroup);
    scene.add(hensynGroup);
    scene.add(natureGroup);
    scene.add(osmBuildingsGroup);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const updateProjectedLabels = () => {
      const refs = sceneRefs.current;
      if (!refs || !showLabelsRef.current) {
        setLabels([]);
        return;
      }
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const next: ProjectedLabel[] = [];
      for (const anchor of refs.labelAnchors) {
        _vec3.copy(anchor.pos).project(camera);
        const visible = _vec3.z > -1 && _vec3.z < 1;
        const x = ((_vec3.x + 1) * 0.5) * w;
        const y = ((-_vec3.y + 1) * 0.5) * h;
        if (visible && x > 20 && x < w - 20 && y > 20 && y < h - 20) {
          next.push({
            id: anchor.id,
            feltkode: anchor.feltkode,
            formaalKode: anchor.formaalKode,
            heightM: anchor.heightM,
            x,
            y,
            visible,
            isSelected: selectedIdRef.current === anchor.id,
            isHensyn: anchor.isHensyn,
          });
        }
      }
      setLabels(next);
    };

    let lastClock = performance.now();

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min((now - lastClock) / 1000, 0.1);
        lastClock = now;

        const refs = sceneRefs.current;
        if (refs?.isTransitioning) {
          const lambda = 7;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, lambda, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, lambda, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, lambda, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, lambda, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, lambda, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, lambda, dt);

          const dist =
            camera.position.distanceTo(_targetPos) + controls.target.distanceTo(_targetLook);
          if (dist < 0.35) {
            camera.position.copy(_targetPos);
            controls.target.copy(_targetLook);
            refs.isTransitioning = false;
          } else {
            renderDirty = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);
        updateProjectedLabels();

        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    sceneRefs.current = {
      scene,
      camera,
      controls,
      renderer,
      sunLight,
      envelopeGroup,
      contoursGroup,
      hensynGroup,
      natureGroup,
      osmBuildingsGroup,
      terrainMesh: null,
      basemapTexture: null,
      parcelMeshes: new Map(),
      outlineMeshes: new Map(),
      envelopeMeshes: new Map(),
      osmBuildingMeshes: new Map(),
      labelAnchors: [],
      isTransitioning: false,
      requestRender,
      planSpan: 300,
      midTerrainY: 0,
    };

    const onControlStart = () => {
      if (sceneRefs.current) {
        sceneRefs.current.isTransitioning = false;
      }
    };
    const onControlChange = () => requestRender();
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);
      raycaster.layers.set(1);
      const intersects = raycaster.intersectObjects(scene.children, true);
      if (intersects.length > 0) {
        for (const hit of intersects) {
          let obj: THREE.Object3D | null = hit.object;
          while (obj && !obj.userData.polygonData && !obj.userData.osmBuilding) {
            obj = obj.parent;
          }
          if (obj?.userData.osmBuilding) {
            onSelectOsmRef.current?.(obj.userData.osmBuilding as OsmBuilding);
            return;
          }
          if (obj?.userData.polygonData) {
            onSelectOsmRef.current?.(null);
            onSelectRef.current(obj.userData.polygonData as PlanPolygon);
            return;
          }
        }
      }
      onSelectOsmRef.current?.(null);
      onSelectRef.current(null);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver(() => {
      if (disposed || !container) return;
      const w = Math.max(container.clientWidth, 300);
      const h = Math.max(container.clientHeight, 300);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      renderer.dispose();
      sceneRefs.current = null;
    };
  }, []);

  // Rebuild 3D terrain, høgdekoter, draped parcels, and real Moglegheitsrom whenever `plan` updates
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    const {
      scene,
      contoursGroup,
      envelopeGroup,
      hensynGroup,
      natureGroup,
      osmBuildingsGroup,
      sunLight,
      camera,
      controls,
    } = refs;

    const disposeNode = (root: THREE.Object3D) => {
      root.traverse((n) => {
        if (
          (n as THREE.Mesh).isMesh ||
          (n as THREE.LineSegments).isLineSegments ||
          (n as THREE.Line).isLine
        ) {
          const m = n as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material?.dispose();
        }
      });
    };

    if (refs.basemapTexture) {
      refs.basemapTexture.dispose();
      refs.basemapTexture = null;
    }
    refs.terrainMesh = null;

    const toRemove: THREE.Object3D[] = [];
    scene.children.forEach((child) => {
      if (child.userData.isPlanAsset) toRemove.push(child);
    });
    toRemove.forEach((obj) => {
      disposeNode(obj);
      scene.remove(obj);
    });

    [contoursGroup, envelopeGroup, hensynGroup, natureGroup, osmBuildingsGroup].forEach((grp) => {
      disposeNode(grp);
      grp.clear();
    });

    refs.parcelMeshes.clear();
    refs.outlineMeshes.clear();
    refs.envelopeMeshes.clear();
    refs.osmBuildingMeshes.clear();
    refs.labelAnchors = [];

    const span = Math.max(plan.boundsReal.width, plan.boundsReal.height, 80);
    refs.planSpan = span;

    // 1. Build 3D elevation heightfield from Kartverket DTM, høgdekoter, or flat 0 m datum
    const terrain = createTerrainField(plan, span, terrainMode, terrainElevationGrid);
    terrainFieldRef.current = terrain;
    const elevRelief = Math.max(terrain.maxElevM - terrain.minElevM, 1);
    const midTerrainY = terrain.getWorldY(0, 0);
    refs.midTerrainY = midTerrainY;

    setTerrainInfo({
      minM: Math.round(terrain.minElevM),
      maxM: Math.round(terrain.maxElevM),
      isSynthetic: terrain.isSynthetic,
      isKartverketDtm: terrain.isKartverketDtm,
      contourCount: terrainMode === 'none' ? 0 : plan.contours.length,
    });

    scene.fog = new THREE.FogExp2(0xeef2f6, Math.min(0.0007, 0.12 / span));

    const d = span * 0.85;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = span * 4.5;
    sunLight.shadow.camera.updateProjectionMatrix();
    sunLight.target.position.set(0, midTerrainY, 0);

    // Subtle architectural base table underneath the terrain plinth
    const tableGeo = new THREE.PlaneGeometry(span * 5, span * 5);
    const tableMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.96,
      metalness: 0.0,
    });
    const tableMesh = new THREE.Mesh(tableGeo, tableMat);
    tableMesh.rotation.x = -Math.PI / 2;
    tableMesh.position.y = -3.0;
    tableMesh.userData.isPlanAsset = true;
    scene.add(tableMesh);

    // 2. Sculpted 3D terrain surface mesh underneath based on høgdekoter
    const terrainSegs = 96;
    const terrainGeo = new THREE.PlaneGeometry(
      terrain.extent,
      terrain.extent,
      terrainSegs,
      terrainSegs
    );
    terrainGeo.rotateX(-Math.PI / 2);

    const tPos = terrainGeo.getAttribute('position');
    const tColors = new Float32Array(tPos.count * 3);
    const cLow = new THREE.Color(0xdbe3d8);
    const cMid = new THREE.Color(0xcbd5c6);
    const cHigh = new THREE.Color(0xbac2c9);
    const cTmp = new THREE.Color();

    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i);
      const vz = tPos.getZ(i);
      const wy = terrain.getWorldY(vx, -vz);
      tPos.setY(i, wy);

      const hNorm = THREE.MathUtils.clamp(wy / elevRelief, 0, 1);
      if (hNorm < 0.5) {
        cTmp.lerpColors(cLow, cMid, hNorm * 2);
      } else {
        cTmp.lerpColors(cMid, cHigh, (hNorm - 0.5) * 2);
      }
      tColors[i * 3] = cTmp.r;
      tColors[i * 3 + 1] = cTmp.g;
      tColors[i * 3 + 2] = cTmp.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(tColors, 3));
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.0,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.userData.isPlanAsset = true;
    scene.add(terrainMesh);
    refs.terrainMesh = terrainMesh;

    // Clean architectural plinth skirt around the terrain block down to y = -3.0
    const halfExt = terrain.extent * 0.5;
    const skirtPositions: number[] = [];
    const addSkirtSide = (pts: Array<[number, number]>) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[i + 1];
        const ay = terrain.getWorldY(ax, -az);
        const by = terrain.getWorldY(bx, -bz);
        const base = -3.0;
        skirtPositions.push(
          ax, ay, az,
          ax, base, az,
          bx, by, bz,
          bx, by, bz,
          ax, base, az,
          bx, base, bz
        );
      }
    };
    const sidePts: Array<[number, number]>[] = [[], [], [], []];
    for (let i = 0; i <= terrainSegs; i++) {
      const t = -halfExt + (i / terrainSegs) * terrain.extent;
      sidePts[0].push([t, halfExt]);
      sidePts[1].push([halfExt, -t]);
      sidePts[2].push([-t, -halfExt]);
      sidePts[3].push([-halfExt, t]);
    }
    sidePts.forEach(addSkirtSide);
    const skirtGeo = new THREE.BufferGeometry();
    skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPositions, 3));
    skirtGeo.computeVertexNormals();
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.9,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    skirtMesh.userData.isPlanAsset = true;
    scene.add(skirtMesh);

    // 3. Render SOSI høgdekoter (3D contour curves on terrain)
    const maxSeg = Math.max(6, span / 30);
    if (terrainMode !== 'none') {
      for (const c of plan.contours) {
        if (c.localPoints.length < 2) continue;
        const dense = subdivideRingPoints(c.localPoints, maxSeg, false);
        const linePts = dense.map(
          ([lx, ly]) => new THREE.Vector3(lx, terrain.getWorldY(lx, ly) + 0.14, -ly)
        );
        const cGeo = new THREE.BufferGeometry().setFromPoints(linePts);
        const cMat = new THREE.LineBasicMaterial({
          color: c.isMaster ? 0x334155 : 0x64748b,
          transparent: true,
          opacity: c.isMaster ? 0.72 : 0.36,
        });
        const cLine = new THREE.Line(cGeo, cMat);
        contoursGroup.add(cLine);
      }
    }

    const treePositions: Array<{ x: number; z: number; y: number; scale: number; tint: number }> = [];

    // 4. Build draped parcels, hensynssoner, and real Moglegheitsrom
    for (const poly of plan.polygons) {
      if (poly.category === 'omraade') {
        const denseRing = subdivideRingPoints(poly.localOuterRing, maxSeg, true);
        if (denseRing.length >= 3) {
          const pts = denseRing.map(
            ([x, y]) => new THREE.Vector3(x, terrain.getWorldY(x, y) + 0.45, -y)
          );
          pts.push(pts[0].clone());
          const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
          const lineMat = new THREE.LineBasicMaterial({ color: 0x0f172a });
          const border = new THREE.Line(lineGeo, lineMat);
          border.userData.isPlanAsset = true;
          scene.add(border);
        }
        continue;
      }

      const shape = makeShapeFromRing(poly.localOuterRing, poly.localInnerRings);

      if (poly.category === 'hensyn') {
        const spec = lookupHensyn(poly.hensynsKode);
        const hColor = new THREE.Color(spec.color);
        const hatchTex = createHensynHatchTexture(spec.color);
        hatchTex.anisotropy = refs.renderer.capabilities.getMaxAnisotropy();

        const rawShapeGeo = new THREE.ShapeGeometry(shape);
        const geom = subdivideNonIndexedGeometry(rawShapeGeo, Math.max(8, span / 24));
        rawShapeGeo.dispose();
        geom.rotateX(-Math.PI / 2);

        const pos = geom.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          const vx = pos.getX(i);
          const vz = pos.getZ(i);
          pos.setY(i, terrain.getWorldY(vx, -vz) + 0.38);
        }
        geom.computeVertexNormals();

        const mat = new THREE.MeshStandardMaterial({
          color: hColor,
          map: hatchTex,
          transparent: true,
          opacity: 0.48,
          roughness: 0.85,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.renderOrder = 4;
        mesh.layers.enable(1);
        mesh.userData.polygonData = poly;
        hensynGroup.add(mesh);

        const denseEdge = subdivideRingPoints(poly.localOuterRing, maxSeg, true);
        if (denseEdge.length >= 3) {
          const edgePts = denseEdge.map(
            ([x, y]) => new THREE.Vector3(x, terrain.getWorldY(x, y) + 0.46, -y)
          );
          edgePts.push(edgePts[0].clone());
          const lineGeo = new THREE.BufferGeometry().setFromPoints(edgePts);
          const lineMat = new THREE.LineBasicMaterial({ color: hColor });
          const line = new THREE.Line(lineGeo, lineMat);
          hensynGroup.add(line);
        }

        const cY = terrain.getWorldY(poly.centroidLocal[0], poly.centroidLocal[1]);
        refs.labelAnchors.push({
          id: poly.id,
          feltkode: poly.feltkode,
          isHensyn: true,
          pos: new THREE.Vector3(poly.centroidLocal[0], cY + 2.5, -poly.centroidLocal[1]),
        });
        continue;
      }

      // Draped Arealformål parcel surface
      const spec = lookupFormaal(poly.formaalKode);
      const rawParcelGeo = new THREE.ShapeGeometry(shape);
      const parcelGeo = subdivideNonIndexedGeometry(rawParcelGeo, Math.max(8, span / 24));
      rawParcelGeo.dispose();
      parcelGeo.rotateX(-Math.PI / 2);

      // Keep water surface flat at minimum perimeter water elevation
      let waterSurfaceY = 0;
      if (spec.isWater && poly.localOuterRing.length > 0) {
        waterSurfaceY = poly.localOuterRing.reduce(
          (minY, [px, py]) => Math.min(minY, terrain.getWorldY(px, py)),
          Infinity
        );
      }

      const pPos = parcelGeo.getAttribute('position');
      const verticalLift = spec.isWater ? 0.08 : spec.isRoad ? 0.16 : 0.24;
      for (let i = 0; i < pPos.count; i++) {
        const vx = pPos.getX(i);
        const vz = pPos.getZ(i);
        const wy = spec.isWater ? waterSurfaceY : terrain.getWorldY(vx, -vz);
        pPos.setY(i, wy + verticalLift);
      }
      parcelGeo.computeVertexNormals();

      const parcelMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(spec.color),
        emissive: new THREE.Color(spec.color),
        emissiveIntensity: 0.12,
        envMapIntensity: spec.isWater ? 0.7 : 0.18,
        roughness: spec.isWater ? 0.14 : spec.isRoad ? 0.92 : 0.88,
        metalness: spec.isWater ? 0.2 : 0.0,
      });

      const parcelMesh = new THREE.Mesh(parcelGeo, parcelMat);
      parcelMesh.receiveShadow = true;
      parcelMesh.layers.enable(1);
      parcelMesh.userData.isPlanAsset = true;
      parcelMesh.userData.polygonData = poly;
      parcelMesh.userData.baseColor = spec.color;
      scene.add(parcelMesh);
      refs.parcelMeshes.set(poly.id, parcelMesh);

      // Draped crisp parcel outline
      const denseOutline = subdivideRingPoints(poly.localOuterRing, maxSeg, true);
      if (denseOutline.length >= 3) {
        const outlinePts = denseOutline.map(([x, y]) => {
          const wy = spec.isWater ? waterSurfaceY : terrain.getWorldY(x, y);
          return new THREE.Vector3(x, wy + verticalLift + 0.06, -y);
        });
        outlinePts.push(outlinePts[0].clone());
        const outlineGeo = new THREE.BufferGeometry().setFromPoints(outlinePts);
        const outlineMat = new THREE.LineBasicMaterial({
          color: new THREE.Color(spec.borderColor),
        });
        const outline = new THREE.Line(outlineGeo, outlineMat);
        outline.userData.isPlanAsset = true;
        outline.userData.baseBorderColor = spec.borderColor;
        scene.add(outline);
        refs.outlineMeshes.set(poly.id, outline);
      }

      // Compute terrain ground elevation across this zone
      let minZoneY = Infinity;
      let maxZoneY = -Infinity;
      let sumZoneY = 0;
      const samplePts: Coordinate2D[] = [poly.centroidLocal, ...poly.localOuterRing];
      for (const [px, py] of samplePts) {
        const wy = spec.isWater ? waterSurfaceY : terrain.getWorldY(px, py);
        if (wy < minZoneY) minZoneY = wy;
        if (wy > maxZoneY) maxZoneY = wy;
        sumZoneY += wy;
      }
      const avgZoneY = sumZoneY / Math.max(1, samplePts.length);

      // REAL Moglegheitsrom ONLY when regulated byggehøgde or makskote actually exists
      const hasRealRegulatedHeight =
        (poly.maxHoydeMeter !== undefined && poly.maxHoydeMeter > 0.2) ||
        poly.maxKoteMeter !== undefined;

      let labelY = avgZoneY + 2.0;
      let displayedHeight: number | undefined;

      if (hasRealRegulatedHeight) {
        const baseY = Math.max(0, minZoneY - 0.6);
        let topY: number;
        if (poly.maxHoydeMeter !== undefined && poly.maxHoydeMeter > 0.2) {
          topY = avgZoneY + poly.maxHoydeMeter;
          displayedHeight = poly.maxHoydeMeter;
        } else {
          const targetWorldKote = (poly.maxKoteMeter ?? 0) - terrain.minElevM;
          topY = Math.max(maxZoneY + 1.0, targetWorldKote);
          displayedHeight = Number(Math.max(1, topY - avgZoneY).toFixed(1));
        }

        const envDepth = Math.max(0.8, topY - baseY);
        const envGeo = new THREE.ExtrudeGeometry(shape, {
          depth: envDepth,
          bevelEnabled: false,
        });

        const envMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(spec.color),
          transparent: true,
          opacity: 0.26,
          roughness: 0.3,
          metalness: 0.05,
          depthWrite: false,
          side: THREE.DoubleSide,
        });

        const envMesh = new THREE.Mesh(envGeo, envMat);
        envMesh.rotation.x = -Math.PI / 2;
        envMesh.position.y = baseY;
        envMesh.castShadow = true;
        envMesh.renderOrder = 2;
        envMesh.layers.enable(1);
        envMesh.userData.polygonData = poly;
        envelopeGroup.add(envMesh);

        const envEdgesGeo = new THREE.EdgesGeometry(envGeo, 20);
        const envEdgesMat = new THREE.LineBasicMaterial({
          color: new THREE.Color(spec.borderColor),
          transparent: true,
          opacity: 0.88,
        });
        const envEdges = new THREE.LineSegments(envEdgesGeo, envEdgesMat);
        envEdges.rotation.x = -Math.PI / 2;
        envEdges.position.y = baseY + 0.01;
        envEdges.renderOrder = 3;
        envelopeGroup.add(envEdges);

        refs.envelopeMeshes.set(poly.id, {
          mesh: envMesh,
          edges: envEdges,
          baseBorderColor: spec.borderColor,
        });

        // 3-meter height contour bands above average terrain elevation
        const ringPts2D = poly.localOuterRing;
        if (ringPts2D.length >= 3) {
          for (let h = 3.0; avgZoneY + h < topY - 0.4; h += 3.0) {
            const bandY = avgZoneY + h;
            if (bandY <= baseY + 0.2) continue;
            const bandPts = ringPts2D.map(([x, y]) => new THREE.Vector3(x, bandY, -y));
            bandPts.push(bandPts[0].clone());
            const bandGeo = new THREE.BufferGeometry().setFromPoints(bandPts);
            const bandMat = new THREE.LineBasicMaterial({
              color: new THREE.Color(spec.borderColor),
              transparent: true,
              opacity: 0.35,
            });
            envelopeGroup.add(new THREE.Line(bandGeo, bandMat));
          }
        }

        labelY = topY + 2.0;
      }

      refs.labelAnchors.push({
        id: poly.id,
        feltkode: poly.feltkode,
        formaalKode: poly.formaalKode,
        heightM: displayedHeight,
        isHensyn: false,
        pos: new THREE.Vector3(poly.centroidLocal[0], labelY, -poly.centroidLocal[1]),
      });

      // Tree scatter points placed directly on terrain elevation
      if (spec.isGreen) {
        const bbox = computeRingBoundingBox(poly.localOuterRing);
        const targetTrees = Math.min(24, Math.max(4, Math.floor(poly.areaSqm / 240)));
        let placed = 0;
        let tries = 0;
        while (placed < targetTrees && tries < targetTrees * 8) {
          tries++;
          const h1 = Math.sin(tries * 12.9898 + bbox.cx) * 43758.5453;
          const h2 = Math.sin(tries * 78.233 + bbox.cy) * 28473.1234;
          const rx = bbox.minX + (h1 - Math.floor(h1)) * bbox.width;
          const ry = bbox.minY + (h2 - Math.floor(h2)) * bbox.depth;
          if (pointInPolygon(rx, ry, poly.localOuterRing)) {
            const scale = 0.8 + ((h1 * 7) % 0.45);
            const tint = 0.88 + ((h2 * 5) % 0.24);
            treePositions.push({
              x: rx,
              z: -ry,
              y: terrain.getWorldY(rx, ry) + 0.22,
              scale,
              tint,
            });
            placed++;
          }
        }
      }
    }

    // InstancedMesh trees sitting on terrain contours
    if (treePositions.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 2.2, 6);
      trunkGeo.translate(0, 1.1, 0);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
      const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);

      const crownGeo = new THREE.DodecahedronGeometry(1.9, 1);
      crownGeo.translate(0, 3.6, 0);
      const crownMat = new THREE.MeshStandardMaterial({ color: 0x4d8c40, roughness: 0.82 });
      const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treePositions.length);
      crownInst.castShadow = true;

      const dummy = new THREE.Object3D();
      const colorTmp = new THREE.Color();
      treePositions.forEach((tp, idx) => {
        dummy.position.set(tp.x, tp.y, tp.z);
        dummy.scale.setScalar(tp.scale);
        dummy.rotation.y = idx * 1.1;
        dummy.updateMatrix();
        trunkInst.setMatrixAt(idx, dummy.matrix);
        crownInst.setMatrixAt(idx, dummy.matrix);
        colorTmp.setRGB(0.28 * tp.tint, 0.56 * tp.tint, 0.24 * tp.tint);
        crownInst.setColorAt(idx, colorTmp);
      });
      trunkInst.instanceMatrix.needsUpdate = true;
      crownInst.instanceMatrix.needsUpdate = true;
      if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
      trunkInst.computeBoundingSphere();
      crownInst.computeBoundingSphere();
      natureGroup.add(trunkInst);
      natureGroup.add(crownInst);
    }

    controls.target.set(0, midTerrainY, 0);
    camera.position.set(span * 0.72, midTerrainY + span * 0.62, span * 0.78);
    controls.update();
    refs.isTransitioning = false;
    refs.requestRender();
  }, [plan, terrainMode, terrainElevationGrid]);

  // Apply draped basemap (ortofoto, gråtone, or topo Norgeskart) onto the 3D terrain mesh
  useEffect(() => {
    const refs = sceneRefs.current;
    const terrain = terrainFieldRef.current;
    if (!refs || !refs.terrainMesh || !terrain) return;

    const terrainMesh = refs.terrainMesh;
    const terrainMat = terrainMesh.material as THREE.MeshStandardMaterial;
    const terrainGeo = terrainMesh.geometry;

    if (basemapMode === 'none') {
      if (refs.basemapTexture) {
        refs.basemapTexture.dispose();
        refs.basemapTexture = null;
      }
      terrainMat.map = null;
      terrainMat.vertexColors = true;
      terrainMat.roughness = 0.92;
      terrainMat.needsUpdate = true;
      setBasemapLoading(false);
      setBasemapError(null);
      refs.requestRender();
      return;
    }

    let cancelled = false;
    setBasemapLoading(true);
    setBasemapError(null);

    const halfExt = terrain.extent * 0.5;
    const { centerOst, centerNord } = plan.boundsReal;
    const koordsys = plan.header.koordsys;
    const corners: Array<[number, number]> = [
      [-halfExt, -halfExt],
      [halfExt, -halfExt],
      [halfExt, halfExt],
      [-halfExt, halfExt],
    ];

    let requestUrl = '';
    const posAttr = terrainGeo.getAttribute('position');
    const uvAttr = terrainGeo.getAttribute('uv');

    if (basemapMode === 'ortofoto') {
      const mercCorners = corners.map(([lx, ly]) => {
        const [lon, lat] = sourceXYToLonLat(koordsys, centerOst + lx, centerNord + ly);
        return lonLatToEpsg3857(lon, lat);
      });
      const rawMinX = Math.min(...mercCorners.map((c) => c[0]));
      const rawMaxX = Math.max(...mercCorners.map((c) => c[0]));
      const rawMinY = Math.min(...mercCorners.map((c) => c[1]));
      const rawMaxY = Math.max(...mercCorners.map((c) => c[1]));
      const cx = (rawMinX + rawMaxX) * 0.5;
      const cy = (rawMinY + rawMaxY) * 0.5;
      const halfSpan = Math.max(rawMaxX - rawMinX, rawMaxY - rawMinY) * 0.515;
      const minX = cx - halfSpan;
      const maxX = cx + halfSpan;
      const minY = cy - halfSpan;
      const maxY = cy + halfSpan;
      const span = Math.max(maxX - minX, 1);

      if (uvAttr) {
        for (let i = 0; i < posAttr.count; i++) {
          const lx = posAttr.getX(i);
          const ly = -posAttr.getZ(i);
          const [lon, lat] = sourceXYToLonLat(koordsys, centerOst + lx, centerNord + ly);
          const [mx, my] = lonLatToEpsg3857(lon, lat);
          uvAttr.setXY(i, (mx - minX) / span, (my - minY) / span);
        }
        uvAttr.needsUpdate = true;
      }

      requestUrl =
        `/api/basemap/image?layer=ortofoto&srs=3857` +
        `&minX=${minX.toFixed(2)}&minY=${minY.toFixed(2)}&maxX=${maxX.toFixed(2)}&maxY=${maxY.toFixed(2)}&size=1280`;
    } else {
      const utmCorners = corners.map(([lx, ly]) =>
        projectSourceToEpsg25832(koordsys, centerOst + lx, centerNord + ly)
      );
      const rawMinE = Math.min(...utmCorners.map((c) => c[0]));
      const rawMaxE = Math.max(...utmCorners.map((c) => c[0]));
      const rawMinN = Math.min(...utmCorners.map((c) => c[1]));
      const rawMaxN = Math.max(...utmCorners.map((c) => c[1]));
      const ce = (rawMinE + rawMaxE) * 0.5;
      const cn = (rawMinN + rawMaxN) * 0.5;
      const halfSpan = Math.max(rawMaxE - rawMinE, rawMaxN - rawMinN) * 0.515;
      const minE = ce - halfSpan;
      const maxE = ce + halfSpan;
      const minN = cn - halfSpan;
      const maxN = cn + halfSpan;
      const span = Math.max(maxE - minE, 1);

      if (uvAttr) {
        for (let i = 0; i < posAttr.count; i++) {
          const lx = posAttr.getX(i);
          const ly = -posAttr.getZ(i);
          const [e25832, n25832] = projectSourceToEpsg25832(
            koordsys,
            centerOst + lx,
            centerNord + ly
          );
          uvAttr.setXY(i, (e25832 - minE) / span, (n25832 - minN) / span);
        }
        uvAttr.needsUpdate = true;
      }

      requestUrl =
        `/api/basemap/image?layer=${basemapMode}&srs=25832` +
        `&minX=${minE.toFixed(2)}&minY=${minN.toFixed(2)}&maxX=${maxE.toFixed(2)}&maxY=${maxN.toFixed(2)}&size=1280`;
    }

    const loader = new THREE.TextureLoader();
    loader.load(
      requestUrl,
      (tex) => {
        if (cancelled) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = refs.renderer.capabilities.getMaxAnisotropy();
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;

        if (refs.basemapTexture) {
          refs.basemapTexture.dispose();
        }
        refs.basemapTexture = tex;
        terrainMat.map = tex;
        terrainMat.vertexColors = false;
        terrainMat.roughness = basemapMode === 'ortofoto' ? 0.96 : 0.88;
        terrainMat.needsUpdate = true;
        setBasemapLoading(false);
        setBasemapError(null);
        refs.requestRender();
      },
      undefined,
      () => {
        if (cancelled) return;
        setBasemapLoading(false);
        setBasemapError('Klarte ikkje hente bakgrunnskart.');
      }
    );

    return () => {
      cancelled = true;
    };
  }, [plan, terrainMode, terrainElevationGrid, basemapMode]);

  // Adjust SOSI parcel surface opacity so draped ortofoto/Norgeskart shows cleanly underneath
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    const useTranslucent = basemapMode !== 'none';
    const targetOpacity = useTranslucent ? parcelOpacity : 1.0;

    refs.parcelMeshes.forEach((mesh) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.transparent = targetOpacity < 0.99;
      mat.opacity = targetOpacity;
      mat.depthWrite = targetOpacity >= 0.99;
      mat.polygonOffset = useTranslucent;
      mat.polygonOffsetFactor = -1;
      mat.polygonOffsetUnits = -1;
      mat.needsUpdate = true;
    });
    refs.requestRender();
  }, [basemapMode, parcelOpacity, plan, terrainMode, terrainElevationGrid]);

  // Rebuild 3D existing OSM buildings grounded on terrain whenever buildings or terrain update
  useEffect(() => {
    const refs = sceneRefs.current;
    const terrain = terrainFieldRef.current;
    if (!refs || !terrain) return;

    const { osmBuildingsGroup, osmBuildingMeshes } = refs;
    osmBuildingsGroup.traverse((n) => {
      if ((n as THREE.Mesh).isMesh || (n as THREE.LineSegments).isLineSegments) {
        const m = n as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material?.dispose();
      }
    });
    osmBuildingsGroup.clear();
    osmBuildingMeshes.clear();

    const maxHalf = terrain.extent * 0.485;
    let builtCount = 0;

    for (const b of osmBuildings) {
      if (b.outerRingWgs84.length < 3) continue;
      const localOuter: Coordinate2D[] = b.outerRingWgs84.map(([lon, lat]) =>
        lonLatToLocalPlanXY(lon, lat, plan)
      );
      const localInners: Coordinate2D[][] = b.innerRingsWgs84.map((ring) =>
        ring.map(([lon, lat]) => lonLatToLocalPlanXY(lon, lat, plan))
      );

      let cx = 0;
      let cy = 0;
      for (const [px, py] of localOuter) {
        cx += px;
        cy += py;
      }
      cx /= localOuter.length;
      cy /= localOuter.length;

      if (Math.abs(cx) > maxHalf || Math.abs(cy) > maxHalf) continue;

      let minGroundY = Infinity;
      let avgGroundY = 0;
      for (const [px, py] of localOuter) {
        const gy = terrain.getWorldY(px, py);
        if (gy < minGroundY) minGroundY = gy;
        avgGroundY += gy;
      }
      avgGroundY /= localOuter.length;

      const shape = makeShapeFromRing(localOuter, localInners);
      const baseY = Math.max(-0.5, minGroundY - 0.8);
      const bType = b.buildingType.toLowerCase();
      const isPitchedHouse =
        b.roofShape === 'gabled' ||
        b.roofShape === 'hipped' ||
        bType === 'house' ||
        bType === 'detached' ||
        bType === 'semidetached_house' ||
        bType === 'cabin';

      const roofCapHeight = isPitchedHouse ? Math.min(1.8, b.heightM * 0.24) : 0.45;
      const wallTopY = avgGroundY + Math.max(2.2, b.heightM - roofCapHeight);
      const wallDepth = Math.max(1.8, wallTopY - baseY);

      const baseColor =
        bType === 'commercial' || bType === 'retail' || bType === 'office' || bType === 'civic'
          ? 0xd6dde6
          : bType === 'industrial' || bType === 'warehouse' || bType === 'garage' || bType === 'garages'
            ? 0xcbd5e1
            : 0xe8e2d5;

      const bodyGeo = new THREE.ExtrudeGeometry(shape, {
        depth: wallDepth,
        bevelEnabled: false,
      });
      const bodyMat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.84,
        metalness: 0.04,
      });

      const buildingGroup = new THREE.Group();
      buildingGroup.userData.osmBuilding = b;

      const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
      bodyMesh.rotation.x = -Math.PI / 2;
      bodyMesh.position.y = baseY;
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      bodyMesh.layers.enable(1);
      bodyMesh.userData.osmBuilding = b;
      buildingGroup.add(bodyMesh);

      // Architectural roof cap (pitched bevel for houses, slate parapet for commercial/apartments)
      const roofGeo = new THREE.ExtrudeGeometry(shape, {
        depth: isPitchedHouse ? 0.25 : roofCapHeight,
        bevelEnabled: isPitchedHouse,
        bevelThickness: isPitchedHouse ? roofCapHeight : 0,
        bevelSize: isPitchedHouse ? -0.45 : 0,
        bevelSegments: 1,
      });
      const roofMat = new THREE.MeshStandardMaterial({
        color: isPitchedHouse ? 0x6b5344 : 0x526071,
        roughness: 0.72,
        metalness: 0.08,
      });
      const roofMesh = new THREE.Mesh(roofGeo, roofMat);
      roofMesh.rotation.x = -Math.PI / 2;
      roofMesh.position.y = wallTopY;
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      roofMesh.layers.enable(1);
      roofMesh.userData.osmBuilding = b;
      buildingGroup.add(roofMesh);

      const edgesGeo = new THREE.EdgesGeometry(bodyGeo, 25);
      const edgesMat = new THREE.LineBasicMaterial({
        color: 0x334155,
        transparent: true,
        opacity: 0.45,
      });
      const edges = new THREE.LineSegments(edgesGeo, edgesMat);
      edges.rotation.x = -Math.PI / 2;
      edges.position.y = baseY + 0.01;
      buildingGroup.add(edges);

      osmBuildingsGroup.add(buildingGroup);
      osmBuildingMeshes.set(b.id, { bodyMat, baseColor });
      builtCount++;
    }

    setRenderedOsmCount(builtCount);
    refs.requestRender();
  }, [osmBuildings, plan, terrainMode, terrainElevationGrid]);

  // Highlight selected OSM building
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    refs.osmBuildingMeshes.forEach(({ bodyMat, baseColor }, id) => {
      if (id === selectedOsmBuildingId) {
        bodyMat.emissive.setHex(0x0284c7);
        bodyMat.emissiveIntensity = 0.35;
      } else {
        bodyMat.emissive.setHex(baseColor);
        bodyMat.emissiveIntensity = 0.0;
      }
    });
    refs.requestRender();
  }, [selectedOsmBuildingId]);

  // Highlight selected polygon and its Moglegheitsrom envelope
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    refs.parcelMeshes.forEach((mesh, id) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const isSelected = id === selectedPolygonId;
      if (isSelected) {
        mat.emissive.setHex(0x0284c7);
        mat.emissiveIntensity = 0.35;
      } else {
        mat.emissive.set(mesh.userData.baseColor || '#000000');
        mat.emissiveIntensity = 0.12;
      }
    });

    refs.outlineMeshes.forEach((line, id) => {
      const mat = line.material as THREE.LineBasicMaterial;
      if (id === selectedPolygonId) {
        mat.color.setHex(0x0284c7);
      } else {
        mat.color.set(line.userData.baseBorderColor || '#334155');
      }
    });

    refs.envelopeMeshes.forEach(({ mesh, edges, baseBorderColor }, id) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const edgeMat = edges.material as THREE.LineBasicMaterial;
      const isSelected = id === selectedPolygonId;
      mat.opacity = isSelected ? 0.52 : 0.26;
      mat.emissive.setHex(isSelected ? 0x0284c7 : 0x000000);
      mat.emissiveIntensity = isSelected ? 0.25 : 0;
      edgeMat.color.set(isSelected ? '#0284c7' : baseBorderColor);
    });

    refs.requestRender();
  }, [selectedPolygonId]);

  // Focus camera on requested polygon
  useEffect(() => {
    if (!focusRequestId || !sceneRefs.current) return;
    const poly = plan.polygons.find((p) => p.id === focusRequestId.id);
    if (!poly) return;
    const refs = sceneRefs.current;
    const cx = poly.centroidLocal[0];
    const cy = poly.centroidLocal[1];
    const cz = -cy;
    const groundY = terrainFieldRef.current?.getWorldY(cx, cy) ?? refs.midTerrainY;
    _targetLook.set(cx, groundY + 3, cz);
    const dist = Math.max(60, refs.planSpan * 0.34);
    _targetPos.set(cx + dist * 0.65, groundY + dist * 0.72, cz + dist * 0.65);
    refs.isTransitioning = true;
    refs.requestRender();
  }, [focusRequestId, plan]);

  // Update layer visibility and exploded offset
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    refs.envelopeGroup.visible = showEnvelopes;
    refs.contoursGroup.visible = showContours;
    refs.hensynGroup.visible = showHensyn;
    refs.natureGroup.visible = showNature;
    refs.osmBuildingsGroup.visible = showOsmBuildings;
    refs.envelopeGroup.position.y = explodeFactor * 18;
    refs.hensynGroup.position.y = explodeFactor * 36;
    refs.requestRender();
  }, [showEnvelopes, showContours, showHensyn, showNature, showOsmBuildings, explodeFactor]);

  // Update sun position for shadow analysis (06:00 - 21:00)
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    const t = (sunHour - 6) / 15;
    const azimuth = THREE.MathUtils.lerp(-Math.PI * 0.72, Math.PI * 0.72, t);
    const elevation = Math.sin(t * Math.PI) * 1.05 + 0.18;
    const radius = refs.planSpan * 1.15;
    refs.sunLight.position.set(
      Math.sin(azimuth) * Math.cos(elevation) * radius,
      refs.midTerrainY + Math.sin(elevation) * radius,
      Math.cos(azimuth) * Math.cos(elevation) * radius
    );
    const warmth = 1 - Math.sin(t * Math.PI);
    refs.sunLight.color.setRGB(1, 0.97 - warmth * 0.14, 0.93 - warmth * 0.28);
    refs.requestRender();
  }, [sunHour]);

  useEffect(() => {
    sceneRefs.current?.requestRender();
  }, [showLabels]);

  const applyCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    const refs = sceneRefs.current;
    if (!refs) return;
    const s = refs.planSpan;
    const my = refs.midTerrainY;
    _targetLook.set(0, my, 0);
    if (preset === '2d') {
      _targetPos.set(0, my + s * 1.45, 0.01);
    } else if (preset === 'iso') {
      _targetPos.set(s * 0.85, my + s * 0.85, s * 0.85);
    } else if (preset === 'street') {
      _targetPos.set(s * 0.35, my + s * 0.18, s * 0.42);
    } else {
      _targetPos.set(s * 0.72, my + s * 0.62, s * 0.78);
    }
    refs.isTransitioning = true;
    refs.requestRender();
  };

  const formattedSunTime = useMemo(() => {
    const hrs = Math.floor(sunHour);
    const mins = Math.round((sunHour - hrs) * 60);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }, [sunHour]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-100 select-none">
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {contextLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-100/95 p-6 text-center">
          <div className="max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
            <h3 className="text-base font-semibold text-slate-900">3D-vising midlertidig avbroten</h3>
            <p className="mt-2 text-sm text-slate-600">
              WebGL-konteksten vart frigjeven av nettlesaren. Sida gjenopprettar visinga automatisk.
            </p>
          </div>
        </div>
      )}

      {/* Top-Left Compact Map Scale, North Indicator & Terrain Mode */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 flex items-center gap-3 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-700 shadow-sm">
        <div className="flex items-center gap-1.5 font-medium text-slate-900 whitespace-nowrap">
          <Compass className="h-3.5 w-3.5 text-sky-700" />
          <span>N ↑</span>
        </div>
        <span className="text-slate-300">|</span>
        <span className="font-mono tabular-nums text-slate-600 whitespace-nowrap">
          {plan.header.koordsysBeskrivelse.split('(')[0].trim()}
        </span>
        <span className="text-slate-300">|</span>
        <span className="font-mono tabular-nums text-slate-600 whitespace-nowrap">
          {Math.round(plan.boundsReal.width)} × {Math.round(plan.boundsReal.height)} m
        </span>
        <span className="text-slate-300">|</span>
        <span className="font-mono tabular-nums text-slate-700 whitespace-nowrap">
          {terrainMode === 'none'
            ? 'Flatt plan (0 m)'
            : terrainInfo.isKartverketDtm
              ? `Kote ${terrainInfo.minM}–${terrainInfo.maxM} m (NN2000)`
              : terrainInfo.isSynthetic
                ? 'Syntetisk terreng'
                : `Kote ${terrainInfo.minM}–${terrainInfo.maxM} m (${terrainInfo.contourCount} koter)`}
        </span>
        {onOpenTerrainPanel && (
          <>
            <span className="text-slate-300">|</span>
            <button
              type="button"
              onClick={onOpenTerrainPanel}
              className="pointer-events-auto flex items-center gap-1.5 font-medium text-sky-800 hover:text-sky-950 whitespace-nowrap"
            >
              <Mountain className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
              <span>
                {terrainMode === 'kartverket-dtm'
                  ? 'Kartverket DTM'
                  : terrainMode === 'cesium-world'
                    ? 'Cesium World'
                    : 'Ingen terreng'}
              </span>
            </button>
          </>
        )}
      </div>

      {/* Semantic Projected Feltkode Labels */}
      {showLabels && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {labels.map((lbl) => (
            <button
              key={lbl.id}
              type="button"
              onClick={() => {
                const poly = plan.polygons.find((p) => p.id === lbl.id) || null;
                onSelectPolygon(poly);
              }}
              style={{
                transform: `translate(${lbl.x}px, ${lbl.y}px) translate(-50%, -50%)`,
              }}
              className={`pointer-events-auto absolute top-0 left-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold tracking-tight transition-colors ${
                lbl.isSelected
                  ? 'bg-sky-700 text-white shadow-sm ring-2 ring-sky-300'
                  : lbl.isHensyn
                    ? 'border border-amber-400 bg-amber-50/95 text-amber-900 hover:bg-amber-100'
                    : 'border border-slate-300 bg-white/95 text-slate-800 hover:border-sky-500 hover:text-sky-800'
              }`}
            >
              {lbl.heightM !== undefined
                ? `${lbl.feltkode} · ${lbl.heightM.toFixed(1)} m`
                : lbl.feltkode}
            </button>
          ))}
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
      <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 w-[min(1120px,96vw)] -translate-x-1/2 flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="pointer-events-auto mb-1.5 flex items-center gap-1.5 rounded-t-md border border-b-0 border-slate-200 bg-white/95 px-3 py-1 text-xs font-medium text-slate-700 shadow-sm hover:text-slate-900"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Vis kartkontrollar</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Skjul kontrollar</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto flex w-full flex-col gap-2 rounded-xl border border-slate-200 bg-white/95 px-4 py-2.5 shadow-sm">
            {/* Row 1: Camera Presets + Sun/Explode + Basemap Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    { id: '3d', label: '3D Perspektiv' },
                    { id: '2d', label: '2D Plankart' },
                    { id: 'iso', label: 'Isometrisk' },
                    { id: 'street', label: 'Gateplan' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyCameraPreset(preset.id)}
                    className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      cameraPreset === preset.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Draped Basemap Selector */}
              {onChangeBasemapMode && (
                <div className="flex items-center gap-2">
                  <span className="flex items-center gap-1 text-xs font-medium text-slate-600 whitespace-nowrap">
                    {basemapLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-700" />
                    ) : (
                      <MapIcon className="h-3.5 w-3.5 text-sky-700" />
                    )}
                    <span>Bakgrunn</span>
                  </span>
                  <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 text-xs font-medium">
                    {(
                      [
                        { id: 'none', label: 'Terreng' },
                        { id: 'ortofoto', label: 'Ortofoto' },
                        { id: 'topograatone', label: 'Gråtone' },
                        { id: 'topo', label: 'Topo' },
                      ] as const
                    ).map((bm) => (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => onChangeBasemapMode(bm.id)}
                        className={`whitespace-nowrap shrink-0 rounded-md px-2 py-1 transition-colors ${
                          basemapMode === bm.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {bm.label}
                      </button>
                    ))}
                  </div>
                  {basemapError && (
                    <span className="text-[11px] font-medium text-red-700" title={basemapError}>
                      Feil
                    </span>
                  )}
                </div>
              )}

              <div className="flex items-center gap-3">
                {basemapMode !== 'none' && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-700">
                    <span className="whitespace-nowrap">Dekke</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={parcelOpacity}
                      onChange={(e) => setParcelOpacity(parseFloat(e.target.value))}
                      className="w-14 accent-sky-700"
                    />
                  </label>
                )}

                <label className="flex items-center gap-1.5 text-xs text-slate-700">
                  <Sun className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span className="whitespace-nowrap">Soltid</span>
                  <input
                    type="range"
                    min={6}
                    max={21}
                    step={0.25}
                    value={sunHour}
                    onChange={(e) => setSunHour(parseFloat(e.target.value))}
                    className="w-16 accent-sky-700"
                  />
                  <span className="w-10 font-mono tabular-nums text-slate-900">
                    {formattedSunTime}
                  </span>
                </label>

                <label className="flex items-center gap-1.5 text-xs text-slate-700">
                  <Layers className="h-3.5 w-3.5 text-sky-700 shrink-0" />
                  <span className="whitespace-nowrap">Lagdeling</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={explodeFactor}
                    onChange={(e) => setExplodeFactor(parseFloat(e.target.value))}
                    className="w-14 accent-sky-700"
                  />
                </label>
              </div>
            </div>

            {/* Row 2: Layer Toggles including OSM Existing Buildings */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {onToggleOsmBuildings && (
                  <button
                    type="button"
                    onClick={onToggleOsmBuildings}
                    title={osmError || 'Skru av eller på eksisterande bygg frå OpenStreetMap'}
                    className={`flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      showOsmBuildings
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-950'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    {osmLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-700" />
                    ) : (
                      <Building2 className="h-3.5 w-3.5" />
                    )}
                    <span>Eksisterande bygg (OSM)</span>
                    {!osmLoading && (
                      <span className="font-mono text-[11px] tabular-nums opacity-75">
                        {renderedOsmCount}
                      </span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowEnvelopes((v) => !v)}
                  className={`flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                    showEnvelopes
                      ? 'border-sky-200 bg-sky-50 text-sky-900'
                      : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  <Box className="h-3.5 w-3.5" />
                  <span>Moglegheitsrom</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowContours((v) => !v)}
                  className={`flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                    showContours
                      ? 'border-stone-300 bg-stone-100 text-stone-900'
                      : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  <Mountain className="h-3.5 w-3.5" />
                  <span>Høgdekoter</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHensyn((v) => !v)}
                  className={`flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                    showHensyn
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>Omsyn</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowNature((v) => !v)}
                  className={`flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                    showNature
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  <Trees className="h-3.5 w-3.5" />
                  <span>Vegetasjon</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowLabels((v) => !v)}
                  className={`flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                    showLabels
                      ? 'border-slate-300 bg-slate-100 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  <Tag className="h-3.5 w-3.5" />
                  <span>Feltnamn</span>
                </button>
              </div>

              {osmError && (
                <span className="text-[11px] text-amber-700 truncate max-w-xs" title={osmError}>
                  OSM: {osmError}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
