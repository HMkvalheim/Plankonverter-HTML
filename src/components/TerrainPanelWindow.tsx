import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Mountain,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import type { PlanGeographicExtent } from '../lib/crsTransform';
import type {
  BasemapMode,
  TerrainMode,
  TerrainPrepareResult,
  TerrainToolingSummary,
} from '../types/plan5';

interface TerrainPanelWindowProps {
  open: boolean;
  onClose: () => void;
  terrainMode: TerrainMode;
  onChangeTerrainMode: (mode: TerrainMode) => void;
  basemapMode?: BasemapMode;
  onChangeBasemapMode?: (mode: BasemapMode) => void;
  bufferMeters: number;
  onChangeBufferMeters: (meters: number) => void;
  extent: PlanGeographicExtent;
  isLoading: boolean;
  errorMessage: string | null;
  prepareResult: TerrainPrepareResult | null;
  toolingSummary: TerrainToolingSummary | null;
  onRequestKartverketDtm: () => void;
}

export const TerrainPanelWindow: React.FC<TerrainPanelWindowProps> = ({
  open,
  onClose,
  terrainMode,
  onChangeTerrainMode,
  basemapMode = 'none',
  onChangeBasemapMode,
  bufferMeters,
  onChangeBufferMeters,
  extent,
  isLoading,
  errorMessage,
  prepareResult,
  toolingSummary,
  onRequestKartverketDtm,
}) => {
  if (!open) return null;

  const activeTooling = prepareResult?.tooling || toolingSummary;

  return (
    <section
      aria-label="Terrengkjelde og Kartverket DTM"
      className="absolute top-16 left-4 z-20 flex w-[450px] max-w-[calc(100%-2rem)] max-h-[calc(100%-9.5rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white/98 shadow-lg"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Mountain className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
            <span>Høgdemodell og terrengkjelde</span>
          </div>
          <h2 className="mt-0.5 truncate text-sm font-bold text-slate-900">
            Kartverket DTM, WCS og Cesium-terreng
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Lukk terrengvindauge"
          className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
        {/* 1. Terrain Mode Selection */}
        <div className="p-4 space-y-2.5">
          <div className="text-xs font-semibold text-slate-800">Vel terrengmodus</div>
          <div className="grid grid-cols-1 gap-1.5">
            {(
              [
                {
                  id: 'kartverket-dtm',
                  title: 'Kartverket DTM (føretrekt)',
                  desc: 'Nasjonal høgdemodell via offisiell WCS (nhm_dtm_topo_25832), GDAL og quantized-mesh.',
                },
                {
                  id: 'cesium-world',
                  title: 'Cesium World Terrain',
                  desc: 'Reservekjelde når Kartverket-prosessering eller lokal verktøykjede ikkje er tilgjengeleg.',
                },
                {
                  id: 'none',
                  title: 'Ingen terreng',
                  desc: 'Flatt referanseplan (0 m) utan terrengrelieff eller høgdekoter.',
                },
              ] as const
            ).map((opt) => {
              const selected = terrainMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTerrainMode(opt.id)}
                  className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                    selected
                      ? 'border-sky-600 bg-sky-50/70 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                    <span>{opt.title}</span>
                    {selected && <span className="text-[11px] font-medium text-sky-800">Aktiv</span>}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-600">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* 1b. Draped Basemap Selection */}
        {onChangeBasemapMode && (
          <div className="p-4 space-y-2">
            <div className="text-xs font-semibold text-slate-800">
              Bakgrunnskart drapert på terreng
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'none', label: 'Terrengrelieff' },
                  { id: 'ortofoto', label: 'Drapert ortofoto' },
                  { id: 'topograatone', label: 'Norgeskart gråtone' },
                  { id: 'topo', label: 'Norgeskart topo' },
                ] as const
              ).map((opt) => {
                const selected = basemapMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeBasemapMode(opt.id)}
                    className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                      selected
                        ? 'border-sky-600 bg-sky-50 font-semibold text-sky-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 2. Plan Extent & Configurable Buffer */}
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800">
              Planområde og buffer (EPSG:25832)
            </span>
            <span className="font-mono text-[11px] tabular-nums text-slate-500">
              {extent.widthMeters} × {extent.heightMeters} m
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[50, 150, 300, 500].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onChangeBufferMeters(val)}
                className={`rounded border px-2 py-1 font-mono text-[11px] tabular-nums transition-colors ${
                  bufferMeters === val
                    ? 'border-sky-600 bg-sky-50 font-semibold text-sky-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                +{val} m
              </button>
            ))}
            <label className="ml-auto flex items-center gap-1.5 text-[11px] text-slate-600">
              <span>Buffer (m):</span>
              <input
                type="number"
                min={0}
                max={2000}
                step={25}
                value={bufferMeters}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) {
                    onChangeBufferMeters(Math.max(0, Math.min(2000, v)));
                  }
                }}
                className="w-16 rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] tabular-nums text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Kjelde-CRS (SOSI):</span>
              <span className="font-mono text-slate-800">{extent.sourceEpsg}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">BBOX (EPSG:25832):</span>
              <span className="font-mono tabular-nums text-slate-800 text-right">
                {Math.round(extent.bufferedBounds25832.minE)}, {Math.round(extent.bufferedBounds25832.minN)} →{' '}
                {Math.round(extent.bufferedBounds25832.maxE)}, {Math.round(extent.bufferedBounds25832.maxN)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">WGS84-avgrensing:</span>
              <span className="font-mono tabular-nums text-slate-800 text-right">
                {extent.bufferedBoundsWgs84.minLon.toFixed(4)}°E, {extent.bufferedBoundsWgs84.minLat.toFixed(4)}°N →{' '}
                {extent.bufferedBoundsWgs84.maxLon.toFixed(4)}°E, {extent.bufferedBoundsWgs84.maxLat.toFixed(4)}°N
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Høgdedatum:</span>
              <span className="font-mono text-slate-800">{extent.verticalCrs}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onRequestKartverketDtm}
            disabled={isLoading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-60"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>Hent Kartverket WCS DTM og sjekk konvertering</span>
          </button>
        </div>

        {/* 3. WCS & Conversion Pipeline Status */}
        <div className="p-4 space-y-3">
          <div className="text-xs font-semibold text-slate-800">
            Status for WCS, GDAL og quantized-mesh
          </div>

          {errorMessage && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {errorMessage}
            </div>
          )}

          {prepareResult && (
            <div
              className={`rounded-lg border p-3 text-xs space-y-1.5 ${
                prepareResult.status === 'ready'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              <div className="flex items-start gap-2 font-semibold">
                {prepareResult.status === 'ready' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                )}
                <span>{prepareResult.message}</span>
              </div>

              <div className="space-y-0.5 pl-6 font-mono text-[11px] tabular-nums text-slate-700">
                <div>
                  Coverage: {prepareResult.coverageId} · Rutenett {prepareResult.requestedGrid.width}×
                  {prepareResult.requestedGrid.height} ({prepareResult.requestedGrid.resolutionMeters} m)
                </div>
                {prepareResult.wcsDownloaded && (
                  <div>
                    WCS GeoTIFF: {((prepareResult.geoTiffBytes || 0) / 1024).toFixed(1)} KB{' '}
                    {prepareResult.wcsCachedFromDisk ? '(henta frå mellomlager)' : '(lasta ned frå Kartverket)'}
                  </div>
                )}
                {prepareResult.elevationGrid && (
                  <div className="text-emerald-800">
                    3D-terreng (Three.js): {prepareResult.elevationGrid.width}×
                    {prepareResult.elevationGrid.height} · Kote{' '}
                    {prepareResult.elevationGrid.minElevM.toFixed(1)}–
                    {prepareResult.elevationGrid.maxElevM.toFixed(1)} m (NN2000)
                  </div>
                )}
                {prepareResult.tileUrl && (
                  <div>Fliseteneste: {prepareResult.tileUrl}/layer.json</div>
                )}
              </div>

              {prepareResult.status !== 'ready' && terrainMode === 'kartverket-dtm' && (
                <div className="pt-1 pl-6">
                  <button
                    type="button"
                    onClick={() => onChangeTerrainMode('cesium-world')}
                    className="font-semibold text-sky-800 underline hover:text-sky-900"
                  >
                    Byt til Cesium World Terrain som reservekjelde →
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTooling && (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {activeTooling.components.map((comp) => (
                <div key={comp.id} className="p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{comp.name}</span>
                    {comp.available ? (
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Tilgjengeleg</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-medium text-red-700">
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Manglar</span>
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">{comp.details}</p>
                  {comp.version && (
                    <div className="mt-0.5 font-mono text-[10px] text-slate-500">{comp.version}</div>
                  )}
                </div>
              ))}
            </div>
          )}

          {terrainMode === 'cesium-world' && !activeTooling?.cesiumViewerAvailable && (
            <p className="text-[11px] leading-relaxed text-slate-600">
              Cesium World Terrain er valt som reservekjelde. Sidan gjeldande 3D-vising nyttar Three.js i staden for CesiumJS CesiumTerrainProvider, nyttar 3D-flata lokale SOSI-høgdekoter der desse finst.
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
