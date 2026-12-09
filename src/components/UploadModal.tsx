import React, { useState } from 'react';
import { FileCode2, FileText, Loader2, Mountain, Upload, X } from 'lucide-react';
import { decodeSosiBuffer, mergeContourSosi, parseSosiFile } from '../lib/sosiParser';
import type { ParsedSosiPlan, Reguleringsplanbestemmelser } from '../types/plan5';

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  currentPlan: ParsedSosiPlan;
  onApplyConversion: (
    nextPlan: ParsedSosiPlan | null,
    nextBestemmelser: Reguleringsplanbestemmelser | null,
    rawSosiText?: string
  ) => void;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export const UploadModal: React.FC<UploadModalProps> = ({
  open,
  onClose,
  currentPlan,
  onApplyConversion,
}) => {
  const [sosiFile, setSosiFile] = useState<File | null>(null);
  const [contourSosiFile, setContourSosiFile] = useState<File | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [rawRegText, setRawRegText] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');

  const [parsedSosiReady, setParsedSosiReady] = useState<ParsedSosiPlan | null>(null);

  if (!open) return null;

  const formatError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    if (/503|UNAVAILABLE|high demand/i.test(raw)) {
      return 'AI-tenesta har mellombels svært høg pågang (503). Prøv igjen om eit augeblink, eller last inn SOSI-fila først.';
    }
    return raw;
  };

  const handleConvert = async () => {
    if (!sosiFile && !contourSosiFile && !pdfFile && !rawRegText.trim()) {
      setErrorMessage('Vel minst ei SOSI-fil (.sos), høgdekoter (.sos) eller føresegner i PDF.');
      return;
    }

    setErrorMessage('');
    setIsProcessing(true);

    let parsedPlan: ParsedSosiPlan | null = parsedSosiReady;
    let rawSosi: string | undefined;

    try {
      if (sosiFile) {
        setStatusMessage('Les og tolkar SOSI-geometri og topologi...');
        const buf = await sosiFile.arrayBuffer();
        rawSosi = decodeSosiBuffer(buf);
        parsedPlan = parseSosiFile(rawSosi, sosiFile.name.replace(/\.sos$/i, ''));
      }

      if (contourSosiFile) {
        setStatusMessage('Les høgdekoter og byggjer 3D-terreng...');
        const cBuf = await contourSosiFile.arrayBuffer();
        const rawContourSosi = decodeSosiBuffer(cBuf);
        parsedPlan = mergeContourSosi(parsedPlan || currentPlan, rawContourSosi);
      }

      if (parsedPlan) {
        setParsedSosiReady(parsedPlan);
      }

      const activePlanForContext = parsedPlan || currentPlan;
      let nextBestemmelser: Reguleringsplanbestemmelser | null = null;

      if (pdfFile || rawRegText.trim()) {
        setStatusMessage('Konverterer føresegner til Planbestemmelser 5.0 XML...');
        let pdfBase64: string | undefined;
        if (pdfFile) {
          const pdfBuf = await pdfFile.arrayBuffer();
          pdfBase64 = arrayBufferToBase64(pdfBuf);
        }

        const resp = await fetch('/api/parse-regulations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pdfBase64,
            rawText: rawRegText.trim() || undefined,
            filename: pdfFile?.name || 'foeresegner.txt',
            planContext: {
              plannavn: activePlanForContext.header.plannavn,
              planid: activePlanForContext.header.planid,
              kommunenummer: activePlanForContext.header.kommunenummer,
              feltkoder: activePlanForContext.stats.uniqueFeltkoder,
            },
          }),
        });

        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          throw new Error(
            (typeof data?.error === 'string' ? data.error : data?.error?.message) ||
              'Feil ved tolking av føresegner.'
          );
        }
        nextBestemmelser = data.bestemmelser as Reguleringsplanbestemmelser;
      }

      onApplyConversion(parsedPlan, nextBestemmelser, rawSosi);
      setSosiFile(null);
      setContourSosiFile(null);
      setPdfFile(null);
      setRawRegText('');
      setParsedSosiReady(null);
      setStatusMessage('');
      onClose();
    } catch (err: unknown) {
      setErrorMessage(formatError(err));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUseSosiOnly = () => {
    if (!parsedSosiReady) return;
    onApplyConversion(parsedSosiReady, null);
    setSosiFile(null);
    setContourSosiFile(null);
    setPdfFile(null);
    setRawRegText('');
    setParsedSosiReady(null);
    setErrorMessage('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Importer SOSI, høgdekoter og føresegner
            </h2>
            <p className="text-xs text-slate-500">
              Konverterer plandata til Plan 5.0 GML 3.2.1 og Planbestemmelser XML
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Lukk"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {/* SOSI File Input */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-800">
              1. Plankart i SOSI-format (.sos)
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 transition-colors hover:border-sky-500 hover:bg-sky-50/40">
              <div className="flex items-center gap-3 min-w-0">
                <FileCode2 className="h-5 w-5 shrink-0 text-sky-700" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-800">
                    {sosiFile ? sosiFile.name : 'Vel .sos-fil frå datamaskina'}
                  </div>
                  <div className="text-xs text-slate-500">
                    Støttar SOSI 4.0 / 4.5 / 5.0 (inkl. innebygde høgdekoter)
                  </div>
                </div>
              </div>
              <span className="ml-3 shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">
                Bla gjennom
              </span>
              <input
                type="file"
                accept=".sos,.txt"
                className="hidden"
                onChange={(e) => setSosiFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          {/* Optional Separate Contour SOSI Input */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-800">
              2. Høgdekoter / FKB terrengdata (.sos, valfritt)
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 transition-colors hover:border-sky-500 hover:bg-sky-50/40">
              <div className="flex items-center gap-3 min-w-0">
                <Mountain className="h-5 w-5 shrink-0 text-emerald-700" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-800">
                    {contourSosiFile
                      ? contourSosiFile.name
                      : 'Vel separat FKB-høgdekurve (.sos) dersom ikkje i plankartet'}
                  </div>
                  <div className="text-xs text-slate-500">
                    Les Høydekurve, NØH og Terrengpunkt for 3D-terrengmodell under plankartet
                  </div>
                </div>
              </div>
              <span className="ml-3 shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">
                Bla gjennom
              </span>
              <input
                type="file"
                accept=".sos,.txt"
                className="hidden"
                onChange={(e) => setContourSosiFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          {/* PDF Regulations Input */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-800">
              3. Tilhøyrande føresegner i PDF (.pdf)
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 transition-colors hover:border-sky-500 hover:bg-sky-50/40">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="h-5 w-5 shrink-0 text-amber-700" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-800">
                    {pdfFile ? pdfFile.name : 'Vel PDF med reguleringsføresegner'}
                  </div>
                  <div className="text-xs text-slate-500">
                    Ekstraherer §-struktur, byggehøgder og %-BYA for reelle moglegheitsrom
                  </div>
                </div>
              </div>
              <span className="ml-3 shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">
                Bla gjennom
              </span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          {/* Optional Paste Raw Text */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600">
              Eller lim inn tekst frå føresegner (valfritt dersom du ikkje har PDF-fil)
            </label>
            <textarea
              rows={2}
              value={rawRegText}
              onChange={(e) => setRawRegText(e.target.value)}
              placeholder="Lim inn § 1 Føremål, § 3 Bebyggelse og anlegg (t.d. B/K1 maks høgd 16 m, BYA 60%)..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
            />
          </div>

          {errorMessage && (
            <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <p>{errorMessage}</p>
              {parsedSosiReady && (
                <button
                  type="button"
                  onClick={handleUseSosiOnly}
                  className="font-semibold text-sky-800 underline hover:text-sky-900"
                >
                  Last inn SOSI-plankartet utan PDF no (du kan leggje til PDF seinare)
                </button>
              )}
            </div>
          )}

          {isProcessing && statusMessage && (
            <div className="flex items-center gap-2.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-medium text-sky-900">
              <Loader2 className="h-4 w-4 animate-spin text-sky-700 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Avbryt
          </button>
          <button
            type="button"
            onClick={handleConvert}
            disabled={isProcessing}
            className="flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-60"
          >
            {isProcessing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>Konverter til Plan 5.0</span>
          </button>
        </div>
      </div>
    </div>
  );
};

