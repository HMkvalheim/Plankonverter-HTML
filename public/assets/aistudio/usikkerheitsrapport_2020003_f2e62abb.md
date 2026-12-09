# Usikkerheitsrapport — Detaljreguleringsplan for Ørsta kompetanse- og kultursenter (2020003)
Generert: 2026-12-09 10:02 UTC

## Samandrag
- Totale funn: 10 (5 høg, 5 middels, 0 merknad)
- Kopling til føresegner: 39 av 43 kartfelt har direkte kopla føresegn
- Byggeområde med høgde i 3D: 0 av 6
- Terrenggrunnlag: Syntetisk terreng

## Kart og SOSI-geometri (4)
### [HØG] 4 flate(r) manglar FELTNAVN i SOSI
Flata har ikkje ..FELTNAVN eller ..FELTKODE i SOSI-fila og har fått tildelt mellombels namn (F1, F2 ...). Dette hindrar automatisk kopling mot føresegner.
- Detaljar: F355, F356, F358, F364
- Ramma felt: F355, F356, F358, F364
- Tilråding: Legg inn offisielt feltnamn i SOSI eller sjekk koplinga manuelt.

### [MIDDELS] Manglande eller nullstilt ORIGO-NØ i SOSI-hovud
ORIGO-NØ er 0 0 eller manglar i .HODE. Koordinatane kan vere lokale eller mangle full georeferering ved samanlikning med eksterne FKB-koter.
- Detaljar: Koordsys 22 · Enhet 0.01
- Tilråding: Kontroller ..TRANSPAR / ...ORIGO-NØ dersom du kombinerer plankartet med separat FKB-høgdekotefil.

### [MIDDELS] 16 formålsflate(r) med manglande eller utvida SOSI-kode
Formålskoden manglar i det innebygde standardkodeverket. Farge, byggehøgde-klassifisering og GML-skildring er utleidd frå hovudkoden (første siffer).
- Detaljar: o_PP (2082), o_AVG4 (2019), o_AVG1 (2019), o_AVG6 (2019), o_AVG7 (2019), o_AVG9 (2019), o_AVG11 (2019), o_AVG10 (2019), o_AVG14 (2019), o_AVG13 (2019), o_AVG12 (2019), o_AVG15 (2019), o_AVG8 (2019), o_HPP2 (2025), o_HPP1 (2025), o_HPP3 (2025)
- Ramma felt: o_PP, o_AVG4, o_AVG1, o_AVG6, o_AVG7, o_AVG9, o_AVG11, o_AVG10, o_AVG14, o_AVG13, o_AVG12, o_AVG15, o_AVG8, o_HPP2, o_HPP1, o_HPP3
- Tilråding: Kontroller SOSI-attributten ..RPAREALFORMÅL i fana Kodeverk.

### [MIDDELS] Avgrensing av juridiske linjer i GML-eksport
SOSI-fila har 320 linjeobjekt, men GML-generatoren tek berre med dei første 120 linjene i <app:RpJuridiskLinje>.
- Detaljar: 320 linjer funne · 120 eksporterte
- Tilråding: Verifiser om alle påkravde byggegrenser og avkøyrselslinjer er med i GML-fila.

## 3D-modell og terreng (3)
### [HØG] Kartverket DTM-konvertering til quantized-mesh manglar verktøy
GeoTIFF frå Kartverket WCS (1921.3 KB) er lasta ned og mellomlagra, men konvertering til Cesium quantized-mesh kan ikkje fullførast fordi følgjande komponentar manglar: GDAL (gdalwarp / gdalinfo), Cesium Terrain Builder (ctb-tile), CesiumJS (CesiumTerrainProvider).
- Detaljar: Manglar: GDAL (gdalwarp / gdalinfo) · Cesium Terrain Builder (ctb-tile) · CesiumJS (CesiumTerrainProvider)
- Tilråding: Installer GDAL og cesium-terrain-builder (ctb-tile) på tenaren og bruk CesiumTerrainProvider, eller byt til Cesium World Terrain.

### [HØG] Syntetisk terrengmodell (ingen høgdekoter funne)
Det finst ingen høgdekurver (Høydekurve) eller terrengpunkt (Terrengpunkt / NØH) i plankartet. 3D-modellen genererer eit kunstig skråplan som berre er illustrativt.
- Tilråding: Last opp ei separat FKB-høgdekotefil (.sos) via «Last opp SOSI og PDF» for reell terrenghøgde.

### [HØG] 6 byggeområde manglar regulert høgde
Desse formåla er byggeområde, men verken SOSI eller føresegnene inneheld talverdi for maks byggehøgde eller makskote. Felta vert viste flate utan 3D-moglegheitsrom.
- Detaljar: o_T1, o_T2, o_T3, KBA1, KBA2, KBA3
- Ramma felt: o_T1, o_T2, o_T3, KBA1, KBA2, KBA3
- Tilråding: Legg inn maks byggehøgde i fana Føresegner for å synleggjere byggevolumet i 3D.

## Kopling til føresegner (3)
### [HØG] 4 feltreferanse(r) i føresegner manglar i SOSI
Føresegnene refererer til feltkodar som ikkje finst att i SOSI-plankartet. Dette kan skuldast ulik skrivemåte (t.d. B/K1 vs BK1, H320 vs H320_1) eller manglande flate i kartet.
- Detaljar: #1 (4.1) · #2 (4.2) · #3 (4.3) · #4 (4.4)
- Tilråding: Samordne feltkodane mellom SOSI-plankart og reguleringsføresegner for å sikre gyldig kopling.

### [MIDDELS] Føresegner tolka automatisk frå PDF/tekst
Paragrafstruktur, feltkodar, byggehøgder og %-BYA er ekstraherte automatisk frå dokumentet. Tolkingsfeil i skanna PDF-ar, tabellar eller samansette feltkodar kan førekome.
- Tilråding: Gå gjennom tala i fana Føresegner og samanlikn med originaldokumentet før endeleg eksport.

### [MIDDELS] 4 felt i plankartet manglar kopla føresegn
Desse felta i SOSI-kartet har inga direkte eller felles føresegn knytt til feltkoden sin i Planbestemmelser XML.
- Detaljar: F355 (RpBestemmelseOmråde) · F356 (RpBestemmelseOmråde) · F358 (RpBestemmelseOmråde) · F364 (RpBestemmelseOmråde)
- Ramma felt: F355, F356, F358, F364
- Tilråding: Sjekk om feltkoden er skrive likt i plankart og føresegner, eller om det manglar ein paragraf.
