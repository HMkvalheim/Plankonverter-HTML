import React from 'react';
import { FORMAAL_KODEVERK, HENSYN_KODEVERK } from '../lib/kodeverk';
import type { ParsedSosiPlan } from '../types/plan5';

interface KodeverkViewProps {
  plan: ParsedSosiPlan;
}

export const KodeverkView: React.FC<KodeverkViewProps> = ({ plan }) => {
  const activeFormaalCodes = new Set(
    plan.polygons.filter((p) => p.formaalKode).map((p) => p.formaalKode!)
  );
  const activeHensynCodes = new Set(
    plan.polygons.filter((p) => p.hensynsKode).map((p) => p.hensynsKode!)
  );

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-6 py-6">
      <div className="mx-auto max-w-5xl space-y-8">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            SOSI & Plan 5.0 Kodeverk (Teiknforklaring)
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Standardiserte arealformål og omsynssoner etter nasjonal produktspesifikasjon for reguleringsplanforslag 5.0.
          </p>
        </div>

        {/* Arealformål Table */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">
            Arealformål (PBL § 12-5) — Kartfargar og standardverdiar for 3D
          </h3>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Farge</th>
                  <th className="px-4 py-2.5 font-medium">SOSI-kode</th>
                  <th className="px-4 py-2.5 font-medium">Formålsnamn</th>
                  <th className="px-4 py-2.5 font-medium">Hovudformål</th>
                  <th className="px-4 py-2.5 font-medium text-right">Standard høgde</th>
                  <th className="px-4 py-2.5 font-medium text-right">Status i plan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Object.values(FORMAAL_KODEVERK).map((spec) => {
                  const inPlan = activeFormaalCodes.has(spec.kode);
                  return (
                    <tr key={spec.kode} className={inPlan ? 'bg-sky-50/40' : ''}>
                      <td className="px-4 py-2.5">
                        <span
                          className="inline-block h-4 w-6 rounded border"
                          style={{
                            backgroundColor: spec.color,
                            borderColor: spec.borderColor,
                          }}
                        />
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums font-medium text-slate-900">
                        {spec.kode}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{spec.navn}</td>
                      <td className="px-4 py-2.5 text-slate-600">{spec.hovedformaalNavn}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {spec.isBuildingZone ? `${spec.defaultHeightM.toFixed(1)} m` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-600">
                        {inPlan ? (
                          <span className="font-medium text-sky-800">I bruk</span>
                        ) : (
                          <span className="text-slate-400">Tilgjengeleg</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Hensynssoner Table */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">Omsynssoner (PBL § 12-6)</h3>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Farge</th>
                  <th className="px-4 py-2.5 font-medium">Kode</th>
                  <th className="px-4 py-2.5 font-medium">Omsynssone</th>
                  <th className="px-4 py-2.5 font-medium">Kategori</th>
                  <th className="px-4 py-2.5 font-medium text-right">Status i plan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {Object.values(HENSYN_KODEVERK).map((spec) => {
                  const inPlan = activeHensynCodes.has(spec.kode);
                  return (
                    <tr key={spec.kode} className={inPlan ? 'bg-amber-50/40' : ''}>
                      <td className="px-4 py-2.5">
                        <span
                          className="inline-block h-4 w-6 rounded border border-slate-300"
                          style={{ backgroundColor: spec.color }}
                        />
                      </td>
                      <td className="px-4 py-2.5 font-mono font-medium text-slate-900">
                        {spec.kode}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{spec.navn}</td>
                      <td className="px-4 py-2.5 text-slate-600">{spec.kategoriNavn}</td>
                      <td className="px-4 py-2.5 text-right">
                        {inPlan ? (
                          <span className="font-medium text-amber-800">I bruk</span>
                        ) : (
                          <span className="text-slate-400">Tilgjengeleg</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
