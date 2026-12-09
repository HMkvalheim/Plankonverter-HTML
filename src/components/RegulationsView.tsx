import React, { useMemo, useState } from 'react';
import { Link2, MapPin, Search, X } from 'lucide-react';
import {
  expandFeltkodeList,
  linkRuleToPolygonFeltkode,
  unlinkFeltkodeFromRule,
} from '../lib/mergePlanAndRegulations';
import type {
  BestemmelseTilArealformaal,
  PlanPolygon,
  RegulationRuleGroup,
  Reguleringsplanbestemmelser,
} from '../types/plan5';

interface RegulationsViewProps {
  bestemmelser: Reguleringsplanbestemmelser | null;
  planPolygons?: PlanPolygon[];
  onUpdateBestemmelser: (next: Reguleringsplanbestemmelser) => void;
  onJumpToFelt: (feltkode: string) => void;
}

export const RegulationsView: React.FC<RegulationsViewProps> = ({
  bestemmelser,
  planPolygons = [],
  onUpdateBestemmelser,
  onJumpToFelt,
}) => {
  const [search, setSearch] = useState('');
  const [pendingFeltByRule, setPendingFeltByRule] = useState<Record<string, string>>({});

  const nonBoundaryPolygons = useMemo(
    () => planPolygons.filter((p) => p.category !== 'omraade'),
    [planPolygons]
  );
  const sosiFeltSet = useMemo(
    () => new Set(nonBoundaryPolygons.map((p) => p.feltkode.trim().toLowerCase().replace(/\s+/g, ''))),
    [nonBoundaryPolygons]
  );

  if (!bestemmelser) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div className="max-w-md space-y-2">
          <h3 className="text-base font-semibold text-slate-900">Ingen føresegner lasta inn enno</h3>
          <p className="text-sm text-slate-600">
            Last opp ei PDF-fil med reguleringsføresegner for å generere Planbestemmelser 5.0 XML og kople reglar til 3D-plankartet.
          </p>
        </div>
      </div>
    );
  }

  const updateFormaalMetric = (
    idx: number,
    patch: Partial<
      Pick<
        BestemmelseTilArealformaal,
        'maxHoydeMeter' | 'maxKoteMeter' | 'utnyttingBYA' | 'maxEtasjer' | 'takform'
      >
    >
  ) => {
    const nextFormaal = bestemmelser.formaalsbestemmelse.map((item, i) =>
      i === idx ? { ...item, ...patch } : item
    );
    onUpdateBestemmelser({
      ...bestemmelser,
      formaalsbestemmelse: nextFormaal,
    });
  };

  const q = search.trim().toLowerCase();
  const matchesQuery = (text: string, felts: string[] = []) => {
    if (!q) return true;
    return (
      text.toLowerCase().includes(q) ||
      felts.some((f) => f.toLowerCase().includes(q))
    );
  };

  const renderFeltkodeEditor = (
    ruleGroup: RegulationRuleGroup,
    ruleId: string,
    feltkodeList: string[],
    tone: 'sky' | 'amber' = 'sky'
  ) => {
    const expanded = expandFeltkodeList(feltkodeList);
    const ruleKey = `${ruleGroup}:${ruleId}`;
    const selectedTarget = pendingFeltByRule[ruleKey] || '';

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {expanded.map((fk) => {
          const norm = fk.trim().toLowerCase().replace(/\s+/g, '');
          const existsInSosi = sosiFeltSet.size === 0 || sosiFeltSet.has(norm);
          const chipStyle = !existsInSosi
            ? 'border-red-300 bg-red-50 text-red-900'
            : tone === 'amber'
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-slate-200 bg-slate-50 text-sky-800';

          return (
            <span
              key={fk}
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-xs font-medium ${chipStyle}`}
              title={
                existsInSosi
                  ? `Hopp til ${fk} i 3D-kart`
                  : `Feltkode «${fk}» finst ikkje i SOSI-kartet`
              }
            >
              <button
                type="button"
                onClick={() => onJumpToFelt(fk)}
                className="inline-flex items-center gap-1 hover:underline"
              >
                <MapPin className="h-3 w-3" />
                <span>{fk}</span>
                {!existsInSosi && <span className="text-[10px]">(?)</span>}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateBestemmelser(
                    unlinkFeltkodeFromRule(bestemmelser, {
                      ruleGroup,
                      ruleId,
                      feltkodeToRemove: fk,
                    })
                  )
                }
                aria-label={`Fjern feltkode ${fk}`}
                className="rounded p-0.5 opacity-65 hover:bg-black/10 hover:opacity-100"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          );
        })}

        {nonBoundaryPolygons.length > 0 && (
          <div className="inline-flex items-center gap-1">
            <select
              aria-label="Kople nytt felt til føresegn"
              value={selectedTarget}
              onChange={(e) =>
                setPendingFeltByRule((prev) => ({
                  ...prev,
                  [ruleKey]: e.target.value,
                }))
              }
              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700 focus:border-sky-600 focus:outline-none"
            >
              <option value="">+ Kople felt…</option>
              {nonBoundaryPolygons.map((poly) => (
                <option key={poly.id} value={poly.feltkode}>
                  {poly.feltkode} ({poly.formaalNavn || poly.hensynsNavn || poly.objtype})
                </option>
              ))}
            </select>
            {selectedTarget && (
              <button
                type="button"
                onClick={() => {
                  onUpdateBestemmelser(
                    linkRuleToPolygonFeltkode(bestemmelser, {
                      ruleGroup,
                      ruleId,
                      targetFeltkode: selectedTarget,
                    })
                  );
                  setPendingFeltByRule((prev) => ({ ...prev, [ruleKey]: '' }));
                }}
                className="inline-flex items-center gap-1 rounded bg-sky-700 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-sky-800"
              >
                <Link2 className="h-2.5 w-2.5" />
                <span>Kople</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header Metadata */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono">{bestemmelser.nasjonalArealplanId.planid}</span>
              <span aria-hidden="true">·</span>
              <span>{bestemmelser.plantype.beskrivelse || 'Detaljregulering'}</span>
              <span aria-hidden="true">·</span>
              <span>{bestemmelser.lovreferanse.beskrivelse || 'PBL 2008'}</span>
            </div>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">{bestemmelser.plannavn}</h2>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Søk i paragrafar eller feltkode..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
            />
          </div>
        </div>

        {/* § 1 Planens hensikt */}
        {bestemmelser.planhensikt &&
          matchesQuery(
            `${bestemmelser.planhensikt.nummerering} ${bestemmelser.planhensikt.overskrift || ''} ${bestemmelser.planhensikt.tekst.tekstInnhold}`
          ) && (
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-base font-semibold text-slate-900">
                  {bestemmelser.planhensikt.nummerering} {bestemmelser.planhensikt.overskrift}
                </h3>
                <span className="text-xs text-slate-500">PlanensHensikt</span>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-700">
                {bestemmelser.planhensikt.tekst.tekstInnhold}
              </p>
            </section>
          )}

        {/* Fellesbestemmelser */}
        {bestemmelser.fellesbestemmelse.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-800">Fellesføresegner</h3>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {bestemmelser.fellesbestemmelse
                .filter((f) =>
                  matchesQuery(`${f.nummerering} ${f.overskrift || ''} ${f.tekst.tekstInnhold}`)
                )
                .map((f) => (
                  <div key={f.identifikasjon.lokalId} className="p-5">
                    <div className="flex items-baseline justify-between gap-4">
                      <h4 className="text-sm font-semibold text-slate-900">
                        {f.nummerering} {f.overskrift}
                      </h4>
                      <span className="text-xs text-slate-500">Fellesbestemmelse</span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-700">
                      {f.tekst.tekstInnhold}
                    </p>
                  </div>
                ))}
            </div>
          </section>
        )}

        {/* Formålsbestemmelser with live 3D parameter tuning */}
        {bestemmelser.formaalsbestemmelse.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">
                Føresegner til arealformål (PBL § 12-5)
              </h3>
              <span className="text-xs text-slate-500">
                Endringar oppdaterer 3D-modell og Plan 5.0 GML/XML direkte
              </span>
            </div>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {bestemmelser.formaalsbestemmelse.map((fb, idx) => {
                if (
                  !matchesQuery(
                    `${fb.nummerering} ${fb.overskrift || ''} ${fb.tekst.tekstInnhold}`,
                    fb.feltkode
                  )
                ) {
                  return null;
                }
                return (
                  <div key={fb.identifikasjon.lokalId} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h4 className="text-sm font-semibold text-slate-900">
                        {fb.nummerering} {fb.overskrift}
                      </h4>
                      {renderFeltkodeEditor(
                        'formaal',
                        fb.identifikasjon.lokalId,
                        fb.feltkode,
                        'sky'
                      )}
                    </div>

                    <p className="text-sm leading-relaxed text-slate-700">
                      {fb.tekst.tekstInnhold}
                    </p>

                    {fb.gjelderHovedformaal?.kode === '1' && !fb.fellesForHovedformaal && (
                      <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-4">
                        <label className="block text-xs text-slate-600">
                          Maks byggehøgde (m)
                          <input
                            type="number"
                            step="0.5"
                            min={3}
                            max={60}
                            value={fb.maxHoydeMeter ?? ''}
                            onChange={(e) =>
                              updateFormaalMetric(idx, {
                                maxHoydeMeter: e.target.value ? Number(e.target.value) : undefined,
                              })
                            }
                            className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
                          />
                        </label>
                        <label className="block text-xs text-slate-600">
                          Makskote NN2000 (m)
                          <input
                            type="number"
                            step="0.5"
                            min={-10}
                            max={1500}
                            value={fb.maxKoteMeter ?? ''}
                            onChange={(e) =>
                              updateFormaalMetric(idx, {
                                maxKoteMeter: e.target.value ? Number(e.target.value) : undefined,
                              })
                            }
                            className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
                          />
                        </label>
                        <label className="block text-xs text-slate-600">
                          Utnytting (%-BYA)
                          <input
                            type="number"
                            step="1"
                            min={5}
                            max={100}
                            value={fb.utnyttingBYA ?? ''}
                            onChange={(e) =>
                              updateFormaalMetric(idx, {
                                utnyttingBYA: e.target.value ? Number(e.target.value) : undefined,
                              })
                            }
                            className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
                          />
                        </label>
                        <label className="block text-xs text-slate-600">
                          Etasjar
                          <input
                            type="number"
                            step="1"
                            min={1}
                            max={16}
                            value={fb.maxEtasjer ?? ''}
                            onChange={(e) =>
                              updateFormaalMetric(idx, {
                                maxEtasjer: e.target.value ? Number(e.target.value) : undefined,
                              })
                            }
                            className="mt-1 w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Områdebestemmelser (§ 4 / PBL § 12-7) */}
        {bestemmelser.omraadebestemmelse.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-800">
              Områdeføresegner / føresegnområde (PBL § 12-7)
            </h3>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {bestemmelser.omraadebestemmelse
                .filter((ob) =>
                  matchesQuery(
                    `${ob.nummerering} ${ob.overskrift || ''} ${ob.tekst.tekstInnhold}`,
                    ob.feltkode
                  )
                )
                .map((ob) => (
                  <div key={ob.identifikasjon.lokalId} className="p-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h4 className="text-sm font-semibold text-slate-900">
                        {ob.nummerering} {ob.overskrift}
                      </h4>
                      {renderFeltkodeEditor(
                        'omraade',
                        ob.identifikasjon.lokalId,
                        ob.feltkode,
                        'sky'
                      )}
                    </div>
                    <p className="text-sm leading-relaxed text-slate-700">
                      {ob.tekst.tekstInnhold}
                    </p>
                  </div>
                ))}
            </div>
          </section>
        )}

        {/* Hensynssoner */}
        {bestemmelser.hensynsbestemmelse.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-800">
              Føresegner til omsynssoner (PBL § 12-6)
            </h3>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {bestemmelser.hensynsbestemmelse
                .filter((hb) =>
                  matchesQuery(
                    `${hb.nummerering} ${hb.overskrift || ''} ${hb.tekst.tekstInnhold}`,
                    hb.feltkode
                  )
                )
                .map((hb) => (
                  <div key={hb.identifikasjon.lokalId} className="p-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h4 className="text-sm font-semibold text-slate-900">
                        {hb.nummerering} {hb.overskrift}
                      </h4>
                      {renderFeltkodeEditor(
                        'hensyn',
                        hb.identifikasjon.lokalId,
                        hb.feltkode,
                        'amber'
                      )}
                    </div>
                    <p className="text-sm leading-relaxed text-slate-700">
                      {hb.tekst.tekstInnhold}
                    </p>
                  </div>
                ))}
            </div>
          </section>
        )}

        {/* Rekkefølgebestemmelser */}
        {bestemmelser.rekkefoelgebestemmelse.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-800">Rekkefølgjekrav</h3>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {bestemmelser.rekkefoelgebestemmelse
                .filter((rb) =>
                  matchesQuery(
                    `${rb.nummerering} ${rb.overskrift || ''} ${rb.tekst.tekstInnhold}`,
                    rb.feltkode
                  )
                )
                .map((rb) => (
                  <div key={rb.identifikasjon.lokalId} className="p-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h4 className="text-sm font-semibold text-slate-900">
                        {rb.nummerering} {rb.overskrift}
                      </h4>
                      <span className="text-xs text-slate-500">
                        {rb.rekkefoelgeangivelse.beskrivelse || rb.rekkefoelgeangivelse.kode}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-700">
                      {rb.tekst.tekstInnhold}
                    </p>
                  </div>
                ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
