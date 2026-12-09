import type {
  BestemmelseTilArealformaal,
  BestemmelseTilBestOmraade,
  BestemmelseTilHensynssone,
  ParsedSosiPlan,
  PlanPolygon,
  Reguleringsplanbestemmelser,
} from '../types/plan5';

function normalizeCode(code: string): string {
  return code.trim().toLowerCase().replace(/\s+/g, '');
}

/**
 * Expands range/list feltkode tokens such as "KBA1-KBA3", "o_T1–3", "#1-#4", "B1, B2"
 * while preserving valid compound codes like "B/K1" or "f_BLK1".
 */
export function expandFeltkodeList(tokens: string[]): string[] {
  const out: string[] = [];
  const pushUnique = (val: string) => {
    const clean = val.trim();
    if (!clean) return;
    if (!out.some((existing) => normalizeCode(existing) === normalizeCode(clean))) {
      out.push(clean);
    }
  };

  for (const raw of tokens) {
    if (!raw) continue;
    const parts = raw
      .split(/[,;]|\s+og\s+/i)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const part of parts) {
      // Match range like "KBA1-KBA3", "o_T1 - o_T3", "#1–#4"
      const fullRange = part.match(/^([#A-Za-zæøåÆØÅ_/-]*?)(\d+)\s*[-–—]\s*([#A-Za-zæøåÆØÅ_/-]*?)(\d+)$/);
      if (fullRange) {
        const [, p1, sNum, p2, eNum] = fullRange;
        const start = Number(sNum);
        const end = Number(eNum);
        const samePrefix = !p2 || normalizeCode(p1) === normalizeCode(p2);
        if (samePrefix && Number.isFinite(start) && Number.isFinite(end) && end >= start && end - start <= 40) {
          for (let n = start; n <= end; n++) {
            pushUnique(`${p1}${n}`);
          }
          continue;
        }
      }
      pushUnique(part);
    }
  }

  return out;
}

export interface ExtractedNumericParams {
  maxHoydeMeter?: number;
  maxKoteMeter?: number;
  gesimsHoydeMeter?: number;
  maxEtasjer?: number;
  utnyttingBYA?: number;
}

/**
 * Deterministic fallback extractor for Norwegian regulation prose/tables
 * when structured numeric fields were omitted during AI extraction.
 */
export function extractHeightAndByaFromText(text: string): ExtractedNumericParams {
  const out: ExtractedNumericParams = {};
  if (!text) return out;

  const parseNum = (s: string) => Number.parseFloat(s.replace(',', '.'));

  // 1. Absolute kote (NN2000), e.g. "kote +21,5", "maksimal kotehøgde +24.0", "c+18,5"
  const koteMatches = Array.from(
    text.matchAll(/(?:maks(?:imal)?\.?\s*)?(?:møne|gesims|bygge|tak)?kote(?:høgd|høgde|høyde)?\s*(?:er|=|:|inntil|på)?\s*[c+]?\s*([+]?\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m\b|meter\b|moh\b|nn2000\b)?/gi)
  );
  if (koteMatches.length > 0) {
    const vals = koteMatches
      .map((m) => parseNum(m[1]))
      .filter((n) => Number.isFinite(n) && n > 0 && n < 1500);
    if (vals.length > 0) {
      out.maxKoteMeter = Math.max(...vals);
    }
  } else {
    const cKote = Array.from(text.matchAll(/\bc\s*\+\s*(\d{1,3}(?:[.,]\d{1,2})?)\b/gi))
      .map((m) => parseNum(m[1]))
      .filter((n) => Number.isFinite(n) && n > 0 && n < 1500);
    if (cKote.length > 0) {
      out.maxKoteMeter = Math.max(...cKote);
    }
  }

  // 2. Relative building height (møne/gesims/byggehøgde in meters)
  const heightMatches = Array.from(
    text.matchAll(
      /(?:maks(?:imal)?\.?\s*(?:møne|gesims|bygge|tillaten|tillatt)?\s*høgd(?:e|a)?|(?:møne|bygge)høyde|byggehøgd(?:e|a)?)\s*(?:er|=|:|inntil|på|maks)?\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:m\b|meter\b)/gi
    )
  );
  if (heightMatches.length > 0) {
    const vals = heightMatches
      .map((m) => parseNum(m[1]))
      .filter((n) => Number.isFinite(n) && n >= 2 && n <= 90);
    if (vals.length > 0) {
      out.maxHoydeMeter = Math.max(...vals);
    }
  }

  // 3. Gesimshøgde
  const gesimsMatch = text.match(
    /gesimshø(?:gd|gd[ea]|yde)\s*(?:er|=|:|inntil|på|maks)?\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:m\b|meter\b)/i
  );
  if (gesimsMatch) {
    const val = parseNum(gesimsMatch[1]);
    if (Number.isFinite(val) && val >= 2 && val <= 90) {
      out.gesimsHoydeMeter = val;
      if (out.maxHoydeMeter === undefined) out.maxHoydeMeter = val;
    }
  }

  // 4. Floor count (etasjar)
  const floorMatch = text.match(/(?:inntil|maks(?:imalt)?\.?|opptil)?\s*(\d{1,2})\s*etasj(?:ar|er|e)\b/i);
  if (floorMatch) {
    const val = Number.parseInt(floorMatch[1], 10);
    if (Number.isFinite(val) && val >= 1 && val <= 20) {
      out.maxEtasjer = val;
    }
  }

  // 5. %-BYA
  const byaMatch =
    text.match(/(?:%-?BYA|prosent\s*BYA|BYA)\s*(?:er|=|:|inntil|maks)?\s*(\d{1,3}(?:[.,]\d)?)\s*%?/i) ||
    text.match(/(\d{1,3}(?:[.,]\d)?)\s*%\s*-?\s*BYA/i);
  if (byaMatch) {
    const val = parseNum(byaMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 100) {
      out.utnyttingBYA = val;
    }
  }

  return out;
}

function ruleMatchesFeltkode(feltkodeList: string[], normFelt: string): boolean {
  return expandFeltkodeList(feltkodeList).some((fk) => normalizeCode(fk) === normFelt);
}

export interface LinkedZoneData {
  formaalRules: BestemmelseTilArealformaal[];
  hensynRules: BestemmelseTilHensynssone[];
  omraadeRules: BestemmelseTilBestOmraade[];
  rekkefoelgeCount: number;
}

/**
 * Enriches parsed SOSI polygons with height, kote, BYA, and floor counts extracted
 * from Plan 5.0 Reguleringsplanbestemmelser so the 3D scene and GML reflect PDF rules.
 */
export function enrichPlanWithBestemmelser(
  plan: ParsedSosiPlan,
  bestemmelser: Reguleringsplanbestemmelser | null
): ParsedSosiPlan {
  if (!bestemmelser) return plan;

  const updatedPolygons: PlanPolygon[] = plan.polygons.map((poly) => {
    const normFelt = normalizeCode(poly.feltkode);
    const directFormaalRules = bestemmelser.formaalsbestemmelse.filter((fb) =>
      ruleMatchesFeltkode(fb.feltkode, normFelt)
    );
    const sharedFormaalRules =
      directFormaalRules.length > 0
        ? []
        : bestemmelser.formaalsbestemmelse.filter(
            (fb) => fb.fellesForHovedformaal && fb.gjelderHovedformaal?.kode === poly.hovedformaalKode
          );
    const candidateFormaalRules = [...directFormaalRules, ...sharedFormaalRules];
    const matchingOmraadeRules = bestemmelser.omraadebestemmelse.filter((ob) =>
      ruleMatchesFeltkode(ob.feltkode, normFelt)
    );

    if (candidateFormaalRules.length === 0 && matchingOmraadeRules.length === 0) {
      return poly;
    }

    let maxHoydeMeter = poly.maxHoydeMeter;
    let maxKoteMeter = poly.maxKoteMeter;
    let gesimsHoydeMeter = poly.gesimsHoydeMeter;
    let maxEtasjer = poly.maxEtasjer;
    let utnyttingBYA = poly.utnyttingBYA;
    let hoydeKilde = poly.hoydeKilde;

    for (const rule of candidateFormaalRules) {
      const textExtracted = extractHeightAndByaFromText(rule.tekst.tekstInnhold);
      const rHeight = rule.maxHoydeMeter ?? textExtracted.maxHoydeMeter;
      const rKote = rule.maxKoteMeter ?? textExtracted.maxKoteMeter;
      const rGesims = rule.gesimsHoydeMeter ?? textExtracted.gesimsHoydeMeter;
      const rFloors = rule.maxEtasjer ?? textExtracted.maxEtasjer;
      const rBya = rule.utnyttingBYA ?? textExtracted.utnyttingBYA;

      if (rHeight !== undefined && rHeight > 0 && maxHoydeMeter === undefined) {
        maxHoydeMeter = rHeight;
        hoydeKilde = 'foeresegner';
      }
      if (rKote !== undefined && maxKoteMeter === undefined) {
        maxKoteMeter = rKote;
        if (!hoydeKilde) hoydeKilde = 'foeresegner';
      }
      if (rGesims !== undefined && gesimsHoydeMeter === undefined) {
        gesimsHoydeMeter = rGesims;
      }
      if (rFloors !== undefined && maxEtasjer === undefined) {
        maxEtasjer = rFloors;
        if (maxHoydeMeter === undefined && maxKoteMeter === undefined && rFloors > 0) {
          maxHoydeMeter = Number((rFloors * 3.2).toFixed(1));
          hoydeKilde = 'etasjer';
        }
      }
      if (rBya !== undefined && utnyttingBYA === undefined) {
        utnyttingBYA = rBya;
      }
    }

    for (const ob of matchingOmraadeRules) {
      const textExtracted = extractHeightAndByaFromText(ob.tekst.tekstInnhold);
      const oHeight = ob.maxHoydeMeter ?? textExtracted.maxHoydeMeter;
      const oKote = ob.maxKoteMeter ?? textExtracted.maxKoteMeter;
      const oBya = ob.utnyttingBYA ?? textExtracted.utnyttingBYA;
      if (oHeight !== undefined && oHeight > 0 && maxHoydeMeter === undefined) {
        maxHoydeMeter = oHeight;
        hoydeKilde = 'foeresegner';
      }
      if (oKote !== undefined && maxKoteMeter === undefined) {
        maxKoteMeter = oKote;
        if (!hoydeKilde) hoydeKilde = 'foeresegner';
      }
      if (oBya !== undefined && utnyttingBYA === undefined) {
        utnyttingBYA = oBya;
      }
    }

    return {
      ...poly,
      maxHoydeMeter,
      maxKoteMeter,
      gesimsHoydeMeter,
      maxEtasjer,
      utnyttingBYA,
      hoydeKilde,
    };
  });

  return {
    ...plan,
    header: {
      ...plan.header,
      plannavn: bestemmelser.plannavn || plan.header.plannavn,
      planid: bestemmelser.nasjonalArealplanId.planid || plan.header.planid,
      kommunenummer:
        bestemmelser.nasjonalArealplanId.kommunenummer?.kode || plan.header.kommunenummer,
    },
    polygons: updatedPolygons,
  };
}

export function findRulesForPolygon(
  poly: PlanPolygon | null,
  bestemmelser: Reguleringsplanbestemmelser | null
): LinkedZoneData {
  if (!poly || !bestemmelser) {
    return { formaalRules: [], hensynRules: [], omraadeRules: [], rekkefoelgeCount: 0 };
  }
  const normFelt = normalizeCode(poly.feltkode);

  const formaalRules = bestemmelser.formaalsbestemmelse.filter(
    (fb) =>
      ruleMatchesFeltkode(fb.feltkode, normFelt) ||
      (fb.fellesForHovedformaal && fb.gjelderHovedformaal?.kode === poly.hovedformaalKode)
  );

  const hensynRules = bestemmelser.hensynsbestemmelse.filter((hb) =>
    ruleMatchesFeltkode(hb.feltkode, normFelt)
  );

  const omraadeRules = bestemmelser.omraadebestemmelse.filter((ob) =>
    ruleMatchesFeltkode(ob.feltkode, normFelt)
  );

  const rekkefoelgeCount = bestemmelser.rekkefoelgebestemmelse.filter((rb) =>
    ruleMatchesFeltkode(rb.feltkode, normFelt)
  ).length;

  return { formaalRules, hensynRules, omraadeRules, rekkefoelgeCount };
}

function stripDecorators(code: string): string {
  return code
    .trim()
    .toLowerCase()
    .replace(/^[of]_/i, '')
    .replace(/[/_\-\s]+/g, '');
}

function codeSimilarityScore(a: string, b: string): { score: number; reason: string } {
  const na = normalizeCode(a);
  const nb = normalizeCode(b);
  if (!na || !nb) return { score: 0, reason: '' };
  if (na === nb) return { score: 1, reason: 'Eksakt feltkode-treff' };

  const sa = stripDecorators(a);
  const sb = stripDecorators(b);
  if (sa && sa === sb) {
    return { score: 0.94, reason: 'Samsvar utan prefiks/skiljeteikn' };
  }
  if (sa.length >= 2 && sb.length >= 2 && (sa.includes(sb) || sb.includes(sa))) {
    return { score: 0.72, reason: 'Delvis feltkode-samsvar' };
  }

  const prefixA = sa.replace(/\d+$/, '');
  const prefixB = sb.replace(/\d+$/, '');
  if (prefixA.length >= 1 && prefixA === prefixB) {
    return { score: 0.58, reason: `Same feltkategori (${prefixA.toUpperCase()})` };
  }
  return { score: 0, reason: '' };
}

function textKeywordScore(haystack: string, label?: string): number {
  if (!haystack || !label) return 0;
  const h = haystack.toLowerCase();
  const words = label
    .toLowerCase()
    .split(/[^a-zæøå0-9]+/i)
    .filter((w) => w.length >= 4);
  if (words.length === 0) return 0;
  let hits = 0;
  for (const w of words) {
    if (h.includes(w)) hits++;
  }
  return Math.min(0.45, hits * 0.15);
}

export function detectUncertainRegulationLinks(
  plan: ParsedSosiPlan,
  bestemmelser: Reguleringsplanbestemmelser | null,
  confirmedKeys?: Set<string>
): import('../types/plan5').UncertainLinkItem[] {
  if (!bestemmelser) return [];

  const items: import('../types/plan5').UncertainLinkItem[] = [];
  const nonBoundaryPolys = plan.polygons.filter((p) => p.category !== 'omraade');

  const scoreRuleForPolygon = (
    poly: PlanPolygon,
    ruleGroup: import('../types/plan5').RegulationRuleGroup,
    rule: {
      identifikasjon: { lokalId: string };
      nummerering: string;
      overskrift?: string;
      tekst: { tekstInnhold: string };
      feltkode: string[];
      gjelderHovedformaal?: { kode: string };
      fellesForHovedformaal?: boolean;
      hensynskategori?: { kode: string };
    }
  ): import('../types/plan5').RegulationCandidateOption => {
    let score = 0;
    const reasons: string[] = [];

    if (poly.category === 'hensyn' && ruleGroup === 'hensyn') {
      score += 0.35;
      reasons.push('Omsynssone-føresegn');
    } else if (poly.category === 'formaal' && ruleGroup === 'formaal') {
      score += 0.25;
      if (rule.gjelderHovedformaal?.kode && rule.gjelderHovedformaal.kode === poly.hovedformaalKode) {
        score += 0.25;
        reasons.push('Same hovudformål');
      }
    } else if (ruleGroup === 'omraade') {
      score += 0.15;
      reasons.push('Områdeføresegn');
    } else {
      score -= 0.2;
    }

    let bestCodeSim = 0;
    for (const fk of expandFeltkodeList(rule.feltkode)) {
      const sim = codeSimilarityScore(poly.feltkode, fk);
      if (sim.score > bestCodeSim) {
        bestCodeSim = sim.score;
        if (sim.reason) reasons.push(sim.reason);
      }
    }
    score += bestCodeSim * 0.6;

    const kw = textKeywordScore(
      `${rule.overskrift || ''} ${rule.tekst.tekstInnhold}`,
      poly.formaalNavn || poly.hensynsNavn || poly.beskrivelse
    );
    if (kw > 0) {
      score += kw;
      reasons.push('Samsvarande omgrep i tekst');
    }

    return {
      ruleGroup,
      ruleId: rule.identifikasjon.lokalId,
      nummerering: rule.nummerering,
      overskrift: rule.overskrift || rule.nummerering,
      excerpt: rule.tekst.tekstInnhold.slice(0, 140),
      score: Number(score.toFixed(2)),
      reason: reasons.slice(0, 2).join(' · ') || 'Tilgjengeleg føresegn',
    };
  };

  const buildRuleCandidates = (poly: PlanPolygon) => {
    const candidates: import('../types/plan5').RegulationCandidateOption[] = [
      ...bestemmelser.formaalsbestemmelse.map((r) => scoreRuleForPolygon(poly, 'formaal', r)),
      ...bestemmelser.hensynsbestemmelse.map((r) => scoreRuleForPolygon(poly, 'hensyn', r)),
      ...bestemmelser.omraadebestemmelse.map((r) => scoreRuleForPolygon(poly, 'omraade', r)),
    ];
    candidates.sort((a, b) => b.score - a.score);
    return candidates;
  };

  const buildPolygonCandidates = (
    ruleGroup: import('../types/plan5').RegulationRuleGroup,
    ruleText: string,
    hintFelt?: string,
    hovedformaalKode?: string
  ): import('../types/plan5').PolygonCandidateOption[] => {
    const candidates = nonBoundaryPolys.map((poly) => {
      let score = 0;
      const reasons: string[] = [];

      if (ruleGroup === 'hensyn' && poly.category === 'hensyn') {
        score += 0.35;
        reasons.push('Omsynssone i SOSI');
      } else if (ruleGroup !== 'hensyn' && poly.category === 'formaal') {
        score += 0.2;
        if (hovedformaalKode && poly.hovedformaalKode === hovedformaalKode) {
          score += 0.25;
          reasons.push('Same hovudformål');
        }
      }

      if (hintFelt) {
        const sim = codeSimilarityScore(hintFelt, poly.feltkode);
        score += sim.score * 0.7;
        if (sim.reason) reasons.push(sim.reason);
      }

      const kw = textKeywordScore(ruleText, poly.formaalNavn || poly.hensynsNavn);
      if (kw > 0) {
        score += kw;
        reasons.push('Samsvar med formålsnamn');
      }

      return {
        polygonId: poly.id,
        feltkode: poly.feltkode,
        category: poly.category,
        kode: poly.formaalKode || poly.hensynsKode || '—',
        navn: poly.formaalNavn || poly.hensynsNavn || poly.feltkode,
        score: Number(score.toFixed(2)),
        reason: reasons.slice(0, 2).join(' · ') || 'SOSI-flate',
      };
    });
    candidates.sort((a, b) => b.score - a.score);
    return candidates;
  };

  // 1. Check SOSI polygons without direct feltkode link or only broad fallback link
  for (const poly of nonBoundaryPolys) {
    const normFelt = normalizeCode(poly.feltkode);
    const hasDirectFormaal = bestemmelser.formaalsbestemmelse.some((fb) =>
      ruleMatchesFeltkode(fb.feltkode, normFelt)
    );
    const hasDirectHensyn = bestemmelser.hensynsbestemmelse.some((hb) =>
      ruleMatchesFeltkode(hb.feltkode, normFelt)
    );
    const hasDirectOmraade = bestemmelser.omraadebestemmelse.some((ob) =>
      ruleMatchesFeltkode(ob.feltkode, normFelt)
    );

    if (hasDirectFormaal || hasDirectHensyn || hasDirectOmraade) {
      continue;
    }

    const broadRule =
      poly.category === 'formaal'
        ? bestemmelser.formaalsbestemmelse.find(
            (fb) => fb.fellesForHovedformaal && fb.gjelderHovedformaal?.kode === poly.hovedformaalKode
          )
        : undefined;

    if (broadRule) {
      const key = `broad:${poly.id}`;
      if (confirmedKeys?.has(key)) continue;
      items.push({
        key,
        kind: 'broad-fallback-polygon',
        title: `Usikker felleskopling for ${poly.feltkode}`,
        description: `Feltet ${poly.feltkode} (${poly.formaalNavn || poly.formaalKode}) manglar direkte feltkode-treff og er berre kopla via fellesføresegn ${broadRule.nummerering}. Vel om det skal koplast til ei spesifikk føresegn.`,
        polygon: poly,
        candidateRules: buildRuleCandidates(poly),
        candidatePolygons: [],
      });
    } else {
      const key = `unlinked:${poly.id}`;
      if (confirmedKeys?.has(key)) continue;
      items.push({
        key,
        kind: 'unlinked-polygon',
        title: `Arealføremål ${poly.feltkode} manglar kopla føresegn`,
        description: `Kartflata ${poly.feltkode} (${poly.formaalNavn || poly.hensynsNavn || poly.objtype}) har inga føresegn knytt til seg. Vel kva føresegn som skal gjelde for feltet.`,
        polygon: poly,
        candidateRules: buildRuleCandidates(poly),
        candidatePolygons: [],
      });
    }
  }

  // 2. Check orphan feltkode references & rules without any feltkode
  const sosiFeltSet = new Set(nonBoundaryPolys.map((p) => normalizeCode(p.feltkode)));

  const inspectRule = (
    ruleGroup: import('../types/plan5').RegulationRuleGroup,
    rule: {
      identifikasjon: { lokalId: string };
      nummerering: string;
      overskrift?: string;
      tekst: { tekstInnhold: string };
      feltkode: string[];
      gjelderHovedformaal?: { kode: string };
      fellesForHovedformaal?: boolean;
    }
  ) => {
    const expanded = expandFeltkodeList(rule.feltkode);
    if (expanded.length === 0 && !rule.fellesForHovedformaal) {
      const key = `emptyrule:${ruleGroup}:${rule.identifikasjon.lokalId}`;
      if (!confirmedKeys?.has(key)) {
        items.push({
          key,
          kind: 'rule-without-feltkode',
          title: `${rule.nummerering} manglar feltkode-referanse`,
          description: `Føresegna «${rule.overskrift || rule.nummerering}» er ikkje kopla til noko arealføremål i kartet. Vel kva felt ho gjeld for.`,
          ruleGroup,
          ruleId: rule.identifikasjon.lokalId,
          ruleNummerering: rule.nummerering,
          ruleOverskrift: rule.overskrift || rule.nummerering,
          ruleExcerpt: rule.tekst.tekstInnhold.slice(0, 180),
          candidateRules: [],
          candidatePolygons: buildPolygonCandidates(
            ruleGroup,
            `${rule.overskrift || ''} ${rule.tekst.tekstInnhold}`,
            undefined,
            rule.gjelderHovedformaal?.kode
          ),
        });
      }
      return;
    }

    for (const fk of expanded) {
      const clean = fk.trim();
      if (!clean) continue;
      if (!sosiFeltSet.has(normalizeCode(clean))) {
        const key = `orphan:${ruleGroup}:${rule.identifikasjon.lokalId}:${normalizeCode(clean)}`;
        if (confirmedKeys?.has(key)) continue;
        items.push({
          key,
          kind: 'orphan-rule-feltkode',
          title: `Ukjend feltreferanse «${clean}» i ${rule.nummerering}`,
          description: `Føresegna ${rule.nummerering} (${rule.overskrift || 'utan tittel'}) viser til «${clean}», men denne feltkoden finst ikkje i SOSI-plankartet. Vel rett arealføremål å kople til.`,
          ruleGroup,
          ruleId: rule.identifikasjon.lokalId,
          ruleNummerering: rule.nummerering,
          ruleOverskrift: rule.overskrift || rule.nummerering,
          ruleExcerpt: rule.tekst.tekstInnhold.slice(0, 180),
          orphanFeltkode: clean,
          candidateRules: [],
          candidatePolygons: buildPolygonCandidates(
            ruleGroup,
            `${rule.overskrift || ''} ${rule.tekst.tekstInnhold}`,
            clean,
            rule.gjelderHovedformaal?.kode
          ),
        });
      }
    }
  };

  bestemmelser.formaalsbestemmelse.forEach((r) => inspectRule('formaal', r));
  bestemmelser.hensynsbestemmelse.forEach((r) => inspectRule('hensyn', r));
  bestemmelser.omraadebestemmelse.forEach((r) => inspectRule('omraade', r));

  return items;
}

export function linkRuleToPolygonFeltkode(
  bestemmelser: Reguleringsplanbestemmelser,
  params: {
    ruleGroup: import('../types/plan5').RegulationRuleGroup;
    ruleId: string;
    targetFeltkode: string;
    replaceFeltkode?: string;
  }
): Reguleringsplanbestemmelser {
  const targetClean = params.targetFeltkode.trim();
  if (!targetClean) return bestemmelser;

  const updateList = <T extends { identifikasjon: { lokalId: string }; feltkode: string[] }>(
    list: T[]
  ): T[] =>
    list.map((rule) => {
      if (rule.identifikasjon.lokalId !== params.ruleId) return rule;
      let nextFelts = expandFeltkodeList(rule.feltkode);
      if (params.replaceFeltkode) {
        const normOld = normalizeCode(params.replaceFeltkode);
        nextFelts = nextFelts.filter((f) => normalizeCode(f) !== normOld);
      }
      if (!nextFelts.some((f) => normalizeCode(f) === normalizeCode(targetClean))) {
        nextFelts = [...nextFelts, targetClean];
      }
      return {
        ...rule,
        feltkode: nextFelts,
      };
    });

  return {
    ...bestemmelser,
    oppdateringsdato: new Date().toISOString(),
    formaalsbestemmelse:
      params.ruleGroup === 'formaal'
        ? updateList(bestemmelser.formaalsbestemmelse)
        : bestemmelser.formaalsbestemmelse,
    hensynsbestemmelse:
      params.ruleGroup === 'hensyn'
        ? updateList(bestemmelser.hensynsbestemmelse)
        : bestemmelser.hensynsbestemmelse,
    omraadebestemmelse:
      params.ruleGroup === 'omraade'
        ? updateList(bestemmelser.omraadebestemmelse)
        : bestemmelser.omraadebestemmelse,
  };
}

export function unlinkFeltkodeFromRule(
  bestemmelser: Reguleringsplanbestemmelser,
  params: {
    ruleGroup: import('../types/plan5').RegulationRuleGroup;
    ruleId: string;
    feltkodeToRemove: string;
  }
): Reguleringsplanbestemmelser {
  const normTarget = normalizeCode(params.feltkodeToRemove);
  const updateList = <T extends { identifikasjon: { lokalId: string }; feltkode: string[] }>(
    list: T[]
  ): T[] =>
    list.map((rule) => {
      if (rule.identifikasjon.lokalId !== params.ruleId) return rule;
      return {
        ...rule,
        feltkode: expandFeltkodeList(rule.feltkode).filter(
          (f) => normalizeCode(f) !== normTarget
        ),
      };
    });

  return {
    ...bestemmelser,
    oppdateringsdato: new Date().toISOString(),
    formaalsbestemmelse:
      params.ruleGroup === 'formaal'
        ? updateList(bestemmelser.formaalsbestemmelse)
        : bestemmelser.formaalsbestemmelse,
    hensynsbestemmelse:
      params.ruleGroup === 'hensyn'
        ? updateList(bestemmelser.hensynsbestemmelse)
        : bestemmelser.hensynsbestemmelse,
    omraadebestemmelse:
      params.ruleGroup === 'omraade'
        ? updateList(bestemmelser.omraadebestemmelse)
        : bestemmelser.omraadebestemmelse,
  };
}

export function getAllRegulationChoices(
  bestemmelser: Reguleringsplanbestemmelser | null
): Array<{
  ruleGroup: import('../types/plan5').RegulationRuleGroup;
  ruleId: string;
  nummerering: string;
  overskrift: string;
  feltkode: string[];
}> {
  if (!bestemmelser) return [];
  return [
    ...bestemmelser.formaalsbestemmelse.map((r) => ({
      ruleGroup: 'formaal' as const,
      ruleId: r.identifikasjon.lokalId,
      nummerering: r.nummerering,
      overskrift: r.overskrift || r.nummerering,
      feltkode: r.feltkode,
    })),
    ...bestemmelser.hensynsbestemmelse.map((r) => ({
      ruleGroup: 'hensyn' as const,
      ruleId: r.identifikasjon.lokalId,
      nummerering: r.nummerering,
      overskrift: r.overskrift || r.nummerering,
      feltkode: r.feltkode,
    })),
    ...bestemmelser.omraadebestemmelse.map((r) => ({
      ruleGroup: 'omraade' as const,
      ruleId: r.identifikasjon.lokalId,
      nummerering: r.nummerering,
      overskrift: r.overskrift || r.nummerering,
      feltkode: r.feltkode,
    })),
  ];
}

