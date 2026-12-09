import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Link2,
  MapPin,
  X,
} from 'lucide-react';
import { getAllRegulationChoices } from '../lib/mergePlanAndRegulations';
import type {
  ParsedSosiPlan,
  RegulationRuleGroup,
  Reguleringsplanbestemmelser,
  UncertainLinkItem,
} from '../types/plan5';

interface RegulationLinkModalProps {
  open: boolean;
  onClose: () => void;
  uncertainLinks: UncertainLinkItem[];
  plan: ParsedSosiPlan;
  bestemmelser: Reguleringsplanbestemmelser | null;
  onLinkRuleToFelt: (params: {
    ruleGroup: RegulationRuleGroup;
    ruleId: string;
    targetFeltkode: string;
    replaceFeltkode?: string;
  }) => void;
  onConfirmAsIs: (key: string) => void;
  onJumpToFelt: (feltkode: string) => void;
}

const KIND_LABELS: Record<UncertainLinkItem['kind'], string> = {
  'unlinked-polygon': 'Arealføremål utan føresegn',
  'broad-fallback-polygon': 'Berre kopla via fellesføresegn',
  'orphan-rule-feltkode': 'Ukjend feltkode i føresegn',
  'rule-without-feltkode': 'Føresegn utan feltkode',
};

export const RegulationLinkModal: React.FC<RegulationLinkModalProps> = ({
  open,
  onClose,
  uncertainLinks,
  plan,
  bestemmelser,
  onLinkRuleToFelt,
  onConfirmAsIs,
  onJumpToFelt,
}) => {
  const [selectedRuleByItem, setSelectedRuleByItem] = useState<Record<string, string>>({});
  const [selectedFeltByItem, setSelectedFeltByItem] = useState<Record<string, string>>({});

  const allRuleChoices = useMemo(() => getAllRegulationChoices(bestemmelser), [bestemmelser]);
  const allPolygonChoices = useMemo(
    () => plan.polygons.filter((p) => p.category !== 'omraade'),
    [plan.polygons]
  );

  // Pre-seed default dropdown selections from top ranked candidates
  useEffect(() => {
    if (!open) return;
    setSelectedRuleByItem((prev) => {
      const next = { ...prev };
      for (const item of uncertainLinks) {
        if (!next[item.key] && item.candidateRules.length > 0) {
          const top = item.candidateRules[0];
          next[item.key] = `${top.ruleGroup}:${top.ruleId}`;
        }
      }
      return next;
    });
    setSelectedFeltByItem((prev) => {
      const next = { ...prev };
      for (const item of uncertainLinks) {
        if (!next[item.key] && item.candidatePolygons.length > 0) {
          next[item.key] = item.candidatePolygons[0].feltkode;
        }
      }
      return next;
    });
  }, [open, uncertainLinks]);

  if (!open) return null;

  const handleApplyRuleSelection = (item: UncertainLinkItem) => {
    if (!item.polygon) return;
    const raw = selectedRuleByItem[item.key];
    if (!raw) return;
    const sep = raw.indexOf(':');
    if (sep <= 0) return;
    const ruleGroup = raw.slice(0, sep) as RegulationRuleGroup;
    const ruleId = raw.slice(sep + 1);
    onLinkRuleToFelt({
      ruleGroup,
      ruleId,
      targetFeltkode: item.polygon.feltkode,
    });
  };

  const handleApplyPolygonSelection = (item: UncertainLinkItem) => {
    if (!item.ruleGroup || !item.ruleId) return;
    const targetFeltkode = selectedFeltByItem[item.key];
    if (!targetFeltkode) return;
    onLinkRuleToFelt({
      ruleGroup: item.ruleGroup,
      ruleId: item.ruleId,
      targetFeltkode,
      replaceFeltkode: item.orphanFeltkode,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Vel kopling mellom føresegn og arealføremål"
    >
      <div className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
              <Link2 className="h-3.5 w-3.5 text-sky-700 shrink-0" />
              <span>Avklaring av føresegn-kopling</span>
              <span aria-hidden="true">·</span>
              <span>{uncertainLinks.length} attståande</span>
            </div>
            <h2 className="mt-1 text-base font-bold text-slate-900">
              Vel kopling mellom føresegn og arealføremål
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Valde koplingar oppdaterer 3D-modellen, Plan 5.0 GML og Planbestemmelser XML med ein gong.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Lukk vindauge"
            className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
          {!bestemmelser ? (
            <div className="p-8 text-center text-sm text-slate-600">
              Det er ikkje lasta inn nokon reguleringsføresegner for denne planen enno. Last opp ein PDF med føresegner for å kople til arealføremål.
            </div>
          ) : uncertainLinks.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 p-10 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Alle koplingar er avklarte
              </h3>
              <p className="max-w-md text-xs text-slate-600">
                Alle usikre koblingar mellom arealføremål i SOSI-kartet og føresegner er løyste eller stadfesta.
              </p>
            </div>
          ) : (
            uncertainLinks.map((item) => {
              const isPolygonSide =
                item.kind === 'unlinked-polygon' || item.kind === 'broad-fallback-polygon';

              return (
                <div key={item.key} className="p-5 space-y-3">
                  {/* Metadata strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>{KIND_LABELS[item.kind]}</span>
                      </span>
                      {item.polygon && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {item.polygon.feltkode}
                          </span>
                          <span className="text-slate-500">
                            ({item.polygon.formaalKode || item.polygon.hensynsKode || item.polygon.objtype})
                          </span>
                        </>
                      )}
                      {item.ruleNummerering && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono font-semibold text-slate-900">
                            {item.ruleNummerering}
                          </span>
                        </>
                      )}
                    </div>

                    {item.polygon && (
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToFelt(item.polygon!.feltkode);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline whitespace-nowrap shrink-0"
                      >
                        <MapPin className="h-3 w-3" />
                        <span>Vis i 3D-kart</span>
                      </button>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      {item.description}
                    </p>
                  </div>

                  {item.ruleExcerpt && (
                    <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                      «{item.ruleExcerpt}
                      {item.ruleExcerpt.length >= 180 ? '…' : ''}»
                    </div>
                  )}

                  {/* Polygon -> choose Regulation */}
                  {isPolygonSide && item.polygon && (
                    <div className="space-y-2.5 pt-1">
                      {item.candidateRules.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-slate-500">
                            Foreslåtte føresegner (klikk for å kople til {item.polygon.feltkode}):
                          </div>
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {item.candidateRules.slice(0, 4).map((cand) => (
                              <button
                                key={`${cand.ruleGroup}:${cand.ruleId}`}
                                type="button"
                                onClick={() =>
                                  onLinkRuleToFelt({
                                    ruleGroup: cand.ruleGroup,
                                    ruleId: cand.ruleId,
                                    targetFeltkode: item.polygon!.feltkode,
                                  })
                                }
                                className="flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-left transition-colors hover:border-sky-500 hover:bg-sky-50"
                              >
                                <div className="flex w-full items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                                  <span className="truncate">
                                    {cand.nummerering} {cand.overskrift}
                                  </span>
                                  <span className="shrink-0 font-mono text-[10px] text-sky-800">
                                    Kople
                                  </span>
                                </div>
                                <span className="mt-0.5 text-[11px] text-slate-500">
                                  {cand.reason}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <select
                          aria-label={`Vel føresegn for ${item.polygon.feltkode}`}
                          value={selectedRuleByItem[item.key] || ''}
                          onChange={(e) =>
                            setSelectedRuleByItem((prev) => ({
                              ...prev,
                              [item.key]: e.target.value,
                            }))
                          }
                          className="min-w-[220px] flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-sky-600 focus:outline-none"
                        >
                          <option value="">Vel frå alle føresegner…</option>
                          {allRuleChoices.map((rc) => (
                            <option
                              key={`${rc.ruleGroup}:${rc.ruleId}`}
                              value={`${rc.ruleGroup}:${rc.ruleId}`}
                            >
                              {rc.nummerering} — {rc.overskrift}
                              {rc.feltkode.length > 0 ? ` (${rc.feltkode.join(', ')})` : ''}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={!selectedRuleByItem[item.key]}
                          onClick={() => handleApplyRuleSelection(item)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Kople til {item.polygon.feltkode}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onConfirmAsIs(item.key)}
                          className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                        >
                          {item.kind === 'broad-fallback-polygon'
                            ? 'Behald felleskopling'
                            : 'Utan spesifikk føresegn'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Regulation -> choose SOSI Polygon */}
                  {!isPolygonSide && item.ruleGroup && item.ruleId && (
                    <div className="space-y-2.5 pt-1">
                      {item.candidatePolygons.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-slate-500">
                            Foreslåtte arealføremål i kartet:
                          </div>
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {item.candidatePolygons.slice(0, 4).map((cand) => (
                              <button
                                key={cand.polygonId}
                                type="button"
                                onClick={() =>
                                  onLinkRuleToFelt({
                                    ruleGroup: item.ruleGroup!,
                                    ruleId: item.ruleId!,
                                    targetFeltkode: cand.feltkode,
                                    replaceFeltkode: item.orphanFeltkode,
                                  })
                                }
                                className="flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-left transition-colors hover:border-sky-500 hover:bg-sky-50"
                              >
                                <div className="flex w-full items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                                  <span className="truncate font-mono">
                                    {cand.feltkode}{' '}
                                    <span className="font-sans font-normal text-slate-700">
                                      — {cand.navn}
                                    </span>
                                  </span>
                                  <span className="shrink-0 font-mono text-[10px] text-sky-800">
                                    Kople
                                  </span>
                                </div>
                                <span className="mt-0.5 text-[11px] text-slate-500">
                                  Kode {cand.kode} · {cand.reason}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <select
                          aria-label={`Vel arealføremål for ${item.ruleNummerering}`}
                          value={selectedFeltByItem[item.key] || ''}
                          onChange={(e) =>
                            setSelectedFeltByItem((prev) => ({
                              ...prev,
                              [item.key]: e.target.value,
                            }))
                          }
                          className="min-w-[220px] flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-sky-600 focus:outline-none"
                        >
                          <option value="">Vel arealføremål frå SOSI-kartet…</option>
                          {allPolygonChoices.map((poly) => (
                            <option key={poly.id} value={poly.feltkode}>
                              {poly.feltkode} — {poly.formaalNavn || poly.hensynsNavn || poly.objtype} (
                              {poly.formaalKode || poly.hensynsKode || '—'})
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={!selectedFeltByItem[item.key]}
                          onClick={() => handleApplyPolygonSelection(item)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>
                            {item.orphanFeltkode
                              ? `Byt «${item.orphanFeltkode}» til vald flate`
                              : 'Kople til vald flate'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onConfirmAsIs(item.key)}
                          className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                        >
                          Ignorer referanse
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs">
          <span className="text-slate-600">
            Tips: Du kan òg endre feltkodar direkte under fana «Føresegner».
          </span>
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-4 py-1.5 font-semibold text-slate-800 hover:bg-slate-100"
          >
            Ferdig
          </button>
        </div>
      </div>
    </div>
  );
};
