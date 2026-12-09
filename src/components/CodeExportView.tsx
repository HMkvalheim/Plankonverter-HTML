import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, Download } from 'lucide-react';
import { validatePlan5Gml } from '../lib/plan5GmlGenerator';
import { validatePlanbestemmelserXml } from '../lib/planbestemmelserXml';

interface CodeExportViewProps {
  planId: string;
  gmlString: string;
  xmlString: string;
  onDownloadGml: () => void;
  onDownloadXml: () => void;
}

export const CodeExportView: React.FC<CodeExportViewProps> = ({
  planId,
  gmlString,
  xmlString,
  onDownloadGml,
  onDownloadXml,
}) => {
  const [activeDoc, setActiveDoc] = useState<'gml' | 'xml'>('gml');
  const [copied, setCopied] = useState<boolean>(false);

  const gmlValidation = useMemo(() => validatePlan5Gml(gmlString), [gmlString]);
  const xmlValidation = useMemo(() => validatePlanbestemmelserXml(xmlString), [xmlString]);

  const activeText = activeDoc === 'gml' ? gmlString : xmlString;
  const activeValidation = activeDoc === 'gml' ? gmlValidation : xmlValidation;
  const lineCount = useMemo(() => activeText.split('\n').length, [activeText]);
  const byteSizeKb = useMemo(
    () => (new Blob([activeText]).size / 1024).toFixed(1),
    [activeText]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  return (
    <div className="flex h-full flex-col bg-slate-50">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveDoc('gml')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeDoc === 'gml'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Plankart GML 3.2.1 (Plan 5.0)
          </button>
          <button
            type="button"
            onClick={() => setActiveDoc('xml')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeDoc === 'xml'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Planbestemmelser XML (XSD 20230701)
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{copied ? 'Kopiert' : 'Kopier innhald'}</span>
          </button>
          <button
            type="button"
            onClick={onDownloadGml}
            className="flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 text-sky-700" />
            <span>Last ned .gml</span>
          </button>
          <button
            type="button"
            onClick={onDownloadXml}
            className="flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Last ned .xml</span>
          </button>
        </div>
      </div>

      {/* Validation & File Telemetry Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-2.5 text-xs">
        <div className="flex items-center gap-2.5">
          {activeValidation.valid ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              <span>Skjemavalidering godkjend</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-red-700">
              <AlertCircle className="h-4 w-4" />
              <span>{activeValidation.errors[0]}</span>
            </span>
          )}
          <span className="text-slate-300">|</span>
          <span className="text-slate-600 tabular-nums">
            {activeValidation.checkedElements} kontrollerte element
          </span>
          {activeValidation.warnings.length > 0 && (
            <>
              <span className="text-slate-300">|</span>
              <span className="text-amber-700">{activeValidation.warnings[0]}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3 font-mono tabular-nums text-slate-600">
          <span>
            {activeDoc === 'gml' ? `${planId}_plankart_50.gml` : `planbestemmelser_${planId}.xml`}
          </span>
          <span aria-hidden="true">·</span>
          <span>{lineCount} linjer</span>
          <span aria-hidden="true">·</span>
          <span>{byteSizeKb} KB</span>
        </div>
      </div>

      {/* Monospace Code Inspector */}
      <div className="flex-1 overflow-auto p-6">
        <pre className="rounded-lg border border-slate-200 bg-white p-5 font-mono text-xs leading-relaxed text-slate-800 overflow-x-auto">
          <code>{activeText}</code>
        </pre>
      </div>
    </div>
  );
};
