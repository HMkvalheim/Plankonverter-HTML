import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  Box,
  CheckCircle2,
  Download,
  FileText,
  Info,
  Link2,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Search,
  X,
} from 'lucide-react';
import {
  formatUncertaintyReportMarkdown,
  type UncertaintyCategory,
  type UncertaintyItem,
  type UncertaintyReport,
  type UncertaintySeverity,
} from '../lib/uncertaintyAnalyzer';

interface UncertaintyReportWindowProps {
  mode: 'window' | 'page';
  report: UncertaintyReport;
  onClose?: () => void;
  onExpandToPage?: () => void;
  onJumpToFelt: (feltkode: string) => void;
  onNavigateTab?: (tab: 'plankart' | 'foeresegner' | 'eksport') => void;
  uncertainLinkCount?: number;
  onOpenLinkResolver?: () => void;
}

const LINK_UNCERTAINTY_IDS = new Set([
  'reg-unlinked-polygons',
  'reg-broad-hovedformaal-link',
  'reg-orphan-feltkoder',
  'reg-rules-without-feltkode',
]);

const CATEGORY_LABELS: Record<UncertaintyCategory, string> = {
  kart: 'Kart og SOSI',
  modell3d: '3D-modell',
  foeresegner: 'Føresegner',
};

const SEVERITY_META: Record<
  UncertaintySeverity,
  { label: string; textClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  hoyg: {
    label: 'Høg usikkerheit',
    textClass: 'text-red-700',
    Icon: AlertOctagon,
  },
  middels: {
    label: 'Middels usikkerheit',
    textClass: 'text-amber-700',
    Icon: AlertTriangle,
  },
  merknad: {
    label: 'Merknad',
    textClass: 'text-slate-600',
    Icon: Info,
  },
};

function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const UncertaintyReportWindow: React.FC<UncertaintyReportWindowProps> = ({
  mode,
  report,
  onClose,
  onExpandToPage,
  onJumpToFelt,
  onNavigateTab,
  uncertainLinkCount = 0,
  onOpenLinkResolver,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'alle' | UncertaintyCategory>('alle');
  const [severityFilter, setSeverityFilter] = useState<'alle' | UncertaintySeverity>('alle');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [pageSubView, setPageSubView] = useState<'funn' | 'matrise'>('funn');

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return report.items.filter((item) => {
      if (categoryFilter !== 'alle' && item.category !== categoryFilter) return false;
      if (severityFilter !== 'alle' && item.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.technicalDetail && item.technicalDetail.toLowerCase().includes(q)) ||
        item.affectedFeltkoder.some((fk) => fk.toLowerCase().includes(q))
      );
    });
  }, [report.items, categoryFilter, severityFilter, searchQuery]);

  const filteredMatrix = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return report.zoneMatrix.filter((row) => {
      if (!q) return true;
      return (
        row.feltkode.toLowerCase().includes(q) ||
        row.navn.toLowerCase().includes(q) ||
        row.kode.toLowerCase().includes(q) ||
        row.linkedRuleNumbers.some((n) => n.toLowerCase().includes(q))
      );
    });
  }, [report.zoneMatrix, searchQuery]);

  const handleDownloadReport = () => {
    const md = formatUncertaintyReportMarkdown(report);
    downloadMarkdown(`usikkerheitsrapport_${report.planId}.md`, md);
  };

  const renderItemRow = (item: UncertaintyItem, compact: boolean) => {
    const sev = SEVERITY_META[item.severity];
    const SevIcon = sev.Icon;

    return (
      <div key={item.id} className={compact ? 'p-4 space-y-2' : 'p-5 space-y-2.5'}>
        {/* Quiet unboxed metadata line */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1 font-semibold ${sev.textClass}`}>
              <SevIcon className="h-3.5 w-3.5 shrink-0" />
              <span>{sev.label}</span>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="font-medium text-slate-600">{CATEGORY_LABELS[item.category]}</span>
          </div>

          <div className="flex items-center gap-3">
            {LINK_UNCERTAINTY_IDS.has(item.id) && onOpenLinkResolver && (
              <button
                type="button"
                onClick={onOpenLinkResolver}
                className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
              >
                <Link2 className="h-3 w-3" />
                <span>Vel kopling</span>
              </button>
            )}

            {item.targetTab && onNavigateTab && item.targetTab !== 'plankart' && (
              <button
                type="button"
                onClick={() => onNavigateTab(item.targetTab!)}
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline whitespace-nowrap shrink-0"
              >
                <span>
                  {item.targetTab === 'foeresegner' ? 'Opne føresegner' : 'Sjå GML / XML'}
                </span>
                <ArrowUpRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <h4 className="text-sm font-semibold text-slate-900">{item.title}</h4>
        <p className="text-xs leading-relaxed text-slate-600">{item.description}</p>

        {item.technicalDetail && (
          <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-700 break-words">
            {item.technicalDetail}
          </div>
        )}

        <div className="text-xs text-slate-700">
          <span className="font-medium text-slate-900">Tilråding: </span>
          {item.recommendation}
        </div>

        {item.affectedFeltkoder.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] font-medium text-slate-500">Felt:</span>
            {item.affectedFeltkoder.slice(0, compact ? 6 : 16).map((fk) => (
              <button
                key={fk}
                type="button"
                onClick={() => onJumpToFelt(fk)}
                title={`Fokuser på ${fk} i 3D-kart`}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-sky-800 transition-colors hover:border-sky-400 hover:bg-sky-50"
              >
                <MapPin className="h-2.5 w-2.5 shrink-0" />
                <span>{fk}</span>
              </button>
            ))}
            {compact && item.affectedFeltkoder.length > 6 && (
              <span className="text-[11px] text-slate-500 tabular-nums">
                +{item.affectedFeltkoder.length - 6} fleire
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  // ---------------------------------------------------------------------------
  // MODE: FLOATING / DOCKED REPORT WINDOW INSIDE PLANKART WORKSPACE
  // ---------------------------------------------------------------------------
  if (mode === 'window') {
    return (
      <section
        aria-label="Rapportvindauge for usikkerheiter"
        className="absolute top-4 right-4 z-20 flex w-[430px] max-w-[calc(100%-2rem)] max-h-[calc(100%-8.5rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white/98 shadow-lg"
      >
        {/* Window Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span>Usikkerheitsrapport</span>
              <span aria-hidden="true">·</span>
              <span className="text-red-700 font-medium">{report.summary.hoyg} høg</span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 font-medium">{report.summary.middels} middels</span>
            </div>
            <h2 className="mt-0.5 truncate text-sm font-bold text-slate-900">
              Kart, 3D-modell og føresegner
            </h2>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onExpandToPage && (
              <button
                type="button"
                onClick={onExpandToPage}
                title="Opne full rapport"
                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Lukk rapportvindauge"
                className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Compact Coverage Strip */}
        <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50 text-xs">
          <div className="px-3 py-2">
            <div className="text-[11px] text-slate-500">Terreng</div>
            <div className="mt-0.5 font-medium text-slate-900 truncate">
              {report.summary.terrainSource === 'kartverket-dtm'
                ? 'Kartverket DTM'
                : report.summary.terrainSource === 'sosi-koter'
                  ? 'SOSI-koter'
                  : report.summary.terrainSource === 'ingen'
                    ? 'Ingen terreng'
                    : 'Syntetisk'}
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[11px] text-slate-500">3D-høgder</div>
            <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
              {report.summary.buildingZonesWithHeightCount}/{report.summary.buildingZonesTotalCount}
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[11px] text-slate-500">Føresegn-kopling</div>
            <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900">
              {report.summary.linkedZonesCount}/{report.summary.totalZonesCount} felt
            </div>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2">
          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5 text-[11px] font-medium">
            {(
              [
                { id: 'alle', label: `Alle (${report.summary.total})` },
                { id: 'kart', label: `Kart (${report.summary.byCategory.kart})` },
                { id: 'modell3d', label: `3D (${report.summary.byCategory.modell3d})` },
                { id: 'foeresegner', label: `Føresegner (${report.summary.byCategory.foeresegner})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`whitespace-nowrap shrink-0 rounded px-2 py-1 tabular-nums transition-colors ${
                  categoryFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filtrer alvorlegheitsgrad"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as 'alle' | UncertaintySeverity)}
            className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 focus:border-sky-600 focus:outline-none"
          >
            <option value="alle">Alle nivå</option>
            <option value="hoyg">Berre høg</option>
            <option value="middels">Berre middels</option>
            <option value="merknad">Berre merknad</option>
          </select>
        </div>

        {/* Scrollable Findings List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
          {filteredItems.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Ingen registrerte usikkerheiter med gjeldande filter.
            </div>
          ) : (
            filteredItems.map((item) => renderItemRow(item, true))
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleDownloadReport}
              className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-sky-800 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Last ned (.md)</span>
            </button>

            {uncertainLinkCount > 0 && onOpenLinkResolver && (
              <button
                type="button"
                onClick={onOpenLinkResolver}
                className="inline-flex items-center gap-1 font-semibold text-amber-800 hover:underline whitespace-nowrap shrink-0"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Vel koplingar ({uncertainLinkCount})</span>
              </button>
            )}
          </div>

          {onExpandToPage && (
            <button
              type="button"
              onClick={onExpandToPage}
              className="font-semibold text-sky-800 hover:underline whitespace-nowrap shrink-0"
            >
              Full oversikt →
            </button>
          )}
        </div>
      </section>
    );
  }

  // ---------------------------------------------------------------------------
  // MODE: FULL REPORT PAGE (RAPPORT TAB)
  // ---------------------------------------------------------------------------
  const linkedPct =
    report.summary.totalZonesCount > 0
      ? Math.round((report.summary.linkedZonesCount / report.summary.totalZonesCount) * 100)
      : 0;

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
              <span className="font-mono">{report.planId}</span>
              <span aria-hidden="true">·</span>
              <span>Usikkerheitsanalyse</span>
            </div>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">
              Usikkerheitsrapport — {report.plannavn}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Dokumentasjon av datakvalitet, tolkingstvil og modellantakingar ved generering av 2D-kart, 3D-modell og kopling til planføresegner.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {uncertainLinkCount > 0 && onOpenLinkResolver && (
              <button
                type="button"
                onClick={onOpenLinkResolver}
                className="flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Vel usikre koplingar ({uncertainLinkCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadReport}
              className="flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-sky-700" />
              <span>Last ned rapport (.md)</span>
            </button>
          </div>
        </div>

        {/* 4-Column Summary Strip (Single Elevation, Hairline Dividers) */}
        <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <AlertOctagon className="h-3.5 w-3.5 text-red-700" />
              <span>Høg / middels usikkerheit</span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-xl font-bold text-slate-900">{report.summary.hoyg}</span>
              <span className="text-xs text-slate-500">
                høg · {report.summary.middels} middels · {report.summary.merknad} merknad
              </span>
            </div>
          </div>

          <div className="p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <MapIcon className="h-3.5 w-3.5 text-sky-700" />
              <span>Terrenggrunnlag i 3D</span>
            </div>
            <div className="mt-1.5 text-sm font-semibold text-slate-900">
              {report.summary.terrainSource === 'kartverket-dtm'
                ? 'Kartverket DTM (NN2000)'
                : report.summary.terrainSource === 'sosi-koter'
                  ? 'SOSI høgdekurver (IDW)'
                  : report.summary.terrainSource === 'ingen'
                    ? 'Flatt nullplan (0 m)'
                    : 'Syntetisk skråplan'}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {report.summary.byCategory.modell3d} merknader til 3D-modell
            </div>
          </div>

          <div className="p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Box className="h-3.5 w-3.5 text-sky-700" />
              <span>Regulerte byggehøgder</span>
            </div>
            <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-900">
              {report.summary.buildingZonesWithHeightCount} / {report.summary.buildingZonesTotalCount}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">byggeområde har 3D-volum</div>
          </div>

          <div className="p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <FileText className="h-3.5 w-3.5 text-sky-700" />
              <span>Kopling til føresegner</span>
            </div>
            <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-900">
              {linkedPct} %
            </div>
            <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
              {report.summary.linkedZonesCount} av {report.summary.totalZonesCount} felt kopla
            </div>
          </div>
        </div>

        {/* Sub-view Switcher & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setPageSubView('funn')}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 transition-colors ${
                  pageSubView === 'funn'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Registrerte usikkerheiter ({report.summary.total})
              </button>
              <button
                type="button"
                onClick={() => setPageSubView('matrise')}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 transition-colors ${
                  pageSubView === 'matrise'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Felt-for-felt sporingsmatrise ({report.zoneMatrix.length})
              </button>
            </div>

            {pageSubView === 'funn' && (
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
                {(
                  [
                    { id: 'alle', label: 'Alle' },
                    { id: 'kart', label: `Kart (${report.summary.byCategory.kart})` },
                    { id: 'modell3d', label: `3D-modell (${report.summary.byCategory.modell3d})` },
                    { id: 'foeresegner', label: `Føresegner (${report.summary.byCategory.foeresegner})` },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 tabular-nums transition-colors ${
                      categoryFilter === cat.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {pageSubView === 'funn' && (
              <select
                aria-label="Filtrer etter alvorlegheitsgrad"
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value as 'alle' | UncertaintySeverity)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-sky-600 focus:outline-none"
              >
                <option value="alle">Alle alvorlegheitsgradar</option>
                <option value="hoyg">Berre høg usikkerheit</option>
                <option value="middels">Berre middels</option>
                <option value="merknad">Berre merknad</option>
              </select>
            )}

            <div className="relative flex-1 sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Søk i funn eller feltkode..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Content Body */}
        {pageSubView === 'funn' ? (
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {filteredItems.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Ingen usikkerheiter funne for valt filter.
              </div>
            ) : (
              filteredItems.map((item) => renderItemRow(item, false))
            )}
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Feltkode</th>
                    <th className="px-4 py-2.5 font-medium">Formål / Omsynssone</th>
                    <th className="px-4 py-2.5 font-medium">3D-høgde</th>
                    <th className="px-4 py-2.5 font-medium">Høgdekjelde</th>
                    <th className="px-4 py-2.5 font-medium">Kopla føresegner</th>
                    <th className="px-4 py-2.5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMatrix.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => onJumpToFelt(row.feltkode)}
                          className="inline-flex items-center gap-1 font-mono font-semibold text-sky-800 hover:underline"
                        >
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span>{row.feltkode}</span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-mono text-slate-500">{row.kode}</span>{' '}
                        <span className="text-slate-800">{row.navn}</span>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-800">
                        {row.heightSummary}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{row.hoydeKildeLabel}</td>
                      <td className="px-4 py-2.5">
                        {row.linkedRuleNumbers.length > 0 ? (
                          <span className="font-mono text-slate-800">
                            {row.linkedRuleNumbers.join(', ')}
                          </span>
                        ) : (
                          <span className="font-medium text-amber-700">Ikkje kopla</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {row.highestSeverity === 'hoyg' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-red-700">
                            <AlertOctagon className="h-3.5 w-3.5" />
                            <span>Høg ({row.issueCount})</span>
                          </span>
                        ) : row.highestSeverity === 'middels' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>Middels ({row.issueCount})</span>
                          </span>
                        ) : row.highestSeverity === 'merknad' ? (
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <Info className="h-3.5 w-3.5" />
                            <span>Merknad ({row.issueCount})</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>OK</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
