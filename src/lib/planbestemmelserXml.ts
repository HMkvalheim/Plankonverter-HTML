import type {
  Identifikasjon,
  PlanBestemmelseBase,
  Reguleringsplanbestemmelser,
  XsdValidationResult,
} from '../types/plan5';

const PB_NS = 'http://skjema.geonorge.no/SOSI/produktspesifikasjon/Planbestemmelser/20230701/';

function esc(val: string | undefined | null): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function serializeIdentifikasjon(id: Identifikasjon, indent: string): string[] {
  const out = [
    `${indent}<pb:identifikasjon>`,
    `${indent}  <pb:lokalId>${esc(id.lokalId)}</pb:lokalId>`,
    `${indent}  <pb:navnerom>${esc(id.navnerom)}</pb:navnerom>`,
  ];
  if (id.versjonId) {
    out.push(`${indent}  <pb:versjonId>${esc(id.versjonId)}</pb:versjonId>`);
  }
  out.push(`${indent}</pb:identifikasjon>`);
  return out;
}

function serializeBasePlanbestemmelse(b: PlanBestemmelseBase, indent: string): string[] {
  const out: string[] = [];
  out.push(...serializeIdentifikasjon(b.identifikasjon, indent));
  out.push(`${indent}<pb:oppdateringsdato>${esc(b.oppdateringsdato)}</pb:oppdateringsdato>`);
  out.push(`${indent}<pb:nummerering>${esc(b.nummerering)}</pb:nummerering>`);
  if (b.overskrift) {
    out.push(`${indent}<pb:overskrift>${esc(b.overskrift)}</pb:overskrift>`);
  }
  out.push(`${indent}<pb:tekst>`);
  out.push(`${indent}  <pb:tekstInnhold>${esc(b.tekst.tekstInnhold)}</pb:tekstInnhold>`);
  out.push(`${indent}  <pb:tekstFormat>`);
  out.push(`${indent}    <pb:kode>${esc(b.tekst.tekstFormat?.kode || 'markdown')}</pb:kode>`);
  out.push(
    `${indent}    <pb:beskrivelse>${esc(b.tekst.tekstFormat?.beskrivelse || 'Markdown')}</pb:beskrivelse>`
  );
  out.push(`${indent}  </pb:tekstFormat>`);
  out.push(`${indent}</pb:tekst>`);
  out.push(`${indent}<pb:sorteringsrekkefoelge>${Math.round(b.sorteringsrekkefoelge)}</pb:sorteringsrekkefoelge>`);
  if (b.versjonsdato) {
    out.push(`${indent}<pb:versjonsdato>${esc(b.versjonsdato)}</pb:versjonsdato>`);
  }
  if (b.versjonsnummer) {
    out.push(`${indent}<pb:versjonsnummer>${esc(b.versjonsnummer)}</pb:versjonsnummer>`);
  }
  if (b.alternativReferanse) {
    out.push(`${indent}<pb:alternativReferanse>${esc(b.alternativReferanse)}</pb:alternativReferanse>`);
  }
  return out;
}

/**
 * Generates XML strictly conforming to Planbestemmelser XSD:
 * http://skjema.geonorge.no/SOSI/produktspesifikasjon/Planbestemmelser/20230701/
 */
export function generatePlanbestemmelserXml(pb: Reguleringsplanbestemmelser): string {
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(
    `<pb:Reguleringsplanbestemmelser xmlns:pb="${PB_NS}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`
  );

  // AbstraktFellesegenskaperType
  lines.push(...serializeIdentifikasjon(pb.identifikasjon, '  '));
  lines.push(`  <pb:oppdateringsdato>${esc(pb.oppdateringsdato)}</pb:oppdateringsdato>`);

  // ReguleringsplanbestemmelserType sequence
  lines.push('  <pb:nasjonalArealplanId>');
  if (pb.nasjonalArealplanId.kommunenummer) {
    lines.push('    <pb:kommunenummer>');
    lines.push(`      <pb:kode>${esc(pb.nasjonalArealplanId.kommunenummer.kode)}</pb:kode>`);
    if (pb.nasjonalArealplanId.kommunenummer.beskrivelse) {
      lines.push(
        `      <pb:beskrivelse>${esc(pb.nasjonalArealplanId.kommunenummer.beskrivelse)}</pb:beskrivelse>`
      );
    }
    lines.push('    </pb:kommunenummer>');
  }
  lines.push(`    <pb:landkode>${pb.nasjonalArealplanId.landkode || 'NO'}</pb:landkode>`);
  lines.push(`    <pb:planid>${esc(pb.nasjonalArealplanId.planid)}</pb:planid>`);
  lines.push('  </pb:nasjonalArealplanId>');

  lines.push('  <pb:plantype>');
  lines.push(`    <pb:kode>${esc(pb.plantype.kode)}</pb:kode>`);
  if (pb.plantype.beskrivelse) {
    lines.push(`    <pb:beskrivelse>${esc(pb.plantype.beskrivelse)}</pb:beskrivelse>`);
  }
  lines.push('  </pb:plantype>');

  lines.push(`  <pb:plannavn>${esc(pb.plannavn)}</pb:plannavn>`);

  lines.push('  <pb:lovreferanse>');
  lines.push(`    <pb:kode>${esc(pb.lovreferanse.kode)}</pb:kode>`);
  if (pb.lovreferanse.beskrivelse) {
    lines.push(`    <pb:beskrivelse>${esc(pb.lovreferanse.beskrivelse)}</pb:beskrivelse>`);
  }
  lines.push('  </pb:lovreferanse>');

  if (pb.versjonsdato) lines.push(`  <pb:versjonsdato>${esc(pb.versjonsdato)}</pb:versjonsdato>`);
  if (pb.versjonsnummer) lines.push(`  <pb:versjonsnummer>${esc(pb.versjonsnummer)}</pb:versjonsnummer>`);
  if (pb.alternativReferanse) {
    lines.push(`  <pb:alternativReferanse>${esc(pb.alternativReferanse)}</pb:alternativReferanse>`);
  }

  // juridiskDokument
  if (pb.juridiskDokument.length > 0) {
    lines.push('  <pb:juridiskDokument>');
    for (const doc of pb.juridiskDokument) {
      lines.push('    <pb:juridiskbindendedokument>');
      lines.push(...serializeIdentifikasjon(doc.identifikasjon, '      '));
      lines.push(`      <pb:oppdateringsdato>${esc(doc.oppdateringsdato)}</pb:oppdateringsdato>`);
      lines.push(`      <pb:tittel>${esc(doc.tittel)}</pb:tittel>`);
      lines.push(`      <pb:dokumentreferanse>${esc(doc.dokumentreferanse)}</pb:dokumentreferanse>`);
      if (doc.sammendrag) lines.push(`      <pb:sammendrag>${esc(doc.sammendrag)}</pb:sammendrag>`);
      if (doc.rapportnummer) lines.push(`      <pb:rapportnummer>${esc(doc.rapportnummer)}</pb:rapportnummer>`);
      if (doc.dokumentetsDato) lines.push(`      <pb:dokumentetsDato>${esc(doc.dokumentetsDato)}</pb:dokumentetsDato>`);
      lines.push('    </pb:juridiskbindendedokument>');
    }
    lines.push('  </pb:juridiskDokument>');
  }

  // kravOmDetaljregulering
  if (pb.kravOmDetaljregulering.length > 0) {
    lines.push('  <pb:kravOmDetaljregulering>');
    for (const k of pb.kravOmDetaljregulering) {
      lines.push('    <pb:kravomdetaljregulering>');
      lines.push(...serializeBasePlanbestemmelse(k, '      '));
      for (const fk of k.feltkode) {
        lines.push(`      <pb:feltkode>${esc(fk)}</pb:feltkode>`);
      }
      lines.push('    </pb:kravomdetaljregulering>');
    }
    lines.push('  </pb:kravOmDetaljregulering>');
  }

  // fellesbestemmelse
  if (pb.fellesbestemmelse.length > 0) {
    lines.push('  <pb:fellesbestemmelse>');
    for (const f of pb.fellesbestemmelse) {
      lines.push('    <pb:fellesbestemmelse>');
      lines.push(...serializeBasePlanbestemmelse(f, '      '));
      lines.push('    </pb:fellesbestemmelse>');
    }
    lines.push('  </pb:fellesbestemmelse>');
  }

  // rekkefoelgebestemmelse
  if (pb.rekkefoelgebestemmelse.length > 0) {
    lines.push('  <pb:rekkefoelgebestemmelse>');
    for (const r of pb.rekkefoelgebestemmelse) {
      lines.push('    <pb:bestemmelseomrekkefoelge>');
      lines.push(...serializeBasePlanbestemmelse(r, '      '));
      lines.push('      <pb:rekkefoelgeangivelse>');
      lines.push(`        <pb:kode>${esc(r.rekkefoelgeangivelse.kode)}</pb:kode>`);
      if (r.rekkefoelgeangivelse.beskrivelse) {
        lines.push(`        <pb:beskrivelse>${esc(r.rekkefoelgeangivelse.beskrivelse)}</pb:beskrivelse>`);
      }
      lines.push('      </pb:rekkefoelgeangivelse>');
      for (const fk of r.feltkode) {
        lines.push(`      <pb:feltkode>${esc(fk)}</pb:feltkode>`);
      }
      lines.push('    </pb:bestemmelseomrekkefoelge>');
    }
    lines.push('  </pb:rekkefoelgebestemmelse>');
  }

  // planhensikt
  if (pb.planhensikt) {
    lines.push('  <pb:planhensikt>');
    lines.push(...serializeBasePlanbestemmelse(pb.planhensikt, '    '));
    lines.push('  </pb:planhensikt>');
  }

  // omraadebestemmelse
  if (pb.omraadebestemmelse.length > 0) {
    lines.push('  <pb:omraadebestemmelse>');
    for (const o of pb.omraadebestemmelse) {
      lines.push('    <pb:bestemmelsetilbestomraade>');
      lines.push(...serializeBasePlanbestemmelse(o, '      '));
      for (const fk of o.feltkode) {
        lines.push(`      <pb:feltkode>${esc(fk)}</pb:feltkode>`);
      }
      lines.push('    </pb:bestemmelsetilbestomraade>');
    }
    lines.push('  </pb:omraadebestemmelse>');
  }

  // formaalsbestemmelse
  if (pb.formaalsbestemmelse.length > 0) {
    lines.push('  <pb:formaalsbestemmelse>');
    for (const fb of pb.formaalsbestemmelse) {
      lines.push('    <pb:bestemmelsetilarealformaal>');
      lines.push(...serializeBasePlanbestemmelse(fb, '      '));
      if (fb.gjelderHovedformaal) {
        lines.push('      <pb:gjelderHovedformaal>');
        lines.push(`        <pb:kode>${esc(fb.gjelderHovedformaal.kode)}</pb:kode>`);
        if (fb.gjelderHovedformaal.beskrivelse) {
          lines.push(
            `        <pb:beskrivelse>${esc(fb.gjelderHovedformaal.beskrivelse)}</pb:beskrivelse>`
          );
        }
        lines.push('      </pb:gjelderHovedformaal>');
      }
      if (fb.fellesForHovedformaal !== undefined) {
        lines.push(`      <pb:fellesForHovedformaal>${fb.fellesForHovedformaal}</pb:fellesForHovedformaal>`);
      }
      for (const fk of fb.feltkode) {
        lines.push(`      <pb:feltkode>${esc(fk)}</pb:feltkode>`);
      }
      lines.push('    </pb:bestemmelsetilarealformaal>');
    }
    lines.push('  </pb:formaalsbestemmelse>');
  }

  // hensynsbestemmelse
  if (pb.hensynsbestemmelse.length > 0) {
    lines.push('  <pb:hensynsbestemmelse>');
    for (const hb of pb.hensynsbestemmelse) {
      lines.push('    <pb:bestemmelsetilhensynssone>');
      lines.push(...serializeBasePlanbestemmelse(hb, '      '));
      if (hb.hensynskategori) {
        lines.push('      <pb:hensynskategori>');
        lines.push(`        <pb:kode>${esc(hb.hensynskategori.kode)}</pb:kode>`);
        if (hb.hensynskategori.beskrivelse) {
          lines.push(
            `        <pb:beskrivelse>${esc(hb.hensynskategori.beskrivelse)}</pb:beskrivelse>`
          );
        }
        lines.push('      </pb:hensynskategori>');
      }
      for (const fk of hb.feltkode) {
        lines.push(`      <pb:feltkode>${esc(fk)}</pb:feltkode>`);
      }
      lines.push('    </pb:bestemmelsetilhensynssone>');
    }
    lines.push('  </pb:hensynsbestemmelse>');
  }

  lines.push('</pb:Reguleringsplanbestemmelser>');
  return lines.join('\n');
}

export function validatePlanbestemmelserXml(xmlText: string): XsdValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!xmlText.includes(PB_NS)) {
    errors.push(`Manglar målnamnerom: ${PB_NS}`);
  }
  if (!xmlText.includes('<pb:Reguleringsplanbestemmelser')) {
    errors.push('Manglar rotelement pb:Reguleringsplanbestemmelser.');
  }
  if (!xmlText.includes('<pb:nasjonalArealplanId>')) {
    errors.push('Obligatorisk element pb:nasjonalArealplanId manglar.');
  }
  if (!xmlText.includes('<pb:plantype>')) {
    errors.push('Obligatorisk element pb:plantype manglar.');
  }
  if (!xmlText.includes('<pb:plannavn>')) {
    errors.push('Obligatorisk element pb:plannavn manglar.');
  }
  if (!xmlText.includes('<pb:lovreferanse>')) {
    errors.push('Obligatorisk element pb:lovreferanse manglar.');
  }
  if (!xmlText.includes('<pb:planhensikt>')) {
    warnings.push('pb:planhensikt er ikkje fylt ut.');
  }

  const ruleCount =
    (xmlText.match(/<pb:(fellesbestemmelse|bestemmelsetilarealformaal|bestemmelsetilhensynssone|bestemmelseomrekkefoelge|bestemmelsetilbestomraade)>/g) || []).length;

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checkedElements: ruleCount + 4,
  };
}
