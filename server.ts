import express from 'express';
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import {
  detectTerrainTooling,
  fetchWcsCapabilities,
  prepareKartverketTerrain,
  resolveSafeTerrainTilePath,
} from './server/terrainService.ts';
import {
  fetchBasemapImageBuffer,
  fetchOsmBuildings,
  type BasemapLayerId,
} from './server/osmAndBasemapService.ts';
import {
  expandFeltkodeList,
  extractHeightAndByaFromText,
} from './src/lib/mergePlanAndRegulations.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY manglar i miljøvariablane.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const REG_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    plannavn: { type: Type.STRING, description: 'Fullt namn på reguleringsplanen.' },
    planid: { type: Type.STRING, description: 'Nasjonal eller kommunal plan-ID.' },
    kommunenummer: { type: Type.STRING, description: '4-sifra kommunenummer, t.d. 1520.' },
    kommunenavn: { type: Type.STRING, description: 'Namn på kommunen, t.d. Ørsta kommune.' },
    plantypeKode: { type: Type.STRING, description: '34 for Detaljregulering, 35 for Områderegulering.' },
    plantypeBeskrivelse: { type: Type.STRING, description: 'Detaljregulering eller Områderegulering.' },
    lovreferanseKode: { type: Type.STRING, description: '6 for Plan- og bygningsloven 2008.' },
    planhensikt: {
      type: Type.OBJECT,
      properties: {
        nummerering: { type: Type.STRING },
        overskrift: { type: Type.STRING },
        tekst: { type: Type.STRING },
      },
      required: ['nummerering', 'overskrift', 'tekst'],
    },
    fellesbestemmelser: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          nummerering: { type: Type.STRING },
          overskrift: { type: Type.STRING },
          tekst: { type: Type.STRING },
        },
        required: ['nummerering', 'overskrift', 'tekst'],
      },
    },
    formaalsbestemmelser: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          nummerering: { type: Type.STRING },
          overskrift: { type: Type.STRING },
          tekst: { type: Type.STRING },
          hovedformaalKode: { type: Type.STRING, description: '1-6 etter PBL § 12-5.' },
          hovedformaalBeskrivelse: { type: Type.STRING },
          fellesForHovedformaal: { type: Type.BOOLEAN },
          feltkode: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Nøyaktige feltkodar frå føresegnene/SOSI, t.d. B/K1, BFS1, o_KV1.',
          },
          maxHoydeMeter: {
            type: Type.NUMBER,
            description: 'Maksimal relativ møne-/byggehøgde i meter over terreng dersom oppgjeve i paragrafen.',
          },
          maxKoteMeter: {
            type: Type.NUMBER,
            description: 'Maksimal absolutt kotehøgde (t.d. kote +18.5 eller c+24.0 i NN2000) dersom oppgjeve.',
          },
          gesimsHoydeMeter: {
            type: Type.NUMBER,
            description: 'Maksimal gesimshøgde i meter dersom oppgjeve.',
          },
          maxEtasjer: {
            type: Type.NUMBER,
            description: 'Maksimalt tal på etasjar dersom oppgjeve.',
          },
          utnyttingBYA: {
            type: Type.NUMBER,
            description: 'Maksimal %-BYA utnyttingsgrad (0-100) dersom oppgjeve.',
          },
        },
        required: ['nummerering', 'overskrift', 'tekst', 'feltkode'],
      },
    },
    hensynsbestemmelser: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          nummerering: { type: Type.STRING },
          overskrift: { type: Type.STRING },
          tekst: { type: Type.STRING },
          hensynskategoriKode: { type: Type.STRING, description: '1-9 etter PBL § 12-6.' },
          hensynskategoriBeskrivelse: { type: Type.STRING },
          feltkode: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['nummerering', 'overskrift', 'tekst', 'feltkode'],
      },
    },
    rekkefoelgebestemmelser: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          nummerering: { type: Type.STRING },
          overskrift: { type: Type.STRING },
          tekst: { type: Type.STRING },
          rekkefoelgeKode: {
            type: Type.STRING,
            description: 'foerIgangsetting, foerBrukstillatelse, eller foerRammetillatelse.',
          },
          rekkefoelgeBeskrivelse: { type: Type.STRING },
          feltkode: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['nummerering', 'overskrift', 'tekst', 'rekkefoelgeKode', 'feltkode'],
      },
    },
    omraadebestemmelser: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          nummerering: { type: Type.STRING },
          overskrift: { type: Type.STRING },
          tekst: { type: Type.STRING },
          feltkode: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Områdekode som #1, #2, #3, #4 (RpBestemmelseOmråde).',
          },
          maxHoydeMeter: { type: Type.NUMBER },
          maxKoteMeter: { type: Type.NUMBER },
          utnyttingBYA: { type: Type.NUMBER },
        },
        required: ['nummerering', 'overskrift', 'tekst', 'feltkode'],
      },
    },
  },
  required: ['plannavn', 'planhensikt', 'fellesbestemmelser', 'formaalsbestemmelser'],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '30mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/terrain/status', async (_req, res) => {
    try {
      const [tooling, capabilities] = await Promise.all([
        detectTerrainTooling(),
        fetchWcsCapabilities().catch((err: unknown) => ({
          error: err instanceof Error ? err.message : String(err),
        })),
      ]);
      res.json({
        tooling,
        capabilities: 'error' in capabilities ? null : capabilities,
        capabilitiesError: 'error' in capabilities ? capabilities.error : null,
      });
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Feil ved statussjekk for terrengteneste.',
      });
    }
  });

  app.post('/api/terrain/prepare', async (req, res) => {
    try {
      const body = req.body as {
        planId?: string;
        coverageId?: string;
        bbox25832?: { minE?: number; minN?: number; maxE?: number; maxN?: number };
        bufferMeters?: number;
        sourceEpsg?: string;
      };

      if (
        !body.bbox25832 ||
        ![
          body.bbox25832.minE,
          body.bbox25832.minN,
          body.bbox25832.maxE,
          body.bbox25832.maxN,
        ].every((v) => typeof v === 'number' && Number.isFinite(v))
      ) {
        return res.status(400).json({
          error: 'Manglar gyldig BBOX (EPSG:25832) for å hente terreng frå Kartverket WCS.',
        });
      }

      const result = await prepareKartverketTerrain({
        planId: String(body.planId || 'plan').slice(0, 64),
        coverageId: typeof body.coverageId === 'string' ? body.coverageId : undefined,
        bbox25832: {
          minE: Number(body.bbox25832.minE),
          minN: Number(body.bbox25832.minN),
          maxE: Number(body.bbox25832.maxE),
          maxN: Number(body.bbox25832.maxN),
        },
        bufferMeters:
          typeof body.bufferMeters === 'number' && Number.isFinite(body.bufferMeters)
            ? Math.max(0, Math.min(2000, body.bufferMeters))
            : 150,
        sourceEpsg: String(body.sourceEpsg || 'EPSG:25832').slice(0, 32),
      });

      res.json(result);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Feil ved førebuing av Kartverket DTM.',
      });
    }
  });

  app.get('/api/terrain/tiles/:cacheKey/*', (req, res) => {
    const cacheKey = req.params.cacheKey;
    const relPath = (req.params as Record<string, string>)[0] || '';
    const resolved = resolveSafeTerrainTilePath(cacheKey, relPath);
    if (!resolved) {
      return res.status(404).json({
        error: 'Terrengflisa finst ikkje. Generering krev GDAL og cesium-terrain-builder (ctb-tile).',
      });
    }
    res.setHeader('Content-Type', resolved.contentType);
    if (resolved.isGzipped) {
      res.setHeader('Content-Encoding', 'gzip');
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    fs.createReadStream(resolved.filePath).pipe(res);
  });

  app.post('/api/osm/buildings', async (req, res) => {
    try {
      const body = req.body as {
        bboxWgs84?: {
          minLon?: number;
          minLat?: number;
          maxLon?: number;
          maxLat?: number;
        };
      };
      if (
        !body?.bboxWgs84 ||
        ![
          body.bboxWgs84.minLon,
          body.bboxWgs84.minLat,
          body.bboxWgs84.maxLon,
          body.bboxWgs84.maxLat,
        ].every((v) => typeof v === 'number' && Number.isFinite(v))
      ) {
        return res.status(400).json({
          error: 'Manglar gyldig WGS84 BBOX for å hente eksisterande bygg frå OpenStreetMap.',
        });
      }

      const data = await fetchOsmBuildings({
        minLon: Number(body.bboxWgs84.minLon),
        minLat: Number(body.bboxWgs84.minLat),
        maxLon: Number(body.bboxWgs84.maxLon),
        maxLat: Number(body.bboxWgs84.maxLat),
      });
      res.json(data);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Klarte ikkje hente bygg frå OpenStreetMap.',
      });
    }
  });

  app.get('/api/basemap/image', async (req, res) => {
    try {
      const layerRaw = String(req.query.layer || '');
      const srsRaw = String(req.query.srs || '25832');
      const minX = Number(req.query.minX);
      const minY = Number(req.query.minY);
      const maxX = Number(req.query.maxX);
      const maxY = Number(req.query.maxY);
      const size = req.query.size ? Number(req.query.size) : 1280;

      if (layerRaw !== 'ortofoto' && layerRaw !== 'topograatone' && layerRaw !== 'topo') {
        return res.status(400).json({ error: 'Ugyldig bakgrunnskart-lag.' });
      }
      if (srsRaw !== '25832' && srsRaw !== '3857') {
        return res.status(400).json({ error: 'Ugyldig koordinatsystem for bakgrunnskart.' });
      }
      if (![minX, minY, maxX, maxY].every(Number.isFinite)) {
        return res.status(400).json({ error: 'Manglar gyldige BBOX-koordinatar.' });
      }

      const result = await fetchBasemapImageBuffer({
        layer: layerRaw as BasemapLayerId,
        srs: srsRaw,
        minX,
        minY,
        maxX,
        maxY,
        size: Number.isFinite(size) ? size : 1280,
      });

      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(result.buffer);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Klarte ikkje laste bakgrunnskart.',
      });
    }
  });

  app.post('/api/parse-regulations', async (req, res) => {
    try {
      const { pdfBase64, rawText, filename, planContext } = req.body as {
        pdfBase64?: string;
        rawText?: string;
        filename?: string;
        planContext?: {
          plannavn?: string;
          planid?: string;
          kommunenummer?: string;
          feltkoder?: string[];
        };
      };

      if (!pdfBase64 && !rawText) {
        return res.status(400).json({
          error: 'Send inn ei PDF-fil (base64) eller råtekst av føresegnene.',
        });
      }

      const ai = getGeminiClient();

      const feltListText =
        planContext?.feltkoder && planContext.feltkoder.length > 0
          ? `Tilgjengelege feltkodar frå SOSI-plankartet som føresegnene bør koplast til der det passar: ${planContext.feltkoder.join(', ')}.`
          : '';

      const systemInstruction = `Du er ein norsk arealplanleggar og GIS-ekspert på SOSI Plan 5.0 og Planbestemmelser XSD (20230701).
Analyser vedlagde reguleringsføresegner nøye og strukturer alle paragrafar nøyaktig etter Planbestemmelser 5.0-modellen.
Reglar:
1. Hald fram all juridisk tekst presist (behald norsk målform frå dokumentet, t.d. nynorsk/bokmål).
2. Klassifiser kvar føresegn i rett gruppe: planhensikt (§ 1), fellesbestemmelser, formaalsbestemmelser (PBL § 12-5), hensynsbestemmelser (PBL § 12-6), omraadebestemmelser (PBL § 12-7, inkludert #1, #2, #3 osb.) eller rekkefoelgebestemmelser.
3. Trekk ut eksakte tal for maxHoydeMeter (relativ møne-/byggehøgde i meter), maxKoteMeter (absolutt kotehøgde NN2000, t.d. kote +18,5 eller c+24,0), gesimsHoydeMeter, maxEtasjer og utnyttingBYA (%-BYA) for kvart feltkode frå både tekst, tabellar og fellesreglar.
4. Utvid alltid områdeuttrykk som «KBA1–KBA3», «o_T1-o_T3» eller «#1-#4» til individuelle feltkodar i feltkode-lista, og bruk kjende feltkodar frå SOSI-fila der namna samsvarar.`;

      const contextPrompt = `Dokumentnamn: ${filename || 'foeresegner.pdf'}
Plankontekst frå SOSI: Plannavn="${planContext?.plannavn || ''}", PlanID="${planContext?.planid || ''}", Kommune="${planContext?.kommunenummer || ''}".
${feltListText}
Ekstraher heile føresegnstrukturen som gyldig JSON.`;

      const parts: Array<
        { inlineData: { mimeType: string; data: string } } | { text: string }
      > = [];

      if (pdfBase64) {
        parts.push({
          inlineData: {
            mimeType: 'application/pdf',
            data: pdfBase64,
          },
        });
      }
      if (rawText) {
        parts.push({ text: `FØRESEGNER TEKST:\n${rawText}` });
      }
      parts.push({ text: contextPrompt });

      const isTransientError = (err: unknown): boolean => {
        const msg = err instanceof Error ? err.message : JSON.stringify(err);
        return /503|UNAVAILABLE|high demand|overloaded|429|RESOURCE_EXHAUSTED|ECONNRESET|ETIMEDOUT/i.test(
          msg
        );
      };

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

      const modelCandidates: Array<{ model: string; useLowThinking: boolean; attempts: number }> = [
        { model: 'gemini-4-hydrogen', useLowThinking: true, attempts: 2 },
        { model: 'gemini-3.1-flash-lite', useLowThinking: false, attempts: 2 },
      ];

      let responseText: string | undefined;
      let lastError: unknown;

      outer: for (const candidate of modelCandidates) {
        for (let attempt = 1; attempt <= candidate.attempts; attempt++) {
          try {
            const response = await ai.models.generateContent({
              model: candidate.model,
              contents: { parts },
              config: {
                systemInstruction,
                responseMimeType: 'application/json',
                responseSchema: REG_SCHEMA,
                ...(candidate.useLowThinking
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
              },
            });
            responseText = response.text;
            break outer;
          } catch (err: unknown) {
            lastError = err;
            if (!isTransientError(err)) {
              throw err;
            }
            const delayMs = 600 * attempt + Math.floor(Math.random() * 250);
            await sleep(delayMs);
          }
        }
      }

      if (responseText === undefined) {
        throw lastError || new Error('Tenesta er mellombels utilgjengeleg (503).');
      }

      const jsonText = responseText.trim() || '{}';
      const parsed = JSON.parse(jsonText);

      const nowIso = new Date().toISOString();
      const planId = parsed.planid || planContext?.planid || 'PLAN-2025-01';
      const kommKode = parsed.kommunenummer || planContext?.kommunenummer || '1520';
      const navnerom = `https://data.geonorge.no/kommune/${kommKode}/planbestemmelser`;

      let sortIdx = 1;
      const bestemmelser = {
        identifikasjon: {
          lokalId: `pb_${planId}`,
          navnerom,
          versjonId: '5.0',
        },
        oppdateringsdato: nowIso,
        nasjonalArealplanId: {
          kommunenummer: {
            kode: kommKode,
            beskrivelse: parsed.kommunenavn || 'Kommune',
          },
          landkode: 'NO' as const,
          planid: planId,
        },
        plantype: {
          kode: parsed.plantypeKode || '34',
          beskrivelse: parsed.plantypeBeskrivelse || 'Detaljregulering',
        },
        plannavn: parsed.plannavn || planContext?.plannavn || 'Reguleringsplan',
        lovreferanse: {
          kode: parsed.lovreferanseKode || '6',
          beskrivelse: 'Plan- og bygningsloven 2008',
        },
        versjonsdato: nowIso.slice(0, 10),
        versjonsnummer: '1.0',
        juridiskDokument: filename
          ? [
              {
                identifikasjon: { lokalId: `dok_${planId}_1`, navnerom },
                oppdateringsdato: nowIso,
                tittel: `Reguleringsføresegner — ${parsed.plannavn || planId}`,
                dokumentreferanse: filename,
                dokumentetsDato: nowIso.slice(0, 10),
              },
            ]
          : [],
        kravOmDetaljregulering: [],
        planhensikt: parsed.planhensikt
          ? {
              identifikasjon: { lokalId: `hensikt_${planId}`, navnerom },
              oppdateringsdato: nowIso,
              nummerering: parsed.planhensikt.nummerering || '§ 1',
              overskrift: parsed.planhensikt.overskrift || 'Føremålet med planen',
              tekst: {
                tekstInnhold: parsed.planhensikt.tekst || '',
                tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
              },
              sorteringsrekkefoelge: sortIdx++,
            }
          : undefined,
        fellesbestemmelse: (parsed.fellesbestemmelser || []).map((f: Record<string, string>, idx: number) => ({
          identifikasjon: { lokalId: `felles_${planId}_${idx + 1}`, navnerom },
          oppdateringsdato: nowIso,
          nummerering: f.nummerering || `§ 2.${idx + 1}`,
          overskrift: f.overskrift || 'Fellesføresegn',
          tekst: {
            tekstInnhold: f.tekst || '',
            tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
          },
          sorteringsrekkefoelge: sortIdx++,
        })),
        formaalsbestemmelse: (parsed.formaalsbestemmelser || []).map(
          (fb: Record<string, unknown>, idx: number) => {
            const tekstStr = String(fb.tekst || '');
            const extracted = extractHeightAndByaFromText(tekstStr);
            const rawFelt = Array.isArray(fb.feltkode) ? fb.feltkode.map(String) : [];
            return {
              identifikasjon: { lokalId: `formaal_${planId}_${idx + 1}`, navnerom },
              oppdateringsdato: nowIso,
              nummerering: String(fb.nummerering || `§ 3.${idx + 1}`),
              overskrift: String(fb.overskrift || 'Arealformål'),
              tekst: {
                tekstInnhold: tekstStr,
                tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
              },
              sorteringsrekkefoelge: sortIdx++,
              gjelderHovedformaal: fb.hovedformaalKode
                ? {
                    kode: String(fb.hovedformaalKode),
                    beskrivelse: String(fb.hovedformaalBeskrivelse || 'Bebyggelse og anlegg'),
                  }
                : { kode: '1', beskrivelse: 'Bebyggelse og anlegg' },
              fellesForHovedformaal: Boolean(fb.fellesForHovedformaal ?? false),
              feltkode: expandFeltkodeList(rawFelt),
              maxHoydeMeter:
                typeof fb.maxHoydeMeter === 'number' ? fb.maxHoydeMeter : extracted.maxHoydeMeter,
              maxKoteMeter:
                typeof fb.maxKoteMeter === 'number' ? fb.maxKoteMeter : extracted.maxKoteMeter,
              gesimsHoydeMeter:
                typeof fb.gesimsHoydeMeter === 'number'
                  ? fb.gesimsHoydeMeter
                  : extracted.gesimsHoydeMeter,
              maxEtasjer:
                typeof fb.maxEtasjer === 'number' ? fb.maxEtasjer : extracted.maxEtasjer,
              utnyttingBYA:
                typeof fb.utnyttingBYA === 'number' ? fb.utnyttingBYA : extracted.utnyttingBYA,
              takform:
                fb.takform === 'saltak' || fb.takform === 'flatt' || fb.takform === 'pulttak'
                  ? fb.takform
                  : undefined,
            };
          }
        ),
        hensynsbestemmelse: (parsed.hensynsbestemmelser || []).map(
          (hb: Record<string, unknown>, idx: number) => ({
            identifikasjon: { lokalId: `hensyn_${planId}_${idx + 1}`, navnerom },
            oppdateringsdato: nowIso,
            nummerering: String(hb.nummerering || `§ 6.${idx + 1}`),
            overskrift: String(hb.overskrift || 'Hensynssone'),
            tekst: {
              tekstInnhold: String(hb.tekst || ''),
              tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
            },
            sorteringsrekkefoelge: sortIdx++,
            hensynskategori: hb.hensynskategoriKode
              ? {
                  kode: String(hb.hensynskategoriKode),
                  beskrivelse: String(hb.hensynskategoriBeskrivelse || 'Hensynssone'),
                }
              : { kode: '3', beskrivelse: 'Faresone' },
            feltkode: expandFeltkodeList(
              Array.isArray(hb.feltkode) ? hb.feltkode.map(String) : []
            ),
          })
        ),
        omraadebestemmelse: (parsed.omraadebestemmelser || []).map(
          (ob: Record<string, unknown>, idx: number) => {
            const tekstStr = String(ob.tekst || '');
            const extracted = extractHeightAndByaFromText(tekstStr);
            const rawFelt = Array.isArray(ob.feltkode) ? ob.feltkode.map(String) : [];
            return {
              identifikasjon: { lokalId: `omraade_${planId}_${idx + 1}`, navnerom },
              oppdateringsdato: nowIso,
              nummerering: String(ob.nummerering || `§ 4.${idx + 1}`),
              overskrift: String(ob.overskrift || 'Områdebestemmelse'),
              tekst: {
                tekstInnhold: tekstStr,
                tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
              },
              sorteringsrekkefoelge: sortIdx++,
              feltkode: expandFeltkodeList(rawFelt),
              maxHoydeMeter:
                typeof ob.maxHoydeMeter === 'number' ? ob.maxHoydeMeter : extracted.maxHoydeMeter,
              maxKoteMeter:
                typeof ob.maxKoteMeter === 'number' ? ob.maxKoteMeter : extracted.maxKoteMeter,
              utnyttingBYA:
                typeof ob.utnyttingBYA === 'number' ? ob.utnyttingBYA : extracted.utnyttingBYA,
            };
          }
        ),
        rekkefoelgebestemmelse: (parsed.rekkefoelgebestemmelser || []).map(
          (rb: Record<string, unknown>, idx: number) => ({
            identifikasjon: { lokalId: `rekkefoelge_${planId}_${idx + 1}`, navnerom },
            oppdateringsdato: nowIso,
            nummerering: String(rb.nummerering || `§ 7.${idx + 1}`),
            overskrift: String(rb.overskrift || 'Rekkefølgjekrav'),
            tekst: {
              tekstInnhold: String(rb.tekst || ''),
              tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
            },
            sorteringsrekkefoelge: sortIdx++,
            rekkefoelgeangivelse: {
              kode: String(rb.rekkefoelgeKode || 'foerBrukstillatelse'),
              beskrivelse: String(rb.rekkefoelgeBeskrivelse || 'Før brukstillatelse'),
            },
            feltkode: expandFeltkodeList(
              Array.isArray(rb.feltkode) ? rb.feltkode.map(String) : []
            ),
          })
        ),
      };

      res.json({ bestemmelser });
    } catch (err: unknown) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      console.error('Parse regulations error:', err);
      if (/503|UNAVAILABLE|high demand/i.test(rawMsg)) {
        return res.status(503).json({
          error:
            'AI-modellen har mellombels svært høg pågang (503). Prøv igjen om nokre sekund.',
        });
      }
      if (/429|RESOURCE_EXHAUSTED/i.test(rawMsg)) {
        return res.status(429).json({
          error: 'Kvote eller førespurnadsgrense nådd (429). Vent litt og prøv igjen.',
        });
      }
      if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(rawMsg)) {
        return res.status(403).json({
          error: 'API-nøkkel manglar eller er ugyldig. Kontroller Settings > Secrets.',
        });
      }
      res.status(500).json({
        error: rawMsg || 'Ukjent feil ved tolking av føresegner.',
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Plankart 5.0 server listening on http://localhost:${PORT}`);
  });
}

startServer();
