import type { Reguleringsplanbestemmelser } from '../types/plan5';

export interface SamplePlanBundle {
  id: string;
  title: string;
  municipality: string;
  planId: string;
  subtitle: string;
  sosiText: string;
  bestemmelser: Reguleringsplanbestemmelser;
}

const VIKANE_SOSI = `.HODE
..TEGNSETT UTF-8
..TRANSPAR
...KOORDSYS 22
...ORIGO-NØ 6902000 350000
...ENHET 1.0
..OMRÅDE
...MIN-NØ 0 0
...MAX-NØ 260 320
..PLANID 1520202404
..PLANNAVN "Vikane Sjøfront - Detaljregulering"
..KOMM 1520
..PLANTYPE 34
..LOVREF 6
! --- Vegsystem og hamnepromenade ---
.KURVE 1:
..OBJTYPE RpFormålGrense
..NØ
20 10
20 310
150 310
150 10
20 10
.FLATE 1:
..OBJTYPE RpOmråde
..PLANID 1520202404
..REF 1
! --- Sjø / Småbåthamn (Sør/Sjøside) ---
.KURVE 2:
..OBJTYPE RpFormålGrense
..NØ
150 10
150 310
245 310
245 10
150 10
.FLATE 2:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 6220
..FELTNAVN f_SH1
..EIERFORM 2
..REF 2
! --- Sentrumsformål / Blanding B/K1 (Kvartal A) ---
.KURVE 3:
..OBJTYPE RpFormålGrense
..NØ
40 30
40 115
98 115
98 30
40 30
.FLATE 3:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 1801
..FELTNAVN B/K1
..BYGGEHØYDE 16.5
..UTNYTTINGSGRAD 62
..ETASJER 4
..REF 3
! --- Sentrumsformål / Torg og Kulturhus B/K2 ---
.KURVE 4:
..OBJTYPE RpFormålGrense
..NØ
40 128
40 205
98 205
98 128
40 128
.FLATE 4:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 1130
..FELTNAVN B/K2
..BYGGEHØYDE 14.0
..UTNYTTINGSGRAD 58
..ETASJER 4
..REF 4
! --- Blokkbebyggelse BB1 (Nord-vest) ---
.KURVE 5:
..OBJTYPE RpFormålGrense
..NØ
110 218
110 295
148 295
148 218
110 218
.FLATE 5:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 1113
..FELTNAVN BB1
..BYGGEHØYDE 18.0
..UTNYTTINGSGRAD 52
..ETASJER 5
..REF 5
! --- Konsentrert småhusbebyggelse BKS1 (Aust) ---
.KURVE 6:
..OBJTYPE RpFormålGrense
..NØ
40 218
40 295
98 295
98 218
40 218
.FLATE 6:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 1112
..FELTNAVN BKS1
..BYGGEHØYDE 10.5
..UTNYTTINGSGRAD 40
..ETASJER 3
..REF 6
! --- Offentleg tenesteyting / Barnehage o_OT1 ---
.KURVE 7:
..OBJTYPE RpFormålGrense
..NØ
110 30
110 105
148 105
148 30
110 30
.FLATE 7:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 1161
..FELTNAVN o_OT1
..EIERFORM 1
..BYGGEHØYDE 9.5
..UTNYTTINGSGRAD 32
..ETASJER 2
..REF 7
! --- Offentleg Park / Sjøpark o_GP1 ---
.KURVE 8:
..OBJTYPE RpFormålGrense
..NØ
110 115
110 205
148 205
148 115
110 115
.FLATE 8:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 3050
..FELTNAVN o_GP1
..EIERFORM 1
..REF 8
! --- Køyreveg o_KV1 ---
.KURVE 9:
..OBJTYPE RpFormålGrense
..NØ
20 10
20 310
38 310
38 10
20 10
.FLATE 9:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 2011
..FELTNAVN o_KV1
..EIERFORM 1
..REF 9
! --- Tverrveg o_KV2 ---
.KURVE 10:
..OBJTYPE RpFormålGrense
..NØ
38 116
38 127
148 127
148 116
38 116
.FLATE 10:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 2011
..FELTNAVN o_KV2
..EIERFORM 1
..REF 10
! --- Tverrveg o_KV3 ---
.KURVE 11:
..OBJTYPE RpFormålGrense
..NØ
38 206
38 217
148 217
148 206
38 206
.FLATE 11:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 2011
..FELTNAVN o_KV3
..EIERFORM 1
..REF 11
! --- Hamnepromenade / Torg o_TO1 ---
.KURVE 12:
..OBJTYPE RpFormålGrense
..NØ
99 10
99 310
109 310
109 10
99 10
.FLATE 12:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 2014
..FELTNAVN o_TO1
..EIERFORM 1
..REF 12
! --- Hensynssone Flaumfare H320_1 langs sjøfronten ---
.KURVE 13:
..OBJTYPE RpHensynGrense
..NØ
132 15
132 305
152 305
152 15
132 15
.FLATE 13:
..OBJTYPE RpHensynSone
..HENSYNSSONE H320
..FELTNAVN H320_1
..BESKRIVELSE "Flaumfare langs sjøfront og kai (kote +3,2 m)"
..REF 13
! --- Hensynssone Gul støysone H220_1 ved hovudveg ---
.KURVE 14:
..OBJTYPE RpHensynGrense
..NØ
22 25
22 295
55 295
55 25
22 25
.FLATE 14:
..OBJTYPE RpHensynSone
..HENSYNSSONE H220
..FELTNAVN H220_1
..BESKRIVELSE "Gul støysone frå fylkesveg"
..REF 14
! --- FKB Høydekurver (kote 0 m ved sjøfront opp til kote +22 m) ---
.KURVE 101:
..OBJTYPE Høydekurve
..HØYDE 0.0
..NØ
150 0
149 60
151 130
148 200
150 265
151 325
.KURVE 102:
..OBJTYPE Høydekurve
..HØYDE 2.0
..NØ
134 0
136 65
139 135
137 205
139 270
141 325
.KURVE 103:
..OBJTYPE Høydekurve
..HØYDE 4.0
..NØ
119 0
122 65
125 135
124 205
127 270
129 325
.KURVE 104:
..OBJTYPE Høydekurve
..HØYDE 5.0
..NØ
111 0
114 65
117 135
116 205
120 270
122 325
.KURVE 105:
..OBJTYPE Høydekurve
..HØYDE 7.0
..NØ
96 0
99 65
103 135
102 205
106 270
109 325
.KURVE 106:
..OBJTYPE Høydekurve
..HØYDE 10.0
..NØ
74 0
78 65
82 135
81 205
85 270
88 325
.KURVE 107:
..OBJTYPE Høydekurve
..HØYDE 12.0
..NØ
59 0
63 65
67 135
67 205
72 270
75 325
.KURVE 108:
..OBJTYPE Høydekurve
..HØYDE 15.0
..NØ
37 0
41 65
46 135
46 205
51 270
55 325
.KURVE 109:
..OBJTYPE Høydekurve
..HØYDE 18.0
..NØ
15 0
19 65
24 135
25 205
31 270
36 325
.KURVE 110:
..OBJTYPE Høydekurve
..HØYDE 20.0
..NØ
1 0
5 65
10 135
11 205
17 270
22 325
.PUNKT 201:
..OBJTYPE Terrengpunkt
..NØH
125 160 4.2
.PUNKT 202:
..OBJTYPE Terrengpunkt
..NØH
70 70 10.8
.SLUTT`;

const VIKANE_BESTEMMELSER: Reguleringsplanbestemmelser = {
  identifikasjon: {
    lokalId: 'pb_1520202404',
    navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
    versjonId: '5.0',
  },
  oppdateringsdato: '2026-12-01T10:00:00Z',
  nasjonalArealplanId: {
    kommunenummer: { kode: '1520', beskrivelse: 'Ørsta kommune' },
    landkode: 'NO',
    planid: '1520202404',
  },
  plantype: { kode: '34', beskrivelse: 'Detaljregulering' },
  plannavn: 'Vikane Sjøfront - Detaljregulering',
  lovreferanse: { kode: '6', beskrivelse: 'Plan- og bygningsloven 2008' },
  versjonsdato: '2026-12-01',
  versjonsnummer: '1.0',
  juridiskDokument: [
    {
      identifikasjon: {
        lokalId: 'dok_1520202404_1',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      tittel: 'Illustrasjonsplan og sol-/skyggestudie Vikane Sjøfront',
      dokumentreferanse: 'https://orsta.kommune.no/planar/1520202404/illustrasjonsplan.pdf',
      sammendrag: 'Viser prinsipp for bygningsvolum, siktaksar mot fjorden og opparbeiding av sjøpark.',
      rapportnummer: 'R-2024-118',
      dokumentetsDato: '2026-11-15',
    },
  ],
  kravOmDetaljregulering: [],
  planhensikt: {
    identifikasjon: {
      lokalId: 'hensikt_1520202404',
      navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
    },
    oppdateringsdato: '2026-12-01T10:00:00Z',
    nummerering: '§ 1',
    overskrift: 'Føremålet med planen',
    tekst: {
      tekstInnhold:
        'Detaljreguleringa skal leggje til rette for ei attraktiv og klimarobust sjøfront med kombinert bustad- og næringsutvikling, offentleg sjøpark, barnehage, samanhengande hamnepromenade og trygge trafikkløysingar i tråd med nasjonale og regionale retningsliner.',
      tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
    },
    sorteringsrekkefoelge: 1,
  },
  fellesbestemmelse: [
    {
      identifikasjon: {
        lokalId: 'felles_1520202404_1',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 2.1',
      overskrift: 'Estetikk, universell utforming og klimatilpassing',
      tekst: {
        tekstInnhold:
          'Alle nye bygg skal utformast med god arkitektonisk kvalitet, bruk av naturmateriale (tre og naturstein) og tilpassast eksisterande terreng. Tilkomst til uteareal og inngangsparti skal vere universelt utforma.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 2,
    },
    {
      identifikasjon: {
        lokalId: 'felles_1520202404_2',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 2.2',
      overskrift: 'Overvatn og blågrøn struktur',
      tekst: {
        tekstInnhold:
          'Overvatn skal handterast lokalt gjennom opne fordrøyingsløysingar, regnbed og permeable dekke før eventuell påslepp til sjø.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 3,
    },
  ],
  formaalsbestemmelse: [
    {
      identifikasjon: {
        lokalId: 'formaal_bk1',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 3.1',
      overskrift: 'Kombinert bebyggelse og anlegg (B/K1)',
      tekst: {
        tekstInnhold:
          'Innanfor B/K1 kan det oppførast kombinert bustad-, forretning- og kontorbebyggelse. 1. etasje mot hamnepromenaden o_TO1 skal ha utadretta publikumsretta verksemd. Maksimal utnytting er %-BYA = 62 %. Maksimal mønehøgd er 16,5 meter (inntil 4 etasjar).',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 4,
      gjelderHovedformaal: { kode: '1', beskrivelse: 'Bebyggelse og anlegg' },
      fellesForHovedformaal: false,
      feltkode: ['B/K1'],
      maxHoydeMeter: 16.5,
      maxEtasjer: 4,
      utnyttingBYA: 62,
      takform: 'flatt',
    },
    {
      identifikasjon: {
        lokalId: 'formaal_bk2',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 3.2',
      overskrift: 'Sentrumsformål (B/K2)',
      tekst: {
        tekstInnhold:
          'Området B/K2 er sett av til sentrumsformål med handel, servering og kontor. Maksimal utnytting %-BYA = 58 %, maksimal byggehøgd 14,0 meter over ferdig planert terreng.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 5,
      gjelderHovedformaal: { kode: '1', beskrivelse: 'Bebyggelse og anlegg' },
      fellesForHovedformaal: false,
      feltkode: ['B/K2'],
      maxHoydeMeter: 14.0,
      maxEtasjer: 4,
      utnyttingBYA: 58,
      takform: 'saltak',
    },
    {
      identifikasjon: {
        lokalId: 'formaal_bb1',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 3.3',
      overskrift: 'Blokkbebyggelse (BB1)',
      tekst: {
        tekstInnhold:
          'Innanfor BB1 skal det oppførast leilegheitsbygg med tilbaketrekt toppetasje og felles takterrasse. Maksimal byggehøgd er 18,0 meter (5 etasjar), og maksimal utnytting %-BYA = 52 %. Parkering skal løysast i underjordisk anlegg.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 6,
      gjelderHovedformaal: { kode: '1', beskrivelse: 'Bebyggelse og anlegg' },
      fellesForHovedformaal: false,
      feltkode: ['BB1'],
      maxHoydeMeter: 18.0,
      maxEtasjer: 5,
      utnyttingBYA: 52,
      takform: 'flatt',
    },
    {
      identifikasjon: {
        lokalId: 'formaal_bks1',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 3.4',
      overskrift: 'Konsentrert småhusbebyggelse (BKS1)',
      tekst: {
        tekstInnhold:
          'Innanfor BKS1 kan det oppførast rekkehus og kjedehus med saltak. Maksimal mønehøgd er 10,5 meter og maksimal utnytting %-BYA = 40 %. Kvar bueining skal ha minimum 35 m² privat uteopphaldsareal.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 7,
      gjelderHovedformaal: { kode: '1', beskrivelse: 'Bebyggelse og anlegg' },
      fellesForHovedformaal: false,
      feltkode: ['BKS1'],
      maxHoydeMeter: 10.5,
      maxEtasjer: 3,
      utnyttingBYA: 40,
      takform: 'saltak',
    },
    {
      identifikasjon: {
        lokalId: 'formaal_ot1',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 3.5',
      overskrift: 'Offentleg tenesteyting / barnehage (o_OT1)',
      tekst: {
        tekstInnhold:
          'Arealet o_OT1 er sett av til offentleg barnehage med tilhøyrande uteleikeareal. Maksimal byggehøgd 9,5 meter og %-BYA = 32 %.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 8,
      gjelderHovedformaal: { kode: '1', beskrivelse: 'Bebyggelse og anlegg' },
      fellesForHovedformaal: false,
      feltkode: ['o_OT1'],
      maxHoydeMeter: 9.5,
      maxEtasjer: 2,
      utnyttingBYA: 32,
      takform: 'pulttak',
    },
    {
      identifikasjon: {
        lokalId: 'formaal_samferdsel',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 4',
      overskrift: 'Samferdselsanlegg og hamnepromenade',
      tekst: {
        tekstInnhold:
          'Køyrevegane o_KV1, o_KV2 og o_KV3 skal byggjast etter kommunal vegnormal med fortau og belysning. Hamnepromenaden o_TO1 skal opparbeidast som bilfritt byrom med granittdekke, benkar og treplanting.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 9,
      gjelderHovedformaal: { kode: '2', beskrivelse: 'Samferdselsanlegg og teknisk infrastruktur' },
      fellesForHovedformaal: true,
      feltkode: ['o_KV1', 'o_KV2', 'o_KV3', 'o_TO1'],
    },
    {
      identifikasjon: {
        lokalId: 'formaal_park',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 5',
      overskrift: 'Offentleg park (o_GP1) og småbåthamn (f_SH1)',
      tekst: {
        tekstInnhold:
          'o_GP1 skal opparbeidast som offentleg sjøpark med grøntområde, leikeapparat og gangsti ned til sjøen. f_SH1 er felles småbåthamn med flytebrygger.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 10,
      gjelderHovedformaal: { kode: '3', beskrivelse: 'Grønnstruktur' },
      fellesForHovedformaal: false,
      feltkode: ['o_GP1', 'f_SH1'],
    },
  ],
  hensynsbestemmelse: [
    {
      identifikasjon: {
        lokalId: 'hensyn_h320',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 6.1',
      overskrift: 'Faresone flaum og stormflo (H320_1)',
      tekst: {
        tekstInnhold:
          'Innanfor faresone H320_1 skal underkant av berande golv i nye bygg med varig opphald liggje minimum på kote +3,2 meter (NN2000) for å sikre mot stormflo og bølgjepåslag.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 11,
      hensynskategori: { kode: '3', beskrivelse: 'Faresone' },
      feltkode: ['H320_1'],
    },
    {
      identifikasjon: {
        lokalId: 'hensyn_h220',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 6.2',
      overskrift: 'Støysone gul sone (H220_1)',
      tekst: {
        tekstInnhold:
          'Bustader innanfor gul støysone H220_1 skal sikrast stille side og tilfredsstillande innandørs støynivå i samsvar med T-1442/2021.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 12,
      hensynskategori: { kode: '2', beskrivelse: 'Støysone' },
      feltkode: ['H220_1'],
    },
  ],
  omraadebestemmelse: [],
  rekkefoelgebestemmelse: [
    {
      identifikasjon: {
        lokalId: 'rekkefoelge_1',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-01T10:00:00Z',
      nummerering: '§ 7.1',
      overskrift: 'Før bruksløyve for bustader i B/K1 og BB1',
      tekst: {
        tekstInnhold:
          'Før det kan gjevast bruksløyve for nye bustader innanfor B/K1 og BB1, skal hamnepromenaden o_TO1, sjøparken o_GP1 og krysset mot o_KV1 vere ferdig opparbeidde.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 13,
      rekkefoelgeangivelse: { kode: 'foerBrukstillatelse', beskrivelse: 'Før brukstillatelse' },
      feltkode: ['B/K1', 'BB1', 'o_TO1', 'o_GP1'],
    },
  ],
};

const FJELLHEIMEN_SOSI = `.HODE
..TEGNSETT UTF-8
..TRANSPAR
...KOORDSYS 22
...ORIGO-NØ 6904500 352000
...ENHET 1.0
..PLANID 1520202502
..PLANNAVN "Fjellheimen Bustad- og Idrettsområde"
..KOMM 1520
..PLANTYPE 34
..LOVREF 6
.KURVE 1:
..NØ
10 10
10 250
220 250
220 10
10 10
.FLATE 1:
..OBJTYPE RpOmråde
..PLANID 1520202502
..REF 1
.KURVE 2:
..NØ
25 25
25 110
105 110
105 25
25 25
.FLATE 2:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 1111
..FELTNAVN BFS1
..BYGGEHØYDE 8.5
..UTNYTTINGSGRAD 30
..REF 2
.KURVE 3:
..NØ
115 25
115 110
195 110
195 25
115 25
.FLATE 3:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 1112
..FELTNAVN BKS2
..BYGGEHØYDE 10.5
..UTNYTTINGSGRAD 40
..REF 3
.KURVE 4:
..NØ
25 125
25 230
125 230
125 125
25 125
.FLATE 4:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 1400
..FELTNAVN o_ID1
..EIERFORM 1
..BYGGEHØYDE 12.0
..UTNYTTINGSGRAD 38
..REF 4
.KURVE 5:
..NØ
135 125
135 230
205 230
205 125
135 125
.FLATE 5:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 3020
..FELTNAVN o_GN1
..EIERFORM 1
..REF 5
.KURVE 6:
..NØ
10 111
10 124
220 124
220 111
10 111
.FLATE 6:
..OBJTYPE RpArealformålOmråde
..RPAREALFORMÅL 2011
..FELTNAVN o_KV1
..EIERFORM 1
..REF 6
.KURVE 7:
..NØ
160 130
160 225
208 225
208 130
160 130
.FLATE 7:
..OBJTYPE RpHensynSone
..HENSYNSSONE H310
..FELTNAVN H310_1
..BESKRIVELSE "Faresone skred langs fjellfot"
..REF 7
! --- FKB Høydekurver (kote +45 m i dalbotn til +90 m opp fjellsida ved H310_1) ---
.KURVE 101:
..OBJTYPE Høydekurve
..HØYDE 45.0
..NØ
8 0
14 70
20 140
25 205
29 260
.KURVE 102:
..OBJTYPE Høydekurve
..HØYDE 48.0
..NØ
32 0
38 70
44 140
50 205
55 260
.KURVE 103:
..OBJTYPE Høydekurve
..HØYDE 50.0
..NØ
49 0
55 70
61 140
67 205
72 260
.KURVE 104:
..OBJTYPE Høydekurve
..HØYDE 53.0
..NØ
74 0
80 70
86 140
92 205
98 260
.KURVE 105:
..OBJTYPE Høydekurve
..HØYDE 55.0
..NØ
90 0
96 70
102 140
108 205
114 260
.KURVE 106:
..OBJTYPE Høydekurve
..HØYDE 60.0
..NØ
120 0
125 70
131 140
136 205
141 260
.KURVE 107:
..OBJTYPE Høydekurve
..HØYDE 65.0
..NØ
142 0
147 70
152 140
156 205
160 260
.KURVE 108:
..OBJTYPE Høydekurve
..HØYDE 70.0
..NØ
160 0
164 70
168 140
172 205
175 260
.KURVE 109:
..OBJTYPE Høydekurve
..HØYDE 75.0
..NØ
176 0
180 70
184 140
188 205
190 260
.KURVE 110:
..OBJTYPE Høydekurve
..HØYDE 80.0
..NØ
191 0
194 70
198 140
201 205
204 260
.KURVE 111:
..OBJTYPE Høydekurve
..HØYDE 85.0
..NØ
205 0
208 70
212 140
215 205
218 260
.KURVE 112:
..OBJTYPE Høydekurve
..HØYDE 90.0
..NØ
218 0
221 70
225 140
228 205
232 260
.PUNKT 201:
..OBJTYPE Terrengpunkt
..NØH
185 180 77.5
.SLUTT`;

const FJELLHEIMEN_BESTEMMELSER: Reguleringsplanbestemmelser = {
  identifikasjon: {
    lokalId: 'pb_1520202502',
    navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
    versjonId: '5.0',
  },
  oppdateringsdato: '2026-12-03T09:30:00Z',
  nasjonalArealplanId: {
    kommunenummer: { kode: '1520', beskrivelse: 'Ørsta kommune' },
    landkode: 'NO',
    planid: '1520202502',
  },
  plantype: { kode: '34', beskrivelse: 'Detaljregulering' },
  plannavn: 'Fjellheimen Bustad- og Idrettsområde',
  lovreferanse: { kode: '6', beskrivelse: 'Plan- og bygningsloven 2008' },
  juridiskDokument: [],
  kravOmDetaljregulering: [],
  planhensikt: {
    identifikasjon: {
      lokalId: 'hensikt_1520202502',
      navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
    },
    oppdateringsdato: '2026-12-03T09:30:00Z',
    nummerering: '§ 1',
    overskrift: 'Føremålet med planen',
    tekst: {
      tekstInnhold:
        'Planen legg til rette for nye bustadfelt med einebustader og rekkehus, samt ein ny flerbrukshall og grøntdrag mot fjellsida.',
      tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
    },
    sorteringsrekkefoelge: 1,
  },
  fellesbestemmelse: [
    {
      identifikasjon: {
        lokalId: 'felles_fjell_1',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-03T09:30:00Z',
      nummerering: '§ 2',
      overskrift: 'Terrengtilpassing og vegetasjon',
      tekst: {
        tekstInnhold: 'Skjeringar og fyllingar over 1,5 meter skal mørast med naturstein eller plantast til.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 2,
    },
  ],
  formaalsbestemmelse: [
    {
      identifikasjon: {
        lokalId: 'formaal_bfs1',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-03T09:30:00Z',
      nummerering: '§ 3.1',
      overskrift: 'Frittliggjande småhusbebyggelse (BFS1)',
      tekst: {
        tekstInnhold: 'Det kan oppførast frittliggjande einebustader med maks mønehøgd 8,5 m og %-BYA = 30 %.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 3,
      gjelderHovedformaal: { kode: '1', beskrivelse: 'Bebyggelse og anlegg' },
      fellesForHovedformaal: false,
      feltkode: ['BFS1'],
      maxHoydeMeter: 8.5,
      maxEtasjer: 2,
      utnyttingBYA: 30,
      takform: 'saltak',
    },
    {
      identifikasjon: {
        lokalId: 'formaal_bks2',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-03T09:30:00Z',
      nummerering: '§ 3.2',
      overskrift: 'Konsentrert småhusbebyggelse (BKS2)',
      tekst: {
        tekstInnhold: 'Rekkehus og tomannsbustader med maks mønehøgd 10,5 m og %-BYA = 40 %.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 4,
      gjelderHovedformaal: { kode: '1', beskrivelse: 'Bebyggelse og anlegg' },
      fellesForHovedformaal: false,
      feltkode: ['BKS2'],
      maxHoydeMeter: 10.5,
      maxEtasjer: 3,
      utnyttingBYA: 40,
      takform: 'saltak',
    },
    {
      identifikasjon: {
        lokalId: 'formaal_id1',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-03T09:30:00Z',
      nummerering: '§ 3.3',
      overskrift: 'Idrettsanlegg / Flerbrukshall (o_ID1)',
      tekst: {
        tekstInnhold: 'Innanfor o_ID1 skal det førast opp idrettshall med maks byggehøgd 12,0 m og %-BYA = 38 %.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 5,
      gjelderHovedformaal: { kode: '1', beskrivelse: 'Bebyggelse og anlegg' },
      fellesForHovedformaal: false,
      feltkode: ['o_ID1'],
      maxHoydeMeter: 12.0,
      maxEtasjer: 2,
      utnyttingBYA: 38,
      takform: 'flatt',
    },
  ],
  hensynsbestemmelse: [
    {
      identifikasjon: {
        lokalId: 'hensyn_h310',
        navnerom: 'https://data.geonorge.no/kommune/1520/planbestemmelser',
      },
      oppdateringsdato: '2026-12-03T09:30:00Z',
      nummerering: '§ 4.1',
      overskrift: 'Faresone skred (H310_1)',
      tekst: {
        tekstInnhold: 'Bygging er ikkje tillate innanfor skredfaresone H310_1 utan sikringstiltak.',
        tekstFormat: { kode: 'markdown', beskrivelse: 'Markdown' },
      },
      sorteringsrekkefoelge: 6,
      hensynskategori: { kode: '3', beskrivelse: 'Faresone' },
      feltkode: ['H310_1'],
    },
  ],
  omraadebestemmelse: [],
  rekkefoelgebestemmelse: [],
};

export const SAMPLE_PLANS: SamplePlanBundle[] = [
  {
    id: 'vikane',
    title: 'Vikane Sjøfront',
    municipality: 'Ørsta kommune (1520)',
    planId: '1520202404',
    subtitle: 'Detaljregulering med hamnepromenade, sentrumsformål og flaumsone',
    sosiText: VIKANE_SOSI,
    bestemmelser: VIKANE_BESTEMMELSER,
  },
  {
    id: 'fjellheimen',
    title: 'Fjellheimen Bustad- og Idrettsområde',
    municipality: 'Ørsta kommune (1520)',
    planId: '1520202502',
    subtitle: 'Småhusfelt, idrettshall, grøntdrag og skredfaresone H310',
    sosiText: FJELLHEIMEN_SOSI,
    bestemmelser: FJELLHEIMEN_BESTEMMELSER,
  },
];
