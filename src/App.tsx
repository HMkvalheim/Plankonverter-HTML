import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Download,
  FileCode2,
  FileText,
  Layers,
  Link2,
  MapPin,
  Mountain,
  Upload,
  X,
} from 'lucide-react';
import { Plankart3D } from './components/Plankart3D';
import { RegulationsView } from './components/RegulationsView';
import { CodeExportView } from './components/CodeExportView';
import { KodeverkView } from './components/KodeverkView';
import { UploadModal } from './components/UploadModal';
import { UncertaintyReportWindow } from './components/UncertaintyReportWindow';
import { TerrainPanelWindow } from './components/TerrainPanelWindow';
import { RegulationLinkModal } from './components/RegulationLinkModal';
import { computeBufferedExtentEpsg25832 } from './lib/crsTransform';
import { lookupFormaal, lookupHensyn } from './lib/kodeverk';
import {
  detectUncertainRegulationLinks,
  enrichPlanWithBestemmelser,
  findRulesForPolygon,
  getAllRegulationChoices,
  linkRuleToPolygonFeltkode,
} from './lib/mergePlanAndRegulations';
import { generatePlan5Gml } from './lib/plan5GmlGenerator';
import { generatePlanbestemmelserXml } from './lib/planbestemmelserXml';
import { SAMPLE_PLANS } from './lib/samplePlans';
import { parseSosiFile } from './lib/sosiParser';
import { analyzePlanUncertainties } from './lib/uncertaintyAnalyzer';
import type {
  BasemapMode,
  OsmBuilding,
  ParsedSosiPlan,
  RegulationRuleGroup,
  Reguleringsplanbestemmelser,
  TerrainMode,
  TerrainPrepareResult,
  TerrainToolingSummary,
} from './types/plan5';

type ActiveTab = 'plankart' | 'foeresegner' | 'rapport' | 'eksport' | 'kodeverk';

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('plankart');
  const [selectedSampleId, setSelectedSampleId] = useState<string>(SAMPLE_PLANS[0].id);
  const [customPlan, setCustomPlan] = useState<ParsedSosiPlan | null>(null);
  const [customBestemmelser, setCustomBestemmelser] =
    useState<Reguleringsplanbestemmelser | null>(null);
  const [selectedPolygonId, setSelectedPolygonId] = useState<string | null>(null);
  const [focusRequestId, setFocusRequestId] = useState<{ id: string; nonce: number } | null>(
    null
  );
  const [uploadModalOpen, setUploadModalOpen] = useState<boolean>(false);
  const [reportWindowOpen, setReportWindowOpen] = useState<boolean>(false);
  const [terrainPanelOpen, setTerrainPanelOpen] = useState<boolean>(false);
  const [terrainMode, setTerrainMode] = useState<TerrainMode>('kartverket-dtm');
  const [terrainBufferMeters, setTerrainBufferMeters] = useState<number>(150);
  const [terrainToolingSummary, setTerrainToolingSummary] =
    useState<TerrainToolingSummary | null>(null);
  const [terrainPrepareResult, setTerrainPrepareResult] =
    useState<TerrainPrepareResult | null>(null);
  const [terrainLoading, setTerrainLoading] = useState<boolean>(false);
  const [terrainError, setTerrainError] = useState<string | null>(null);
  const [isAiParsedBestemmelser, setIsAiParsedBestemmelser] = useState<boolean>(false);
  const [zoneFilter, setZoneFilter] = useState<'alle' | 'formaal' | 'hensyn'>('alle');
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('none');
  const [showOsmBuildings, setShowOsmBuildings] = useState<boolean>(true);
  const [osmBuildings, setOsmBuildings] = useState<OsmBuilding[]>([]);
  const [osmLoading, setOsmLoading] = useState<boolean>(false);
  const [osmError, setOsmError] = useState<string | null>(null);
  const [selectedOsmBuilding, setSelectedOsmBuilding] = useState<OsmBuilding | null>(null);
  const [confirmedLinkKeys, setConfirmedLinkKeys] = useState<Set<string>>(() => new Set());
  const [linkModalOpen, setLinkModalOpen] = useState<boolean>(false);
  const [inlineRuleChoice, setInlineRuleChoice] = useState<string>('');

  const terrainAbortRef = useRef<AbortController | null>(null);
  const osmAbortRef = useRef<AbortController | null>(null);
  const osmCacheRef = useRef<Map<string, OsmBuilding[]>>(new Map());

  const activeSample = useMemo(
    () => SAMPLE_PLANS.find((s) => s.id === selectedSampleId) || SAMPLE_PLANS[0],
    [selectedSampleId]
  );

  const baseParsedPlan = useMemo(() => {
    if (customPlan) return customPlan;
    return parseSosiFile(activeSample.sosiText, activeSample.title);
  }, [customPlan, activeSample]);

  const activeBestemmelser = useMemo(() => {
    if (customBestemmelser) return customBestemmelser;
    if (customPlan) return null;
    return activeSample.bestemmelser;
  }, [customBestemmelser, customPlan, activeSample]);

  const enrichedPlan = useMemo(
    () => enrichPlanWithBestemmelser(baseParsedPlan, activeBestemmelser),
    [baseParsedPlan, activeBestemmelser]
  );

  const planExtent = useMemo(
    () => computeBufferedExtentEpsg25832(enrichedPlan, terrainBufferMeters),
    [enrichedPlan, terrainBufferMeters]
  );

  const requestKartverketDtm = useCallback(async () => {
    if (terrainAbortRef.current) {
      terrainAbortRef.current.abort();
    }
    const controller = new AbortController();
    terrainAbortRef.current = controller;

    setTerrainLoading(true);
    setTerrainError(null);
    try {
      const resp = await fetch('/api/terrain/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          planId: enrichedPlan.header.planid,
          coverageId: 'nhm_dtm_topo_25832',
          bbox25832: planExtent.bufferedBounds25832,
          bufferMeters: terrainBufferMeters,
          sourceEpsg: planExtent.sourceEpsg,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data?.error || `Feil frå tenar (HTTP ${resp.status}).`);
      }
      setTerrainPrepareResult(data as TerrainPrepareResult);
      if (data?.tooling) {
        setTerrainToolingSummary(data.tooling as TerrainToolingSummary);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setTerrainError(
        err instanceof Error ? err.message : 'Klarte ikkje hente Kartverket DTM frå WCS.'
      );
    } finally {
      if (terrainAbortRef.current === controller) {
        setTerrainLoading(false);
      }
    }
  }, [enrichedPlan.header.planid, planExtent, terrainBufferMeters]);

  useEffect(() => {
    let active = true;
    fetch('/api/terrain/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.tooling) {
          setTerrainToolingSummary(data.tooling as TerrainToolingSummary);
        }
      })
      .catch(() => {
        // Non-blocking background check
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (terrainMode !== 'kartverket-dtm') return;
    const timer = window.setTimeout(() => {
      void requestKartverketDtm();
    }, 350);
    return () => {
      window.clearTimeout(timer);
    };
  }, [terrainMode, requestKartverketDtm]);

  useEffect(() => {
    if (!showOsmBuildings) {
      osmAbortRef.current?.abort();
      setOsmLoading(false);
      return;
    }

    const bbox = planExtent.bufferedBoundsWgs84;
    const cacheKey = `${bbox.minLon.toFixed(5)},${bbox.minLat.toFixed(5)},${bbox.maxLon.toFixed(5)},${bbox.maxLat.toFixed(5)}`;
    const cached = osmCacheRef.current.get(cacheKey);
    if (cached) {
      setOsmBuildings(cached);
      setOsmError(null);
      setOsmLoading(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      osmAbortRef.current?.abort();
      const controller = new AbortController();
      osmAbortRef.current = controller;

      setOsmLoading(true);
      setOsmError(null);
      try {
        const resp = await fetch('/api/osm/buildings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ bboxWgs84: bbox }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data?.error || `Feil frå OSM-tenar (HTTP ${resp.status}).`);
        }
        const buildings = Array.isArray(data?.buildings) ? (data.buildings as OsmBuilding[]) : [];
        osmCacheRef.current.set(cacheKey, buildings);
        setOsmBuildings(buildings);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setOsmError(
          err instanceof Error ? err.message : 'Klarte ikkje hente eksisterande bygg frå OSM.'
        );
      } finally {
        if (osmAbortRef.current === controller) {
          setOsmLoading(false);
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [showOsmBuildings, planExtent.bufferedBoundsWgs84]);

  useEffect(() => {
    return () => {
      terrainAbortRef.current?.abort();
      osmAbortRef.current?.abort();
    };
  }, []);

  const uncertainLinks = useMemo(
    () => detectUncertainRegulationLinks(baseParsedPlan, activeBestemmelser, confirmedLinkKeys),
    [baseParsedPlan, activeBestemmelser, confirmedLinkKeys]
  );

  const allRegulationChoices = useMemo(
    () => getAllRegulationChoices(activeBestemmelser),
    [activeBestemmelser]
  );

  const uncertaintyReport = useMemo(
    () =>
      analyzePlanUncertainties(baseParsedPlan, enrichedPlan, activeBestemmelser, {
        isAiParsedBestemmelser,
        terrainMode,
        terrainResult: terrainPrepareResult,
        confirmedLinkKeys,
      }),
    [
      baseParsedPlan,
      enrichedPlan,
      activeBestemmelser,
      isAiParsedBestemmelser,
      terrainMode,
      terrainPrepareResult,
      confirmedLinkKeys,
    ]
  );

  const gmlOutput = useMemo(
    () => generatePlan5Gml(enrichedPlan, activeBestemmelser),
    [enrichedPlan, activeBestemmelser]
  );

  const xmlOutput = useMemo(() => {
    if (activeBestemmelser) {
      return generatePlanbestemmelserXml(activeBestemmelser);
    }
    // Synthesize minimal valid Planbestemmelser XML from SOSI metadata if PDF hasn't been uploaded yet
    const nowIso = new Date().toISOString();
    const fallbackBestemmelser: Reguleringsplanbestemmelser = {
      identifikasjon: {
        lokalId: `pb_${enrichedPlan.header.planid}`,
        navnerom: `https://data.geonorge.no/kommune/${enrichedPlan.header.kommunenummer}/planbestemmelser`,
        versjonId: '5.0',
      },
      oppdateringsdato: nowIso,
      nasjonalArealplanId: {
        kommunenummer: {
          kode: enrichedPlan.header.kommunenummer,
          beskrivelse: enrichedPlan.header.kommunenavn,
        },
        landkode: 'NO',
        planid: enrichedPlan.header.planid,
      },
      plantype: { kode: enrichedPlan.header.plantype, beskrivelse: 'Detaljregulering' },
      plannavn: enrichedPlan.header.plannavn,
      lovreferanse: { kode: enrichedPlan.header.lovreferanse, beskrivelse: 'Plan- og bygningsloven 2008' },
      juridiskDokument: [],
      kravOmDetaljregulering: [],
      fellesbestemmelse: [],
      rekkefoelgebestemmelse: [],
      omraadebestemmelse: [],
      formaalsbestemmelse: [],
      hensynsbestemmelse: [],
    };
    return generatePlanbestemmelserXml(fallbackBestemmelser);
  }, [activeBestemmelser, enrichedPlan]);

  const selectedPolygon = useMemo(
    () => enrichedPlan.polygons.find((p) => p.id === selectedPolygonId) || null,
    [enrichedPlan, selectedPolygonId]
  );

  const selectedPolygonUncertainLink = useMemo(
    () =>
      selectedPolygon
        ? uncertainLinks.find((item) => item.polygon?.id === selectedPolygon.id) || null
        : null,
    [selectedPolygon, uncertainLinks]
  );

  useEffect(() => {
    if (selectedPolygonUncertainLink && selectedPolygonUncertainLink.candidateRules.length > 0) {
      const top = selectedPolygonUncertainLink.candidateRules[0];
      setInlineRuleChoice(`${top.ruleGroup}:${top.ruleId}`);
    } else {
      setInlineRuleChoice('');
    }
  }, [selectedPolygonUncertainLink]);

  const linkedRules = useMemo(
    () => findRulesForPolygon(selectedPolygon, activeBestemmelser),
    [selectedPolygon, activeBestemmelser]
  );

  const sidebarPolygons = useMemo(() => {
    return enrichedPlan.polygons.filter((p) => {
      if (p.category === 'omraade') return false;
      if (zoneFilter === 'formaal') return p.category === 'formaal';
      if (zoneFilter === 'hensyn') return p.category === 'hensyn';
      return true;
    });
  }, [enrichedPlan.polygons, zoneFilter]);

  const handleSelectSample = (id: string) => {
    setCustomPlan(null);
    setCustomBestemmelser(null);
    setIsAiParsedBestemmelser(false);
    setSelectedSampleId(id);
    setSelectedPolygonId(null);
    setSelectedOsmBuilding(null);
    setConfirmedLinkKeys(new Set());
    setLinkModalOpen(false);
  };

  const handleLinkRuleToFelt = (params: {
    ruleGroup: RegulationRuleGroup;
    ruleId: string;
    targetFeltkode: string;
    replaceFeltkode?: string;
  }) => {
    if (!activeBestemmelser) return;
    const next = linkRuleToPolygonFeltkode(activeBestemmelser, params);
    setCustomBestemmelser(next);
  };

  const handleConfirmLinkAsIs = (key: string) => {
    setConfirmedLinkKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const handleApplyConversion = (
    nextPlan: ParsedSosiPlan | null,
    nextBestemmelser: Reguleringsplanbestemmelser | null
  ) => {
    if (nextPlan) {
      setCustomPlan(nextPlan);
      setSelectedPolygonId(null);
      setSelectedOsmBuilding(null);
    }
    if (nextBestemmelser) {
      setCustomBestemmelser(nextBestemmelser);
      setIsAiParsedBestemmelser(true);
    }
    const freshPlan = nextPlan || baseParsedPlan;
    const freshRules = nextBestemmelser || activeBestemmelser;
    const freshUncertain = detectUncertainRegulationLinks(freshPlan, freshRules);
    setConfirmedLinkKeys(new Set());
    setActiveTab('plankart');
    if (freshUncertain.length > 0) {
      setLinkModalOpen(true);
    } else {
      setReportWindowOpen(true);
    }
  };

  const handleJumpToFelt = (feltkode: string) => {
    const match = enrichedPlan.polygons.find(
      (p) => p.feltkode.toLowerCase() === feltkode.toLowerCase()
    );
    setActiveTab('plankart');
    if (match) {
      setSelectedOsmBuilding(null);
      setSelectedPolygonId(match.id);
      setFocusRequestId({ id: match.id, nonce: Date.now() });
    }
  };

  const handleDownloadGml = () => {
    downloadTextFile(
      `${enrichedPlan.header.planid}_plankart_50.gml`,
      gmlOutput,
      'application/gml+xml'
    );
  };

  const handleDownloadXml = () => {
    downloadTextFile(
      `planbestemmelser_${enrichedPlan.header.planid}.xml`,
      xmlOutput,
      'application/xml'
    );
  };

  const handleDownloadBundle = () => {
    handleDownloadGml();
    setTimeout(() => handleDownloadXml(), 180);
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-50 text-slate-900">
      {/* Top Bar Contract: [Brand title, 1 line] — [4 nav links, single line] — [1 primary CTA] */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-slate-200 bg-white px-6">
        <button
          type="button"
          onClick={() => setActiveTab('plankart')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Plankart 5.0
        </button>

        <nav className="flex items-center gap-6 text-sm font-medium">
          {(
            [
              { id: 'plankart', label: 'Plankart' },
              { id: 'foeresegner', label: 'Føresegner' },
              { id: 'rapport', label: 'Rapport' },
              { id: 'eksport', label: 'GML / XML' },
              { id: 'kodeverk', label: 'Kodeverk' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative py-4 whitespace-nowrap shrink-0 transition-colors ${
                  active ? 'text-sky-800 font-semibold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-sky-700" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleDownloadBundle}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Last ned GML &amp; XML</span>
          </button>
        </div>
      </header>

      {/* Main Content Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Plan & Zone Sidebar (visible in Plankart view) */}
        {activeTab === 'plankart' && (
          <aside className="flex w-72 shrink-0 flex-col border-r border-slate-200 bg-white">
            {/* Active Plan Summary & Upload Trigger */}
            <div className="border-b border-slate-200 p-4 space-y-3">
              <div>
                <div className="text-xs text-slate-500 tabular-nums">
                  {enrichedPlan.header.planid} · {enrichedPlan.header.kommunenavn}
                </div>
                <h1 className="mt-0.5 truncate text-sm font-bold text-slate-900">
                  {enrichedPlan.header.plannavn}
                </h1>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <span>{enrichedPlan.stats.formaalCount} formål</span>
                  <span aria-hidden="true">·</span>
                  <span>{enrichedPlan.stats.hensynCount} omsyn</span>
                  <span aria-hidden="true">·</span>
                  <span>{(enrichedPlan.stats.totalAreaSqm / 1000).toFixed(1)} daa</span>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setUploadModalOpen(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 transition-colors hover:bg-sky-100"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Last opp SOSI og PDF</span>
                </button>

                <button
                  type="button"
                  onClick={() => setReportWindowOpen((v) => !v)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    reportWindowOpen
                      ? 'border-amber-300 bg-amber-50 text-amber-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    <span>Rapportvindauge</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-600">
                    {uncertaintyReport.summary.total} funn
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setTerrainPanelOpen((v) => !v)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    terrainPanelOpen
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Mountain className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                    <span>Terrengkjelde</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-600 truncate">
                    {terrainMode === 'kartverket-dtm'
                      ? 'Kartverket DTM'
                      : terrainMode === 'cesium-world'
                        ? 'Cesium World'
                        : 'Ingen'}
                  </span>
                </button>

                {uncertainLinks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLinkModalOpen(true)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950 transition-colors hover:bg-amber-100"
                  >
                    <span className="flex items-center gap-1.5">
                      <Link2 className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                      <span>Vel usikre koplingar</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-amber-900">
                      {uncertainLinks.length} val
                    </span>
                  </button>
                )}
              </div>

              {/* Sample / Plan Switcher */}
              <div className="space-y-1">
                <label
                  htmlFor="plan-select"
                  className="block text-[11px] font-medium text-slate-500"
                >
                  Vel aktiv reguleringsplan
                </label>
                <select
                  id="plan-select"
                  value={customPlan ? 'custom' : selectedSampleId}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') {
                      handleSelectSample(e.target.value);
                    }
                  }}
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-sky-600 focus:outline-none"
                >
                  {customPlan && (
                    <option value="custom">Opplasta: {customPlan.header.plannavn}</option>
                  )}
                  {SAMPLE_PLANS.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.title} ({sp.planId})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Filter Segmented Control */}
            <div className="border-b border-slate-200 px-4 py-2.5">
              <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-0.5 text-[11px] font-medium">
                {(
                  [
                    { id: 'alle', label: 'Alle' },
                    { id: 'formaal', label: 'Formål' },
                    { id: 'hensyn', label: 'Omsyn' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setZoneFilter(f.id)}
                    className={`rounded py-1 transition-colors ${
                      zoneFilter === f.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Zone List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {sidebarPolygons.map((poly) => {
                const isSelected = poly.id === selectedPolygonId;
                const isHensyn = poly.category === 'hensyn';
                const swatchColor = isHensyn
                  ? lookupHensyn(poly.hensynsKode).color
                  : lookupFormaal(poly.formaalKode).color;
                const labelName = isHensyn
                  ? poly.hensynsNavn || poly.hensynsKode
                  : poly.formaalNavn || poly.formaalKode;

                return (
                  <button
                    key={poly.id}
                    type="button"
                    onClick={() => {
                      setSelectedOsmBuilding(null);
                      setSelectedPolygonId(poly.id);
                      setFocusRequestId({ id: poly.id, nonce: Date.now() });
                    }}
                    className={`flex w-full items-start gap-2.5 px-4 py-2.5 text-left transition-colors ${
                      isSelected ? 'bg-sky-50/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="mt-1 h-3 w-3 shrink-0 rounded-sm border border-slate-300"
                      style={{ backgroundColor: swatchColor }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-xs font-semibold text-slate-900">
                          {poly.feltkode}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500">
                          {Math.round(poly.areaSqm).toLocaleString('nn-NO')} m²
                        </span>
                      </div>
                      <div className="truncate text-xs text-slate-600">{labelName}</div>
                      {poly.maxHoydeMeter !== undefined ? (
                        <div className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                          Maks {poly.maxHoydeMeter.toFixed(1)} m
                          {poly.utnyttingBYA !== undefined ? ` · BYA ${poly.utnyttingBYA}%` : ''}
                        </div>
                      ) : poly.maxKoteMeter !== undefined ? (
                        <div className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                          Makskote +{poly.maxKoteMeter.toFixed(1)} m
                        </div>
                      ) : poly.category === 'formaal' && lookupFormaal(poly.formaalKode).isBuildingZone ? (
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          Ikkje regulert byggehøgde
                        </div>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Quick Individual Downloads Footer */}
            <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
              <button
                type="button"
                onClick={handleDownloadGml}
                className="flex items-center gap-1 font-medium text-slate-700 hover:text-sky-800"
              >
                <FileCode2 className="h-3.5 w-3.5" />
                <span>Plan 5.0 .gml</span>
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={handleDownloadXml}
                className="flex items-center gap-1 font-medium text-slate-700 hover:text-sky-800"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Føresegner .xml</span>
              </button>
            </div>
          </aside>
        )}

        {/* Main Viewport */}
        <main className="relative flex-1 min-w-0 overflow-hidden">
          {activeTab === 'plankart' && (
            <>
              <Plankart3D
                plan={enrichedPlan}
                bestemmelser={activeBestemmelser}
                selectedPolygonId={selectedPolygonId}
                onSelectPolygon={(poly) => {
                  if (poly) setSelectedOsmBuilding(null);
                  setSelectedPolygonId(poly?.id || null);
                }}
                focusRequestId={focusRequestId}
                terrainMode={terrainMode}
                terrainElevationGrid={
                  terrainMode === 'kartverket-dtm' ? terrainPrepareResult?.elevationGrid ?? null : null
                }
                onOpenTerrainPanel={() => setTerrainPanelOpen((v) => !v)}
                basemapMode={basemapMode}
                onChangeBasemapMode={(mode) => setBasemapMode(mode)}
                osmBuildings={osmBuildings}
                showOsmBuildings={showOsmBuildings}
                onToggleOsmBuildings={() => setShowOsmBuildings((v) => !v)}
                osmLoading={osmLoading}
                osmError={osmError}
                selectedOsmBuildingId={selectedOsmBuilding?.id || null}
                onSelectOsmBuilding={(building) => {
                  if (building) setSelectedPolygonId(null);
                  setSelectedOsmBuilding(building);
                }}
              />

              <TerrainPanelWindow
                open={terrainPanelOpen}
                onClose={() => setTerrainPanelOpen(false)}
                terrainMode={terrainMode}
                onChangeTerrainMode={(next) => setTerrainMode(next)}
                basemapMode={basemapMode}
                onChangeBasemapMode={(next) => setBasemapMode(next)}
                bufferMeters={terrainBufferMeters}
                onChangeBufferMeters={(meters) => setTerrainBufferMeters(meters)}
                extent={planExtent}
                isLoading={terrainLoading}
                errorMessage={terrainError}
                prepareResult={terrainPrepareResult}
                toolingSummary={terrainToolingSummary}
                onRequestKartverketDtm={() => void requestKartverketDtm()}
              />

              {!reportWindowOpen && (
                <div className="absolute top-4 right-4 z-10 flex flex-wrap items-center justify-end gap-2">
                  {uncertainLinks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setLinkModalOpen(true)}
                      className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50/95 px-3 py-2 text-xs font-semibold text-amber-950 shadow-sm transition-colors hover:bg-amber-100 whitespace-nowrap"
                    >
                      <Link2 className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                      <span>Usikker føresegn-kopling</span>
                      <span className="text-amber-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono tabular-nums">
                        Vel ({uncertainLinks.length})
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setReportWindowOpen(true)}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs font-medium text-slate-800 shadow-sm transition-colors hover:border-amber-300 hover:bg-amber-50/95 whitespace-nowrap"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    <span>Usikkerheitsrapport</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {uncertaintyReport.summary.hoyg > 0
                        ? `${uncertaintyReport.summary.hoyg} høg / ${uncertaintyReport.summary.total} totalt`
                        : `${uncertaintyReport.summary.total} funn`}
                    </span>
                  </button>
                </div>
              )}

              {reportWindowOpen && (
                <UncertaintyReportWindow
                  mode="window"
                  report={uncertaintyReport}
                  onClose={() => setReportWindowOpen(false)}
                  onExpandToPage={() => {
                    setReportWindowOpen(false);
                    setActiveTab('rapport');
                  }}
                  onJumpToFelt={handleJumpToFelt}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                  uncertainLinkCount={uncertainLinks.length}
                  onOpenLinkResolver={() => setLinkModalOpen(true)}
                />
              )}
            </>
          )}

          {activeTab === 'foeresegner' && (
            <RegulationsView
              bestemmelser={activeBestemmelser}
              planPolygons={enrichedPlan.polygons}
              onUpdateBestemmelser={(next) => setCustomBestemmelser(next)}
              onJumpToFelt={handleJumpToFelt}
            />
          )}

          {activeTab === 'rapport' && (
            <UncertaintyReportWindow
              mode="page"
              report={uncertaintyReport}
              onJumpToFelt={handleJumpToFelt}
              onNavigateTab={(tab) => setActiveTab(tab)}
              uncertainLinkCount={uncertainLinks.length}
              onOpenLinkResolver={() => setLinkModalOpen(true)}
            />
          )}

          {activeTab === 'eksport' && (
            <CodeExportView
              planId={enrichedPlan.header.planid}
              gmlString={gmlOutput}
              xmlString={xmlOutput}
              onDownloadGml={handleDownloadGml}
              onDownloadXml={handleDownloadXml}
            />
          )}

          {activeTab === 'kodeverk' && <KodeverkView plan={enrichedPlan} />}
        </main>

        {/* Contextual Right Zone Inspector (only shown when a zone is selected in Plankart view) */}
        {activeTab === 'plankart' && selectedPolygon && (
          <aside className="flex w-80 shrink-0 flex-col border-l border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin className="h-4 w-4 shrink-0 text-sky-700" />
                <span className="truncate font-mono text-sm font-bold text-slate-900">
                  {selectedPolygon.feltkode}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPolygonId(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Lukk eigenskapar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* Classification */}
              <div>
                <div className="text-xs text-slate-500">
                  {selectedPolygon.objtype} · SOSI-kode{' '}
                  <span className="font-mono font-medium text-slate-800">
                    {selectedPolygon.formaalKode || selectedPolygon.hensynsKode || '—'}
                  </span>
                </div>
                <h3 className="mt-1 text-base font-semibold text-slate-900">
                  {selectedPolygon.formaalNavn ||
                    selectedPolygon.hensynsNavn ||
                    selectedPolygon.feltkode}
                </h3>
                {selectedPolygon.beskrivelse && (
                  <p className="mt-1 text-xs text-slate-600">{selectedPolygon.beskrivelse}</p>
                )}
              </div>

              {/* Metrics Grid */}
              <div className="grid grid-cols-2 gap-3 border-y border-slate-200 py-3.5 text-xs">
                <div>
                  <div className="text-slate-500">Areal</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {Math.round(selectedPolygon.areaSqm).toLocaleString('nn-NO')} m²
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Vertikalnivå</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {selectedPolygon.vertikalnivaa === 1 ? 'På grunnen (1)' : selectedPolygon.vertikalnivaa}
                  </div>
                </div>
                {selectedPolygon.maxHoydeMeter !== undefined ? (
                  <div>
                    <div className="text-slate-500">
                      Maks byggehøgde
                      {selectedPolygon.hoydeKilde === 'foeresegner'
                        ? ' (føresegner)'
                        : selectedPolygon.hoydeKilde === 'sosi'
                          ? ' (SOSI)'
                          : selectedPolygon.hoydeKilde === 'etasjer'
                            ? ' (frå etasjar)'
                            : ''}
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {selectedPolygon.maxHoydeMeter.toFixed(1)} m
                    </div>
                  </div>
                ) : selectedPolygon.maxKoteMeter !== undefined ? (
                  <div>
                    <div className="text-slate-500">Makskote (SOSI)</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                      +{selectedPolygon.maxKoteMeter.toFixed(1)} m
                    </div>
                  </div>
                ) : selectedPolygon.category === 'formaal' &&
                  lookupFormaal(selectedPolygon.formaalKode).isBuildingZone ? (
                  <div>
                    <div className="text-slate-500">Byggehøgde</div>
                    <div className="mt-0.5 text-xs font-medium text-slate-400">Ikkje regulert</div>
                  </div>
                ) : null}
                {selectedPolygon.utnyttingBYA !== undefined && (
                  <div>
                    <div className="text-slate-500">Utnytting (%-BYA)</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {selectedPolygon.utnyttingBYA} %
                    </div>
                  </div>
                )}
              </div>

              {/* Linked Plan 5.0 Regulations */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-800">
                    Kopla Plan 5.0-føresegner
                  </h4>
                  <button
                    type="button"
                    onClick={() => setActiveTab('foeresegner')}
                    className="text-xs font-medium text-sky-700 hover:underline"
                  >
                    Rediger
                  </button>
                </div>

                {linkedRules.formaalRules.length === 0 &&
                linkedRules.hensynRules.length === 0 &&
                linkedRules.omraadeRules.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Ingen spesifikke føresegner kopla direkte til feltkode {selectedPolygon.feltkode}.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {linkedRules.formaalRules.map((r) => (
                      <div
                        key={r.identifikasjon.lokalId}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                      >
                        <div className="font-semibold text-slate-900">
                          {r.nummerering} {r.overskrift}
                        </div>
                        <p className="mt-1.5 leading-relaxed text-slate-700">
                          {r.tekst.tekstInnhold}
                        </p>
                      </div>
                    ))}
                    {linkedRules.omraadeRules.map((r) => (
                      <div
                        key={r.identifikasjon.lokalId}
                        className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-xs"
                      >
                        <div className="font-semibold text-indigo-950">
                          {r.nummerering} {r.overskrift}
                        </div>
                        <p className="mt-1.5 leading-relaxed text-indigo-900">
                          {r.tekst.tekstInnhold}
                        </p>
                      </div>
                    ))}
                    {linkedRules.hensynRules.map((r) => (
                      <div
                        key={r.identifikasjon.lokalId}
                        className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs"
                      >
                        <div className="font-semibold text-amber-950">
                          {r.nummerering} {r.overskrift}
                        </div>
                        <p className="mt-1.5 leading-relaxed text-amber-900">
                          {r.tekst.tekstInnhold}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {linkedRules.rekkefoelgeCount > 0 && (
                  <div className="flex items-center gap-1.5 text-xs text-slate-600">
                    <Layers className="h-3.5 w-3.5 text-sky-700" />
                    <span>{linkedRules.rekkefoelgeCount} rekkefølgjekrav knytt til feltet</span>
                  </div>
                )}

                {selectedPolygonUncertainLink && activeBestemmelser && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                        <Link2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Usikker føresegn-kopling</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setLinkModalOpen(true)}
                        className="text-[11px] font-medium text-sky-800 hover:underline"
                      >
                        Alle val
                      </button>
                    </div>
                    <p className="text-[11px] leading-snug text-amber-900">
                      Vel kva føresegn som skal gjelde for {selectedPolygon.feltkode}:
                    </p>
                    <select
                      aria-label={`Vel føresegn for ${selectedPolygon.feltkode}`}
                      value={inlineRuleChoice}
                      onChange={(e) => setInlineRuleChoice(e.target.value)}
                      className="w-full rounded border border-amber-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-sky-600 focus:outline-none"
                    >
                      <option value="">Vel føresegn…</option>
                      {allRegulationChoices.map((rc) => (
                        <option
                          key={`${rc.ruleGroup}:${rc.ruleId}`}
                          value={`${rc.ruleGroup}:${rc.ruleId}`}
                        >
                          {rc.nummerering} — {rc.overskrift}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!inlineRuleChoice}
                        onClick={() => {
                          const sep = inlineRuleChoice.indexOf(':');
                          if (sep <= 0) return;
                          handleLinkRuleToFelt({
                            ruleGroup: inlineRuleChoice.slice(0, sep) as RegulationRuleGroup,
                            ruleId: inlineRuleChoice.slice(sep + 1),
                            targetFeltkode: selectedPolygon.feltkode,
                          });
                        }}
                        className="flex-1 rounded bg-sky-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                      >
                        Kople føresegn
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmLinkAsIs(selectedPolygonUncertainLink.key)}
                        className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Behald
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Zone-specific Uncertainty Summary */}
              {(() => {
                const zoneRow = uncertaintyReport.zoneMatrix.find(
                  (z) => z.id === selectedPolygon.id
                );
                if (!zoneRow || zoneRow.issueCount === 0) return null;
                return (
                  <div className="border-t border-slate-200 pt-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {zoneRow.issueCount} usikkerheit{zoneRow.issueCount === 1 ? '' : 'er'} på feltet
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setReportWindowOpen(true)}
                        className="text-xs font-medium text-sky-700 hover:underline"
                      >
                        Opne rapport
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </aside>
        )}

        {/* Contextual Right OSM Building Inspector */}
        {activeTab === 'plankart' && !selectedPolygon && selectedOsmBuilding && (
          <aside className="flex w-80 shrink-0 flex-col border-l border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="h-4 w-4 shrink-0 text-slate-700" />
                <span className="truncate text-sm font-bold text-slate-900">
                  {selectedOsmBuilding.name || 'Eksisterande bygg (OSM)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOsmBuilding(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Lukk bygningsinformasjon"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              <div>
                <div className="text-slate-500">OpenStreetMap · {selectedOsmBuilding.id}</div>
                <h3 className="mt-1 text-base font-semibold text-slate-900">
                  {selectedOsmBuilding.name || `Bygg (${selectedOsmBuilding.buildingType})`}
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-3 border-y border-slate-200 py-3.5">
                <div>
                  <div className="text-slate-500">Bygningstype</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900">
                    {selectedOsmBuilding.buildingType}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Høgde i 3D</div>
                  <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                    {selectedOsmBuilding.heightM.toFixed(1)} m
                  </div>
                </div>
                {selectedOsmBuilding.levels !== undefined && (
                  <div>
                    <div className="text-slate-500">Etasjar (OSM)</div>
                    <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                      {selectedOsmBuilding.levels}
                    </div>
                  </div>
                )}
                {selectedOsmBuilding.bygningsnr && (
                  <div>
                    <div className="text-slate-500">Bygningsnummer</div>
                    <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
                      {selectedOsmBuilding.bygningsnr}
                    </div>
                  </div>
                )}
                <div>
                  <div className="text-slate-500">Høgdekjelde</div>
                  <div className="mt-0.5 font-medium text-slate-800">
                    {selectedOsmBuilding.heightSource === 'osm-height'
                      ? 'OSM height-tag'
                      : selectedOsmBuilding.heightSource === 'osm-levels'
                        ? 'OSM etasjar'
                        : 'Estimert ut frå bygningstype'}
                  </div>
                </div>
                {selectedOsmBuilding.roofShape && (
                  <div>
                    <div className="text-slate-500">Takform</div>
                    <div className="mt-0.5 font-mono text-slate-800">
                      {selectedOsmBuilding.roofShape}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowOsmBuildings(false)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-700 hover:bg-slate-100"
              >
                Skjul eksisterande OSM-bygg i kartet
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* Upload & Convert Modal */}
      <UploadModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        currentPlan={enrichedPlan}
        onApplyConversion={handleApplyConversion}
      />

      {/* Interactive Disambiguation Modal for Regulation Links */}
      <RegulationLinkModal
        open={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        uncertainLinks={uncertainLinks}
        plan={baseParsedPlan}
        bestemmelser={activeBestemmelser}
        onLinkRuleToFelt={handleLinkRuleToFelt}
        onConfirmAsIs={handleConfirmLinkAsIs}
        onJumpToFelt={handleJumpToFelt}
      />
    </div>
  );
}
