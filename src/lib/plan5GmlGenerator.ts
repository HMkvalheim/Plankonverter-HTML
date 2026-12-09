import type {
  Coordinate2D,
  ParsedSosiPlan,
  Reguleringsplanbestemmelser,
  XsdValidationResult,
} from '../types/plan5';
import { EIERFORM_KODEVERK } from './kodeverk';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatPosList(ring: Coordinate2D[]): string {
  if (ring.length === 0) return '';
  const closed =
    ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
      ? ring
      : [...ring, ring[0]];
  // GML in Norwegian EUREF89 EPSG:25832/25833 uses Nord Ost (Y X) or Ost Nord depending on axis order;
  // Plan 5.0 GML uses 2D posList with srsDimension="2"
  return closed.map(([ost, nord]) => `${nord.toFixed(2)} ${ost.toFixed(2)}`).join(' ');
}

function epsgFromKoordsys(koordsys: number): string {
  const map: Record<number, string> = {
    22: 'urn:ogc:def:crs:EPSG::25832',
    23: 'urn:ogc:def:crs:EPSG::25833',
    24: 'urn:ogc:def:crs:EPSG::25834',
    25: 'urn:ogc:def:crs:EPSG::25835',
    51: 'urn:ogc:def:crs:EPSG::5105',
    52: 'urn:ogc:def:crs:EPSG::5106',
    53: 'urn:ogc:def:crs:EPSG::5107',
    84: 'urn:ogc:def:crs:EPSG::4326',
  };
  return map[koordsys] || 'urn:ogc:def:crs:EPSG::25832';
}

export function generatePlan5Gml(
  plan: ParsedSosiPlan,
  bestemmelser?: Reguleringsplanbestemmelser | null
): string {
  const { header, polygons, lines, boundsReal } = plan;
  const srsName = epsgFromKoordsys(header.koordsys);
  const nowIso = new Date().toISOString();
  const planId = bestemmelser?.nasjonalArealplanId.planid || header.planid;
  const kommune = bestemmelser?.nasjonalArealplanId.kommunenummer?.kode || header.kommunenummer;
  const plannavn = bestemmelser?.plannavn || header.plannavn;
  const navnerom = `https://data.geonorge.no/kommune/${kommune}/reguleringsplan/${escapeXml(planId)}`;

  const xmlLines: string[] = [];
  xmlLines.push('<?xml version="1.0" encoding="UTF-8"?>');
  xmlLines.push(
    '<gml:FeatureCollection xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:app="http://skjema.geonorge.no/SOSI/produktspesifikasjon/Reguleringsplanforslag/5.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" gml:id="Plan5FeatureCollection">'
  );

  xmlLines.push('  <gml:boundedBy>');
  xmlLines.push(`    <gml:Envelope srsName="${srsName}" srsDimension="2">`);
  xmlLines.push(`      <gml:lowerCorner>${boundsReal.minNord.toFixed(2)} ${boundsReal.minOst.toFixed(2)}</gml:lowerCorner>`);
  xmlLines.push(`      <gml:upperCorner>${boundsReal.maxNord.toFixed(2)} ${boundsReal.maxOst.toFixed(2)}</gml:upperCorner>`);
  xmlLines.push('    </gml:Envelope>');
  xmlLines.push('  </gml:boundedBy>');

  // Arealplan header feature
  xmlLines.push('  <gml:featureMember>');
  xmlLines.push(`    <app:Arealplan gml:id="arealplan_${escapeXml(planId)}">`);
  xmlLines.push('      <app:identifikasjon>');
  xmlLines.push('        <app:Identifikasjon>');
  xmlLines.push(`          <app:lokalId>${escapeXml(planId)}</app:lokalId>`);
  xmlLines.push(`          <app:navnerom>${navnerom}</app:navnerom>`);
  xmlLines.push('          <app:versjonId>5.0</app:versjonId>');
  xmlLines.push('        </app:Identifikasjon>');
  xmlLines.push('      </app:identifikasjon>');
  xmlLines.push(`      <app:oppdateringsdato>${nowIso}</app:oppdateringsdato>`);
  xmlLines.push('      <app:nasjonalArealplanId>');
  xmlLines.push('        <app:NasjonalArealplanId>');
  xmlLines.push(`          <app:kommunenummer>${escapeXml(kommune)}</app:kommunenummer>`);
  xmlLines.push(`          <app:planid>${escapeXml(planId)}</app:planid>`);
  xmlLines.push('        </app:NasjonalArealplanId>');
  xmlLines.push('      </app:nasjonalArealplanId>');
  xmlLines.push(`      <app:plannavn>${escapeXml(plannavn)}</app:plannavn>`);
  xmlLines.push(`      <app:plantype>${escapeXml(bestemmelser?.plantype.kode || header.plantype)}</app:plantype>`);
  xmlLines.push(`      <app:lovreferanse>${escapeXml(bestemmelser?.lovreferanse.kode || header.lovreferanse)}</app:lovreferanse>`);
  xmlLines.push(`      <app:planbestemmelserReferanse xlink:href="planbestemmelser_${escapeXml(planId)}.xml" />`);
  xmlLines.push('    </app:Arealplan>');
  xmlLines.push('  </gml:featureMember>');

  // Polygon features (RpOmråde, RpArealformålOmråde, RpHensynSone, RpBestemmelseOmråde)
  polygons.forEach((poly, idx) => {
    const gmlId = `${poly.id}_${idx + 1}`;
    const elementName =
      poly.category === 'omraade'
        ? 'app:RpOmråde'
        : poly.category === 'hensyn'
          ? 'app:RpHensynSone'
          : poly.category === 'bestemmelse'
            ? 'app:RpBestemmelseOmråde'
            : 'app:RpArealformålOmråde';

    xmlLines.push('  <gml:featureMember>');
    xmlLines.push(`    <${elementName} gml:id="${escapeXml(gmlId)}">`);
    xmlLines.push('      <app:identifikasjon>');
    xmlLines.push('        <app:Identifikasjon>');
    xmlLines.push(`          <app:lokalId>${escapeXml(poly.sosiId || gmlId)}</app:lokalId>`);
    xmlLines.push(`          <app:navnerom>${navnerom}</app:navnerom>`);
    xmlLines.push('        </app:Identifikasjon>');
    xmlLines.push('      </app:identifikasjon>');
    xmlLines.push(`      <app:oppdateringsdato>${nowIso}</app:oppdateringsdato>`);

    xmlLines.push('      <app:område>');
    xmlLines.push(`        <gml:Polygon gml:id="geom_${escapeXml(gmlId)}" srsName="${srsName}" srsDimension="2">`);
    xmlLines.push('          <gml:exterior>');
    xmlLines.push('            <gml:LinearRing>');
    xmlLines.push(`              <gml:posList>${formatPosList(poly.outerRing)}</gml:posList>`);
    xmlLines.push('            </gml:LinearRing>');
    xmlLines.push('          </gml:exterior>');
    poly.innerRings.forEach((inner) => {
      xmlLines.push('          <gml:interior>');
      xmlLines.push('            <gml:LinearRing>');
      xmlLines.push(`              <gml:posList>${formatPosList(inner)}</gml:posList>`);
      xmlLines.push('            </gml:LinearRing>');
      xmlLines.push('          </gml:interior>');
    });
    xmlLines.push('        </gml:Polygon>');
    xmlLines.push('      </app:område>');

    if (poly.category === 'formaal') {
      xmlLines.push(`      <app:arealformål>${escapeXml(poly.formaalKode || '1001')}</app:arealformål>`);
      if (poly.formaalNavn) {
        xmlLines.push(`      <app:arealformålBeskrivelse>${escapeXml(poly.formaalNavn)}</app:arealformålBeskrivelse>`);
      }
      xmlLines.push(`      <app:feltnavn>${escapeXml(poly.feltkode)}</app:feltnavn>`);
      if (poly.eierform) {
        const efText = EIERFORM_KODEVERK[poly.eierform] || poly.eierform;
        xmlLines.push(`      <app:eierform>${escapeXml(poly.eierform)}</app:eierform>`);
        xmlLines.push(`      <!-- Eierform: ${escapeXml(efText)} -->`);
      }
      xmlLines.push(`      <app:vertikalnivå>${poly.vertikalnivaa}</app:vertikalnivå>`);
      if (poly.utnyttingBYA !== undefined) {
        xmlLines.push('      <app:utnytting>');
        xmlLines.push('        <app:RpUtnytting>');
        xmlLines.push('          <app:utnyttingstype>BYA</app:utnyttingstype>');
        xmlLines.push(`          <app:utnyttingstall>${poly.utnyttingBYA}</app:utnyttingstall>`);
        xmlLines.push('        </app:RpUtnytting>');
        xmlLines.push('      </app:utnytting>');
      }
      if (poly.maxHoydeMeter !== undefined) {
        xmlLines.push(`      <app:maksimalByggehøyde>${poly.maxHoydeMeter.toFixed(1)}</app:maksimalByggehøyde>`);
      }
      if (poly.maxKoteMeter !== undefined) {
        xmlLines.push(`      <app:maksimalKotehøyde>${poly.maxKoteMeter.toFixed(1)}</app:maksimalKotehøyde>`);
      }
    } else if (poly.category === 'hensyn') {
      xmlLines.push(`      <app:hensynSonenavn>${escapeXml(poly.feltkode)}</app:hensynSonenavn>`);
      xmlLines.push(`      <app:hensynssoneKategori>${escapeXml(poly.hensynsKode || 'H100')}</app:hensynssoneKategori>`);
      if (poly.beskrivelse) {
        xmlLines.push(`      <app:beskrivelse>${escapeXml(poly.beskrivelse)}</app:beskrivelse>`);
      }
    } else if (poly.category === 'bestemmelse') {
      xmlLines.push(`      <app:bestemmelseOmrådeNavn>${escapeXml(poly.feltkode)}</app:bestemmelseOmrådeNavn>`);
    } else {
      xmlLines.push(`      <app:vertikalnivå>${poly.vertikalnivaa}</app:vertikalnivå>`);
      xmlLines.push(`      <app:plannavn>${escapeXml(plannavn)}</app:plannavn>`);
    }

    xmlLines.push(`    </${elementName}>`);
    xmlLines.push('  </gml:featureMember>');
  });

  // Juridical lines (export all valid boundary / regulation lines)
  lines.forEach((line, idx) => {
    if (line.points.length < 2) return;
    const gmlId = `linje_${idx + 1}`;
    const posList = line.points.map(([ost, nord]) => `${nord.toFixed(2)} ${ost.toFixed(2)}`).join(' ');
    xmlLines.push('  <gml:featureMember>');
    xmlLines.push(`    <app:RpJuridiskLinje gml:id="${gmlId}">`);
    xmlLines.push(`      <app:objekttype>${escapeXml(line.objtype)}</app:objekttype>`);
    xmlLines.push('      <app:grense>');
    xmlLines.push(`        <gml:LineString gml:id="ls_${gmlId}" srsName="${srsName}" srsDimension="2">`);
    xmlLines.push(`          <gml:posList>${posList}</gml:posList>`);
    xmlLines.push('        </gml:LineString>');
    xmlLines.push('      </app:grense>');
    xmlLines.push('    </app:RpJuridiskLinje>');
    xmlLines.push('  </gml:featureMember>');
  });

  xmlLines.push('</gml:FeatureCollection>');
  return xmlLines.join('\n');
}

export function validatePlan5Gml(gmlText: string): XsdValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!gmlText.includes('http://www.opengis.net/gml/3.2')) {
    errors.push('Manglar GML 3.2 namnerom.');
  }
  if (!gmlText.includes('Reguleringsplanforslag/5.0')) {
    errors.push('Manglar Plan 5.0 namnerom (Reguleringsplanforslag/5.0).');
  }
  if (!gmlText.includes('<gml:Envelope')) {
    warnings.push('Manglar gml:Envelope avgrensing.');
  }
  if (!gmlText.includes('<app:RpArealformålOmråde')) {
    warnings.push('Ingen RpArealformålOmråde-flater funne i GML.');
  }

  const featureCount = (gmlText.match(/<gml:featureMember>/g) || []).length;
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checkedElements: featureCount,
  };
}
