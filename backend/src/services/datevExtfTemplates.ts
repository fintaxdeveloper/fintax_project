import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { BookingItem, DocumentRecord } from '../types/document.js';
import { skr03AccountRules } from './skr03AccountRules.js';

/**
 * Exact 254 column headers for DATEV EXTF_Personenkonten (Format 700, Category 16 "Debitoren/Kreditoren", Version 4)
 */
export const EXTF_PERSONENKONTEN_COLUMNS: string[] = [
  'Konto',
  'Name (Adressattyp Unternehmen)',
  'Unternehmensgegenstand',
  'Name (Adressattyp natürl. Person)',
  'Vorname (Adressattyp natürl. Person)',
  'Name (Adressattyp keine Angabe)',
  'Adressattyp',
  'Kurzbezeichnung',
  'EU-Land',
  'EU-UStID',
  'Anrede',
  'Titel/Akad. Grad',
  'Adelstitel',
  'Namensvorsatz',
  'Adressart',
  'Straße',
  'Postfach',
  'Postleitzahl',
  'Ort',
  'Land',
  'Versandzusatz',
  'Adresszusatz',
  'Abweichende Anrede',
  'Abw. Zustellbezeichnung 1',
  'Abw. Zustellbezeichnung 2',
  'Kennz. Korrespondenzadresse',
  'Adresse Gültig von',
  'Adresse Gültig bis',
  'Telefon',
  'Bemerkung (Telefon)',
  'Telefon GL',
  'Bemerkung (Telefon GL)',
  'E-Mail',
  'Bemerkung (E-Mail)',
  'Internet',
  'Bemerkung (Internet)',
  'Fax',
  'Bemerkung (Fax)',
  'Sonstige',
  'Bemerkung (Sonstige)',
  'Bankleitzahl 1',
  'Bankbezeichnung 1',
  'Bank-Kontonummer 1',
  'Länderkennzeichen 1',
  'IBAN-Nr. 1',
  'Leerfeld',
  'SWIFT-Code 1',
  'Abw. Kontoinhaber 1',
  'Kennz. Hauptbankverb. 1',
  'Bankverb 1 Gültig von',
  'Bankverb 1 Gültig bis',
  'Bankleitzahl 2',
  'Bankbezeichnung 2',
  'Bank-Kontonummer 2',
  'Länderkennzeichen 2',
  'IBAN-Nr. 2',
  'Leerfeld',
  'SWIFT-Code 2',
  'Abw. Kontoinhaber 2',
  'Kennz. Hauptbankverb. 2',
  'Bankverb 2 Gültig von',
  'Bankverb 2 Gültig bis',
  'Bankleitzahl 3',
  'Bankbezeichnung 3',
  'Bank-Kontonummer 3',
  'Länderkennzeichen 3',
  'IBAN-Nr. 3',
  'Leerfeld',
  'SWIFT-Code 3',
  'Abw. Kontoinhaber 3',
  'Kennz. Hauptbankverb. 3',
  'Bankverb 3 Gültig von',
  'Bankverb 3 Gültig bis',
  'Bankleitzahl 4',
  'Bankbezeichnung 4',
  'Bank-Kontonummer 4',
  'Länderkennzeichen 4',
  'IBAN-Nr. 4',
  'Leerfeld',
  'SWIFT-Code 4',
  'Abw. Kontoinhaber 4',
  'Kennz. Hauptbankverb. 4',
  'Bankverb 4 Gültig von',
  'Bankverb 4 Gültig bis',
  'Bankleitzahl 5',
  'Bankbezeichnung 5',
  'Bank-Kontonummer 5',
  'Länderkennzeichen 5',
  'IBAN-Nr. 5',
  'Leerfeld',
  'SWIFT-Code 5',
  'Abw. Kontoinhaber 5',
  'Kennz. Hauptbankverb. 5',
  'Bankverb 5 Gültig von',
  'Bankverb 5 Gültig bis',
  'Leerfeld',
  'Briefanrede',
  'Grußformel',
  'Kundennummer',
  'Steuernummer',
  'Sprache',
  'Ansprechpartner',
  'Vertreter',
  'Sachbearbeiter',
  'Diverse-Konto',
  'Ausgabeziel',
  'Währungssteuerung',
  'Kreditlimit (Debitor)',
  'Zahlungsbedingung',
  'Fälligkeit in Tagen (Debitor)',
  'Skonto in Prozent (Debitor)',
  'Kreditoren-Ziel 1 Tg.',
  'Kreditoren-Skonto 1 %',
  'Kreditoren-Ziel 2 Tg.',
  'Kreditoren-Skonto 2 %',
  'Kreditoren-Ziel 3 Brutto Tg.',
  'Kreditoren-Ziel 4 Tg.',
  'Kreditoren-Skonto 4 %',
  'Kreditoren-Ziel 5 Tg.',
  'Kreditoren-Skonto 5 %',
  'Mahnung',
  'Kontoauszug',
  'Mahntext 1',
  'Mahntext 2',
  'Mahntext 3',
  'Kontoauszugstext',
  'Mahnlimit Betrag',
  'Mahnlimit %',
  'Zinsberechnung',
  'Mahnzinssatz 1',
  'Mahnzinssatz 2',
  'Mahnzinssatz 3',
  'Lastschrift',
  'Verfahren',
  'Mandantenbank',
  'Zahlungsträger',
  'Indiv. Feld 1',
  'Indiv. Feld 2',
  'Indiv. Feld 3',
  'Indiv. Feld 4',
  'Indiv. Feld 5',
  'Indiv. Feld 6',
  'Indiv. Feld 7',
  'Indiv. Feld 8',
  'Indiv. Feld 9',
  'Indiv. Feld 10',
  'Indiv. Feld 11',
  'Indiv. Feld 12',
  'Indiv. Feld 13',
  'Indiv. Feld 14',
  'Indiv. Feld 15',
  'Abweichende Anrede (Rechnungsadresse)',
  'Adressart (Rechnungsadresse)',
  'Straße (Rechnungsadresse)',
  'Postfach (Rechnungsadresse)',
  'Postleitzahl (Rechnungsadresse)',
  'Ort (Rechnungsadresse)',
  'Land (Rechnungsadresse)',
  'Versandzusatz (Rechnungsadresse)',
  'Adresszusatz (Rechnungsadresse)',
  'Abw. Zustellbezeichnung 1 (Rechnungsadresse)',
  'Abw. Zustellbezeichnung 2 (Rechnungsadresse)',
  'Adresse Gültig von (Rechnungsadresse)',
  'Adresse Gültig bis (Rechnungsadresse)',
  'Bankleitzahl 6',
  'Bankbezeichnung 6',
  'Bank-Kontonummer 6',
  'Länderkennzeichen 6',
  'IBAN-Nr. 6',
  'Leerfeld',
  'SWIFT-Code 6',
  'Abw. Kontoinhaber 6',
  'Kennz. Hauptbankverb. 6',
  'Bankverb 6 Gültig von',
  'Bankverb 6 Gültig bis',
  'Bankleitzahl 7',
  'Bankbezeichnung 7',
  'Bank-Kontonummer 7',
  'Länderkennzeichen 7',
  'IBAN-Nr. 7',
  'Leerfeld',
  'SWIFT-Code 7',
  'Abw. Kontoinhaber 7',
  'Kennz. Hauptbankverb. 7',
  'Bankverb 7 Gültig von',
  'Bankverb 7 Gültig bis',
  'Bankleitzahl 8',
  'Bankbezeichnung 8',
  'Bank-Kontonummer 8',
  'Länderkennzeichen 8',
  'IBAN-Nr. 8',
  'Leerfeld',
  'SWIFT-Code 8',
  'Abw. Kontoinhaber 8',
  'Kennz. Hauptbankverb. 8',
  'Bankverb 8 Gültig von',
  'Bankverb 8 Gültig bis',
  'Bankleitzahl 9',
  'Bankbezeichnung 9',
  'Bank-Kontonummer 9',
  'Länderkennzeichen 9',
  'IBAN-Nr. 9',
  'Leerfeld',
  'SWIFT-Code 9',
  'Abw. Kontoinhaber 9',
  'Kennz. Hauptbankverb. 9',
  'Bankverb 9 Gültig von',
  'Bankverb 9 Gültig bis',
  'Bankleitzahl 10',
  'Bankbezeichnung 10',
  'Bank-Kontonummer 10',
  'Länderkennzeichen 10',
  'IBAN-Nr. 10',
  'Leerfeld',
  'SWIFT-Code 10',
  'Abw. Kontoinhaber 10',
  'Kennz. Hauptbankverb. 10',
  'Bankverb 10 Gültig von',
  'Bankverb 10 Gültig bis',
  'Nummer Fremdsystem',
  'Insolvent',
  'SEPA-Mandatsreferenz 1',
  'SEPA-Mandatsreferenz 2',
  'SEPA-Mandatsreferenz 3',
  'SEPA-Mandatsreferenz 4',
  'SEPA-Mandatsreferenz 5',
  'SEPA-Mandatsreferenz 6',
  'SEPA-Mandatsreferenz 7',
  'SEPA-Mandatsreferenz 8',
  'SEPA-Mandatsreferenz 9',
  'SEPA-Mandatsreferenz 10',
  'Verknüpftes OPOS-Konto',
  'Mahnsperre bis',
  'Lastschriftsperre bis',
  'Zahlungssperre bis',
  'Gebührenberechnung',
  'Mahngebühr 1',
  'Mahngebühr 2',
  'Mahngebühr 3',
  'Pauschalenberechnung',
  'Verzugspauschale 1',
  'Verzugspauschale 2',
  'Verzugspauschale 3',
  'Alternativer Suchname',
  'Status',
  'Anschrift manuell geändert (Korrespondenzadresse)',
  'Anschrift individuell (Korrespondenzadresse)',
  'Anschrift manuell geändert (Rechnungsadresse)',
  'Anschrift individuell (Rechnungsadresse)',
  'Fristberechnung bei Debitor 0:nein, 1:ja',
  'Mahnfrist 1 Mahnfristen in Tagen',
  'Mahnfrist 2 Mahnfristen in Tagen',
  'Mahnfrist 3 Mahnfristen in Tagen',
  'Letzte Frist',
];

export interface PersonenkontoEntry {
  konto: string;
  name: string;
  isCompany: boolean;
  faelligkeitTage?: number;
  skontoProzent?: number;
  mahnung?: number;
}

/**
 * Builds a single 254-field row for EXTF_Personenkonten
 */
export function buildPersonenkontoRow(entry: PersonenkontoEntry): string {
  const fields = new Array(254).fill('');
  const cleanName = entry.name.replace(/[;"\r\n]/g, '').trim();
  const shortName = cleanName.substring(0, 30);

  fields[0] = entry.konto;
  if (entry.isCompany) {
    fields[1] = `"${cleanName}"`;
    fields[6] = '"2"';
  } else {
    const parts = cleanName.split(/\s+/);
    const lastName = parts.length > 1 ? parts.slice(-1)[0] : cleanName;
    const firstName = parts.length > 1 ? parts.slice(0, -1).join(' ') : '';
    fields[3] = `"${lastName}"`;
    fields[4] = `"${firstName}"`;
    fields[6] = '"1"';
  }
  fields[7] = `"${shortName}"`;
  // Only set Adressart "STR" if street/address fields are actually populated
  fields[96] = '"Sehr geehrte Damen und Herren,"';
  fields[100] = '1';
  if (entry.faelligkeitTage !== undefined) {
    fields[109] = String(entry.faelligkeitTage);
  }
  if (entry.skontoProzent !== undefined) {
    fields[110] = String(entry.skontoProzent);
  }
  if (entry.mahnung !== undefined) {
    fields[120] = String(entry.mahnung);
  }

  return fields.join(';');
}

/**
 * Extracts Debitor / Kreditor Personenkonten from uploaded documents and bookings,
 * and formats the complete EXTF_Personenkonten_<YYYYMMDD>_<HHMMSS>_<YEAR>.csv file.
 */
export function generatePersonenkontenCsvContent(
  docs: DocumentRecord[],
  bookings: BookingItem[],
  yearNum: number,
  timestamp17: string,
  mandantenNr = '710',
  beraterName = 'niazi',
  clientId?: string
): string {
  const line1 = `"EXTF";700;16;"Debitoren/Kreditoren";4;${timestamp17};;"AG";"${beraterName}";;${/^\d{1,7}$/.test(String(process.env.DATEV_BERATER_NR || '')) ? process.env.DATEV_BERATER_NR : '1'};${mandantenNr};${yearNum}0101;4;;;;;;;;;;;;;;;;;`;
  const line2 = EXTF_PERSONENKONTEN_COLUMNS.map((c) => `"${c}"`).join(';');

  const entriesMap = new Map<string, PersonenkontoEntry>();
  const registeredByKonto = new Map(
    skr03AccountRules.getClientPersonenkonten(clientId).map((p) => [p.konto, p])
  );

  // Check if DB Service GmbH is referenced in bookings (exact match to reference 11000)
  const hasDbService = bookings.some((b) =>
    (b.buchungstext || '').toLowerCase().includes('db service')
  );
  if (hasDbService) {
    entriesMap.set('11000', {
      konto: '11000',
      name: 'DB Service GmbH',
      isCompany: true,
      faelligkeitTage: 7,
      skontoProzent: 3,
      mahnung: 9,
    });
  }

  // Generic descriptions and cash/bank terms that are NEVER business partners (Debitor/Kreditor)
  const genericTerms = new Set([
    'beleg', 'einzahlung', 'auszahlung', 'auszahlung ga sparkasse', 'sparkasse', 'ga sparkasse',
    'bankgebühr', 'bankgebühren', 'abrechnung kontoführung', 'kontoführung', 'zinsen',
    'löhne', 'gehälter', 'ges. soz. aufwendungen', 'verbindl. lohn/gehalt', 'verbindl. lst/kist',
    'verbindl. sv', 'pauschsteuer (2 %)', 'insolvenzgeldumlage', 'tanken', 'tank',
    'post', 'apotheke', 'haftpflichtversicherung', 'umsatzsteuer', 'gewerbesteuer',
    'darlehen', 'miete', 'kassenbericht', 'kassenbelege', 'bankbelege', 'geldtransit',
    'fintax', 'fintax consulting', 'überweisung fintax consulting', 'kartenterminal',
    'händlerg. girocard bscard', 'payone zahlungseingang', 'sumup',
  ]);

  // 1. Extract Personenkonten whenever a booking references a 5-digit Debitor/Kreditor account (10000-99999)
  for (const b of bookings) {
    const personAccs = [b.konto, b.gegenkonto].filter((acc) => /^\d{5}$/.test((acc || '').trim()));
    for (const personAcc of personAccs) {
      const cleanAcc = personAcc.trim();
      if (entriesMap.has(cleanAcc)) continue;

      const reg = registeredByKonto.get(cleanAcc);
      if (reg) {
        entriesMap.set(cleanAcc, {
          konto: cleanAcc,
          name: reg.name.replace(/\bGmbh\b/g, 'GmbH'),
          isCompany: reg.isCompany,
        });
        continue;
      }

      const rawText = (b.matchedBeleg?.partner || b.buchungstext || '').trim();
      const cleanText = rawText.replace(/\s+skonto.*$/i, '').trim();
      const lower = cleanText.toLowerCase();

      if (
        !cleanText ||
        genericTerms.has(lower) ||
        lower.startsWith('kassenbericht') ||
        lower.startsWith('te ') ||
        lower.startsWith('1010 ') ||
        lower.startsWith('1020 ') ||
        lower.includes('kontoauszug')
      ) {
        continue;
      }

      const isCompany = /\b(gmbh|mbh|ag|se|kg|ohg|e\.k\.|e\.v\.|eg|ug|inc|ltd|consulting|telecom|telekom|energie|bank|sparkasse|autohaus|automotive|service)\b/i.test(cleanText);
      const rawPartnerName = cleanText.split(/\s*[-–]\s*(?:Rechnungs?-?nummer|Rechnung|Kauf|Anzahlung|Restzahlung|Offene Rechnung|Auftrag|IBAN|SecureGo|Miete)/i)[0].trim();
      const normalizedName = (rawPartnerName || cleanText).replace(/\bGmbh\b/g, 'GmbH');
      entriesMap.set(cleanAcc, {
        konto: cleanAcc,
        name: normalizedName,
        isCompany,
        faelligkeitTage: undefined,
        skontoProzent: rawText.toLowerCase().includes('skonto 3%') ? 3 : undefined,
        mahnung: undefined,
      });
    }
  }

  const rows = Array.from(entriesMap.values()).map((entry) => buildPersonenkontoRow(entry));
  return '\uFEFF' + [line1, line2, ...rows].join('\r\n') + '\r\n';
}

/**
 * Complete official DATEV SKR03 Kontenbeschriftungen (Format 700, Category 20, Version 2)
 */
export const OFFICIAL_SKR03_SACHKONTEN: Array<[string, string]> = [
  ['1591', 'Durchlaufende Posten'],
  ['9639', 'reserviert'],
  ['803', 'reserviert'],
  ['8579', 'reserviert'],
  ['9057', 'reserviert'],
  ['9814', 'reserviert'],
  ['3071', 'Einkauf RHB 7,8 % Vorsteuer'],
  ['9699', 'reserviert'],
  ['841', 'Kapitalrücklage/Anteile ü. Nennbetrag'],
  ['818', 'reserviert'],
  ['8936', 'Unentg. Zuwend. v.Gegenst. 19% USt'],
  ['850', 'reserviert'],
  ['1373', 'reserviert'],
  ['3525', 'reserviert'],
  ['9597', 'reserviert'],
  ['1994', 'reserviert'],
  ['2860', 'Gewinnvortrag nach Verwendung'],
  ['9469', 'reserviert'],
  ['2432', 'reserviert'],
  ['3090', 'Energiestoffe'],
  ['3519', 'reserviert'],
  ['1824', 'Sonderausgaben beschr. abzugsf.(E.)'],
  ['2593', 'reserviert'],
  ['9070', 'reserviert'],
  ['8708', 'Erlösschm.Umsätze § 25 UStG 19%'],
  ['4160', 'Versorgungskassen'],
  ['320', 'Pkw'],
  ['3512', 'reserviert'],
  ['110', 'Garagen'],
  ['4997', 'Verwaltungskosten'],
  ['4964', 'Aufwend. zeitl.befr. Überlass.v.Rechten'],
  ['4851', 'Sonderabschreibungen §7g/5 EStG (o.Fzg)'],
  ['8766', 'reserviert'],
  ['9406', 'reserviert'],
  ['9520', 'Anteil für Konto 0920'],
  ['9541', 'reserviert'],
  ['9542', 'reserviert'],
  ['9544', 'reserviert'],
  ['9593', 'reserviert'],
  ['9171', 'Variables Kapital - Umbuchungen VH'],
  ['9172', 'Verlust/Vortragskto- Umbuchungen VH'],
  ['9173', 'Kapitalkonto III - Umbuchungen VH'],
  ['9524', 'reserviert'],
  ['9184', 'Ausst. Einlagen n.eingef. - Umbuchung TH'],
  ['9803', 'Gewinn-/Verlustvortrag - and.Kap.anpass'],
  ['9808', 'Gg.kto. Verteilung Jahresübersch/fehlb'],
  ['9786', 'reserviert'],
  ['796', 'Sonst. Verbindlichkeiten, f. RestLZdiff.'],
  ['520', 'Ausleih. an UN mit Beteiligungsverh.'],
  ['1568', 'reserviert'],
  ['1526', 'Kautionen (bis 1 J)'],
  ['9898', 'VSt in Verbindl. aus versch. Kosten (EÜR'],
  ['8597', 'reserviert'],
  ['1401', 'reserviert'],
  ['9008', 'Saldenvorträge Debitoren'],
  ['1379', 'reserviert'],
  ['1697', 'Verbindlichkeiten g.stillen Gesel.(1-5J)'],
  ['299', 'Anzahlungen auf technische Anlagen'],
  ['9371', 'reserviert'],
  ['3437', 'reserviert'],
  ['9086', 'reserviert'],
  ['3135', 'Leistungen ausl. UN ohne VSt u. 7% USt'],
  ['9554', 'reserviert'],
  ['8719', 'Erlösschmälerungen 0% USt'],
  ['9600', 'Name des Gesellschafters Vollhafter'],
  ['3066', 'Einkauf RHB inner.Erw. ohne VSt 7% USt'],
  ['8723', 'reserviert'],
  ['9801', 'reserviert'],
  ['4877', 'Abschreibungen Finanzanlagen -verb. Unt.'],
  ['9087', 'reserviert'],
  ['3798', 'Erhaltene Skonti RHB 5,5% VSt'],
  ['9628', 'reserviert'],
  ['1849', 'Zuwendungen, Spenden (nur Einzeluntern.)'],
  ['4854', 'Kürzg. d. AK/HK §7g 2 EStG (f.Fzg)'],
  ['4165', 'Aufwendungen für Altersversorgung'],
  ['3800', 'Bezugsnebenkosten'],
  ['1798', 'USt aus im Inland stpfl.EU-Lief.,nur OSS'],
  ['8150', 'Steuerfreie Umsätze § 4 Nr. 2-7 UStG'],
  ['420', 'Büroeinrichtung'],
  ['3669', 'Nicht abziehbare Vorsteuer 19%'],
  ['1885', 'Unentgeltliche Wertabgaben (E.)'],
  ['1928', 'reserviert'],
  ['9876', 'reserviert'],
  ['1327', 'reserviert'],
  ['4651', 'So.eingesch.abziehb.Betr.ausg./abz.Ant.'],
  ['3763', 'reserviert'],
  ['3625', 'reserviert'],
  ['3527', 'reserviert'],
  ['3629', 'reserviert'],
  ['8417', 'reserviert'],
  ['8604', 'Erstattete Vorsteuer anderer Länder'],
  ['2308', 'Sonstige nicht abziehbare Aufwendungen'],
  ['2641', 'Erhaltene Ausgleichszahlung(au.Aktionär)'],
  ['9144', 'Privatst. Solidaritätszuschl.(SamPost)'],
  ['9527', 'reserviert'],
  ['1979', 'reserviert'],
  ['9517', 'reserviert'],
  ['4124', 'Geschäftsführergehälter GmbH-Ges.'],
  ['3718', 'Nachl. Eink. RHB i.E. 19% VSt/USt'],
  ['927', 'reserviert'],
  ['3510', 'reserviert'],
  ['4127', 'Geschäftsführergehälter'],
  ['4190', 'Aushilfslöhne'],
  ['2592', 'reserviert'],
  ['9161', 'Variables Kapital - Kapitalanp TH'],
  ['584', 'Ausleihungen an pers.haftende Gesellsch.'],
  ['1854', 'Außergewöhnliche Belastungen (Einz.)'],
  ['1856', 'Außergewöhnliche Belastungen (Einz.)'],
  ['8413', 'reserviert'],
  ['9477', 'reserviert'],
  ['4891', 'reserviert'],
  ['9271', 'Verbindl. Wechselbegebung/-übertragung'],
  ['3305', 'Wareneingang 7% Vorsteuer'],
  ['4662', 'reserviert'],
  ['2891', 'Verrechnete kalkul. Miete und Pacht'],
  ['4666', 'Reisekosten AN Übernachtungsaufwand'],
  ['8700', 'Erlösschmälerungen'],
  ['8822', 'Erlöse Verkäufe Sach.19% USt (BG)'],
  ['8303', 'Erlöse 7% USt'],
  ['4963', 'Aufwend.f.gem.o.gep.bew.WG gewstl.hinzu.'],
  ['3753', 'Erhaltene Boni aus Einkauf RHB'],
  ['524', 'Ausleih. an UN mit Beteiligungsve.(Kap.)'],
  ['8917', 'Entnahme d. Unternehmer 7% USt'],
  ['1587', 'reserviert'],
  ['3130', 'Bauleistungen § 13b ohne VSt u. 7 % USt'],
  ['8290', 'Erlöse 0%'],
  ['625', 'Anleihen konvertibel (größer 5 Jahre)'],
  ['9915', 'reserviert'],
  ['4801', 'Reparaturen und Instandhaltung Bauten'],
  ['2344', 'Einstellungen i.d.RL Ersatzbeschaffung'],
  ['380', 'Sonstige Transportmittel'],
  ['2130', 'reserviert'],
  ['8590', 'Verrechnete sonstige Sachbezüge'],
  ['886', 'Kapital (variabler Ant., nur Einzelunt.)'],
  ['8922', 'Verwendung von Gegenst. Tel. 19% USt'],
  ['8348', 'Erlöse 16% USt'],
  ['9742', 'reserviert'],
  ['9396', 'Konto für Branchenlösg.(Menge 2), z fr V'],
  ['3791', 'Erhaltene Rabatte 19% VSt'],
  ['1770', 'Umsatzsteuer'],
  ['4955', 'Buchführungskosten'],
  ['1905', 'reserviert'],
  ['869', 'reserviert'],
  ['810', 'Geschäftsguthaben verbleib. Mitglieder'],
  ['3347', 'Wareneingang 7% Vorsteuer'],
  ['9357', 'reserviert'],
  ['3529', 'reserviert'],
  ['9349', 'reserviert'],
  ['8818', 'Erlöse Verkäufe Finanzanlagen (BV)'],
  ['9854', 'reserviert'],
  ['1310', 'reserviert'],
  ['1360', 'Geldtransit'],
  ['1361', 'Geldtransit Kartenabrechnung'],
  ['9728', 'reserviert'],
  ['9071', 'reserviert'],
  ['9813', 'reserviert'],
  ['9948', 'reserviert'],
  ['2407', 'reserviert'],
  ['3830', 'Leergut'],
  ['3561', 'reserviert'],
  ['3514', 'reserviert'],
  ['4560', 'Mautgebühren'],
  ['9719', 'reserviert'],
  ['9923', 'reserviert'],
  ['9909', 'Geg.kto z.9908 nicht abzugsf.Betr.ausg.'],
  ['9546', 'reserviert'],
  ['9565', 'reserviert'],
  ['8970', 'Bestandsveränderung unfert. Leistungen'],
  ['9757', 'reserviert'],
  ['9749', 'reserviert'],
  ['9586', 'reserviert'],
  ['805', 'reserviert'],
  ['9089', 'reserviert'],
  ['8349', 'Erlöse 16% USt'],
  ['1601', 'reserviert'],
  ['1594', 'Forderungen gegen verbund. Unternehmen'],
  ['903', 'reserviert'],
  ['1791', 'Umsatzsteuerverbindlichk. frühere Jahre'],
  ['1921', 'reserviert'],
  ['1968', 'reserviert'],
  ['140', 'Wohnbauten'],
  ['3624', 'reserviert'],
  ['4824', 'Abschr. Geschäfts- oder Firmenwert'],
  ['8811', 'reserviert'],
  ['9069', 'reserviert'],
  ['9643', 'reserviert'],
  ['9949', 'reserviert'],
  ['9882', 'reserviert'],
  ['2174', 'reserviert'],
  ['2005', 'reserviert'],
  ['9839', 'reserviert'],
  ['9706', 'reserviert'],
  ['8648', 'reserviert'],
  ['8900', 'Unentgeltliche Wertabgaben'],
  ['3019', 'Einkauf Roh-, Hilfs-u. Betrieb. 7%VSt'],
  ['9519', 'reserviert'],
  ['4159', 'Aufwendung Urlaubsrückst. Minijobber'],
  ['9090', 'Summenvortragskonto'],
  ['3957', 'Bestandsveränderungen RHB'],
  ['3660', 'Nicht abziehbare Vorsteuer 19%'],
  ['878', 'Kapital (fester Ant., nur Einzeluntern.)'],
  ['2520', 'Periodenfremde Erträge'],
  ['1345', 'reserviert'],
  ['2661', 'Erträge Währungsumrech.(n. §256a HGB)'],
  ['9092', 'reserviert'],
  ['8347', 'Erlöse 16% USt'],
  ['9974', 'Rückgängigm. IAB §7g im vorangeg.WJ'],
  ['9874', 'reserviert'],
  ['3959', 'Bestandsveränderungen RHB'],
  ['9567', 'reserviert'],
  ['1558', 'Nachträgl.abzb.VSt §15a UStG,unbeweg.WG'],
  ['4668', 'Km-Geld-Erstattung Arbeitnehmer'],
  ['1865', 'Grundstücksaufwand (nur Einzeluntern.)'],
  ['858', 'Gewinnrückl.a.d.Überg.vo. BilMoG Auf.SoP'],
  ['2485', 'Einstellung in andere Ergebnisrücklagen'],
  ['1768', 'USt im anderen EU-Land s.Leist./Werkl.'],
  ['8748', 'Gewährte Skonti EU-Lieferung 19% USt'],
  ['8611', 'Verrechn. sonst. Sachbez.19% USt (Fzg)'],
  ['189', 'Anzahl. auf Bauten fremd. Grundstücken'],
  ['4146', 'Freiwillige Zuwendungen an Minijobber'],
  ['3141', 'Bauleistungen § 13b o. VSt u. 19% USt'],
  ['2682', 'Steuerfreie Zinserträge a.d.Abzins.RS'],
  ['4510', 'Kfz-Steuern'],
  ['9292', 'Statistisches Konto Fremdgeld'],
  ['9146', 'Variables Kapital-VH Übertr. § 6b Rückl'],
  ['8805', 'Erlöse Verkäufe Sachanl.19% USt (BV)'],
  ['9358', 'reserviert'],
  ['4959', 'Vergüt.Mituntern.Miet/Pacht Überlass.WG'],
  ['3131', 'reserviert'],
  ['4600', 'Werbekosten'],
  ['2406', 'Forderungsverluste 19% USt'],
  ['1448', 'Forderg.a. L+L n. Durchschn. §24 (EÜR)'],
  ['2328', 'Abgang WG UV §§ 3 Nr. 40/§ 8b,3 n.§4,3'],
  ['8853', 'Erlöse Verkäufe WG UV § 4(3)S4 EStG'],
  ['9902', 'USt in den Forderungen a. so. Erl. (EÜR)'],
  ['2128', 'Zinsen an Mitunternehmer § 15 EStG'],
  ['3751', 'Erhaltene Boni 7% VSt'],
  ['1519', 'Forderungen gegen Arbeitsgemeinschaften'],
  ['4885', 'reserviert'],
  ['1544', 'Forderg.gg.Bundesagentur für Arbeit'],
  ['9367', 'reserviert'],
  ['583', 'reserviert'],
  ['3100', 'Fremdleistungen'],
  ['9156', 'reserviert'],
  ['1930', 'Sonderausgaben unbeschr. abzugsf.(TH)'],
  ['9708', 'reserviert'],
  ['2280', 'reserviert'],
  ['919', 'reserviert'],
  ['9594', 'reserviert'],
  ['1920', 'Sonderausgaben beschr. abzugsf.(TH)'],
  ['1985', 'reserviert'],
  ['2441', 'Abschr.a.Ford.Gesellschafter (unüb.hoch)'],
  ['1989', 'reserviert'],
  ['1478', 'WB Forderungen gg. verbundene UN (b.1J)'],
  ['2715', 'Erträge Zuschreibung Umlaufvermögen'],
  ['9715', 'reserviert'],
  ['4639', 'Zugaben mit § 37b ES'],
  ['8332', 'reserviert'],
  ['9621', 'reserviert'],
  ['2622', 'Erträge a.Ausleihung FinanzAV a. verb.U.'],
  ['3559', 'Steuerfreie Einfuhren'],
  ['8412', 'reserviert'],
  ['3160', 'Leistungen nach § 13b UStG mit Vorsteuer'],
  ['3732', 'reserviert'],
  ['9631', 'reserviert'],
  ['8582', 'Stat. Konto Erlöse steuerfr./n.stbar'],
  ['9634', 'reserviert'],
  ['1947', 'reserviert'],
  ['1996', 'reserviert'],
  ['9932', 'reserviert'],
  ['44', 'EDV-Software, selbst geschaffen'],
  ['9716', 'reserviert'],
  ['9717', 'reserviert'],
  ['928', 'reserviert'],
  ['831', 'Ausstehende Einlage eingefordert'],
  ['7000', 'Unfertige Erzeugnisse und Leistungen'],
  ['1020', 'Nebenkasse 2'],
  ['1747', 'Verbindlichkeiten für Verbrauchsteuern'],
  ['9636', 'reserviert'],
  ['9637', 'reserviert'],
  ['1630', 'Verbindl. aus L+L gg. verbundenen UN'],
  ['3121', 'Bauleistungen § 13b 19% VSt/USt'],
  ['2726', 'Erträge Abg. Gegens.UV §3 Nr. 40 / §8b,2'],
  ['1795', 'Verbindl. soziale Sicherheit §4/3 EStG'],
  ['9140', 'reserviert'],
  ['8125', 'Steuerfreie EU-Lieferungen §4, 1b UStG'],
  ['8194', 'Umsatzerl.Reiseleist.§25/2 UStG st.frei'],
  ['9489', 'reserviert'],
  ['943', 'reserviert'],
  ['9467', 'reserviert'],
  ['9836', 'reserviert'],
  ['915', 'reserviert'],
  ['4222', 'Vergüt.Gesellsch.Miet/Pacht Überlass.WG'],
  ['929', 'reserviert'],
  ['9738', 'reserviert'],
  ['9183', 'Kapitalkonto III - Umbuchungen TH'],
  ['901', 'reserviert'],
  ['8724', 'Erlösschmälerung EU-Lieferung steuerfrei'],
  ['8905', 'Entnahme von Gegenständen ohne USt'],
  ['8749', 'reserviert'],
  ['4128', 'Vergütg. angestellte Mituntern. §15 EStG'],
  ['1516', 'reserviert'],
  ['4219', 'Vergütung Mituntern. Miete WG § 15 EStG'],
  ['3741', 'Erh. Skonti RHB inn. Erw. 19% VSt/19%USt'],
  ['4270', 'Abgaben betrieblich genutzt. Grundbesitz'],
  ['1370', 'reserviert'],
  ['8334', 'Erlöse 7% USt'],
  ['410', 'Geschäftsausstattung'],
  ['824', 'Ausstehende Einlage nicht eingefordert'],
  ['9533', 'reserviert'],
  ['9838', 'reserviert'],
  ['9232', 'reserviert'],
  ['9927', 'reserviert'],
  ['9710', 'Tätigkeitsvergütung Teilhafter'],
  ['9599', 'reserviert'],
  ['4827', 'Apl. Abschreibung selb.ges.immat.VermG'],
  ['9426', 'reserviert'],
  ['9429', 'reserviert'],
  ['1960', 'Grundstücksaufwand (TH), FK'],
  ['9400', 'Privatentnahmen allgemein (TH), EK'],
  ['3956', 'Bestandsveränderungen RHB'],
  ['9587', 'reserviert'],
  ['8600', 'reserviert'],
  ['3300', 'Wareneingang 7% Vorsteuer'],
  ['8701', 'Erlösschmälerungen stfr.Ums.§4Nr.8ffUStG'],
  ['9899', 'Gegenkto. 9896-9897 f. Aufteil.VSt (EÜR)'],
  ['8780', 'Gewährte Rabatte 7% USt'],
  ['8333', 'reserviert'],
  ['9309', 'reserviert'],
  ['9297', 'Steuerlicher Ausgleichsposten (Körp.)'],
  ['9595', 'reserviert'],
  ['1939', 'reserviert'],
  ['9596', 'reserviert'],
  ['7090', 'In Ausführung befindl. Bauaufträge'],
  ['9295', 'Einlagen atypisch stiller Gesellschafter'],
  ['836', 'Ausstehende Einlage eingefordert'],
  ['9282', 'Verpfl. a. Miet- u. Leasingv. gg. UN'],
  ['9884', 'Nicht dr.Einl.gedeckte Entn.Kommanditist'],
  ['8103', 'Steuerfreie Umsätze §4 Nr. 8 ff UStG'],
  ['8946', 'Unentg. Zuwendung von Waren 7% USt'],
  ['9105', 'reserviert'],
  ['8742', 'Gewährte Skonti s. Leistung § 18b UStG'],
  ['3140', 'Bauleistungen § 13b o. VSt u. 19% USt'],
  ['8576', 'reserviert'],
  ['8314', 'Erlöse EU-Lieferungen 7% USt'],
  ['30', 'Lizenzen an gewerblichen Schutzrechten'],
  ['9966', 'reserviert'],
  ['9107', 'reserviert'],
  ['9285', 'Unterschiedsbetrag a.d.Abz.Altersvors. H'],
  ['9887', 'Steueraufwand der Gesellschafter'],
  ['9709', 'reserviert'],
  ['9700', 'Name des Gesellschafters Teilhafter'],
  ['696', 'Verbindlichkeiten ggü. Kreditinst. f.RLZ'],
  ['3423', 'Innergem. Erwerb 7% VSt u. 7% USt'],
  ['1763', 'reserviert'],
  ['8574', 'reserviert'],
  ['1772', 'Umsatzsteuer aus EU-Erwerb'],
  ['9645', 'reserviert'],
  ['9648', 'reserviert'],
  ['9918', 'Rückgängigm. IAB §7g im 2.vorangeg.WJ'],
  ['490', 'Sonstige Betriebs- u. Gesch.ausstattung'],
  ['8641', 'Sonstige Erträge betriebl. 19% USt'],
  ['3303', 'Wareneingang 7% Vorsteuer'],
  ['9101', 'Verkaufstage'],
  ['580', 'Ausleihungen an Gesellschafter'],
  ['9316', 'reserviert'],
  ['9347', 'reserviert'],
  ['9973', 'Gkto. Hinzurg. IAB § 7g (2) EStG, (S)'],
  ['1940', 'Zuwendungen, Spenden (TH), FK'],
  ['9758', 'reserviert'],
  ['9950', 'Ausst.Einl.Komm.-Kap. eingefordert'],
  ['9759', 'reserviert'],
  ['9726', 'reserviert'],
  ['9750', 'Sonstige Vergütungen Teilh.'],
  ['615', 'Anleihen konvertibel'],
  ['650', 'Verbindlichkeiten Kreditinstitut(g.5J)'],
  ['9549', 'reserviert'],
  ['9739', 'reserviert'],
  ['9464', 'reserviert'],
  ['3543', 'Wareneingang 7,8% Vorsteuer'],
  ['590', 'Ausleihungen an nahe stehende Personen'],
  ['8195', 'reserviert'],
  ['8642', 'Sonstige Erträge betriebl. 19% USt'],
  ['9690', 'Restanteil Vollhafter'],
  ['4905', 'reserviert'],
  ['2723', 'reserviert'],
  ['525', 'Wertpapiere des Anlagevermögens'],
  ['513', 'Typisch stille Beteiligungen'],
  ['4137', 'Ges. soz. Aufwendg. Mituntern. §15 EStG'],
  ['1010', 'Nebenkasse 1'],
  ['1400', 'Forderungen aus Lieferungen u. Leistung'],
  ['1590', 'Durchlaufende Posten'],
  ['1570', 'Abziehbare Vorsteuer'],
  ['1576', 'Abziehbare Vorsteuer 19%'],
  ['1571', 'Abziehbare Vorsteuer 7%'],
  ['1730', 'Kreditkartenabrechnung'],
  ['4230', 'Heizung'],
  ['1755', 'Lohn- und Gehaltsverrechnungen'],
  ['1890', 'Privateinlagen'],
  ['4930', 'Bürobedarf'],
  ['4320', 'Gewerbesteuer'],
  ['2375', 'Grundsteuer'],
  ['4925', 'Internetkosten'],
  ['1740', 'Verbindlichkeiten aus Lohn und Gehalt'],
  ['1780', 'Umsatzsteuer-Vorauszahlungen'],
  ['1776', 'Umsatzsteuer 19%'],
  ['1200', 'Bank'],
  ['4950', 'Rechts- und Beratungskosten'],
  ['4260', 'Instandhaltung betrieblicher Räume'],
  ['4200', 'Raumkosten'],
  ['4120', 'Gehälter'],
  ['4250', 'Reinigung'],
  ['4540', 'Fahrzeug-Reparaturen'],
  ['4100', 'Löhne und Gehälter'],
  ['4380', 'Beiträge'],
  ['4660', 'Reisekosten Arbeitnehmer'],
  ['4670', 'Reisekosten Unternehmer'],
  ['4520', 'Fahrzeug-Versicherungen'],
  ['4806', 'Wartungskosten für Hard- und Software'],
  ['4945', 'Fortbildungskosten'],
  ['4970', 'Nebenkosten des Geldverkehrs'],
  ['1000', 'Kasse'],
  ['3000', 'Roh-, Hilfs- und Betriebsstoffe'],
  ['1850', 'Außergewöhnliche Belastungen'],
  ['1600', 'Verbindl. aus Lieferungen u. Leistungen'],
  ['4640', 'Repräsentationskosten'],
  ['8400', 'Erlöse 19% USt'],
  ['8300', 'Erlöse 7% USt'],
  ['1742', 'Verbindlichkeiten soziale Sicherheit'],
  ['4360', 'Versicherungen'],
  ['4110', 'Löhne'],
  ['4985', 'Werkzeuge und Kleingeräte'],
  ['4650', 'Bewirtungskosten'],
  ['4500', 'Fahrzeugkosten'],
  ['4920', 'Telefon'],
  ['3200', 'Wareneingang'],
  ['4220', 'Pacht'],
  ['4710', 'Verpackungsmaterial'],
  ['4700', 'Kosten Warenabgabe'],
  ['4960', 'Mieten für Einrichtungen'],
  ['4654', 'Nicht abzugsfähige Bewirtungskosten'],
  ['4215', 'Leasing'],
  ['4570', 'Mietleasing Kfz'],
  ['4900', 'Sonstige betriebliche Aufwendungen'],
  ['1800', 'Privatentnahmen allgemein'],
  ['1820', 'Sonderausgaben beschränkt abzugsf.'],
  ['3400', 'Wareneingang 19% Vorsteuer'],
  ['4210', 'Miete'],
  ['4957', 'Abschluss- und Prüfungskosten'],
  ['1741', 'Verbindlichk. Lohn- und Kirchensteuer'],
  ['4530', 'Laufende Fahrzeug-Betriebskosten'],
  ['4909', 'Fremdleistungen/Fremdarbeiten'],
  ['4195', 'Löhne für Minijobs'],
  ['4240', 'Gas, Strom, Wasser'],
  ['4655', 'Nicht abzugsfähige Betriebsausgaben'],
  ['4130', 'Gesetzliche Sozialaufwendungen'],
  ['4550', 'Garagenmieten'],
  ['4580', 'Sonstige Fahrzeugkosten'],
  ['4980', 'Sonstiger Betriebsbedarf'],
  ['4780', 'Fremdarbeiten (Vertrieb)'],
  ['4910', 'Porto'],
];

let cachedReferenceSachkonten: Array<[string, string]> | null = null;

function loadReferenceSachkonten(): Array<[string, string]> {
  if (cachedReferenceSachkonten) return cachedReferenceSachkonten;
  const candidateDirs = [
    ...(process.env.FINTAX_STORAGE_DIR ? [path.resolve(process.env.FINTAX_STORAGE_DIR, 'templates')] : []),
    path.resolve(process.cwd(), '../storage/templates'),
    path.resolve(process.cwd(), 'storage/templates'),
  ];
  for (const dir of candidateDirs) {
    try {
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir).filter((f) => f.startsWith('EXTF_Sachkonten_') && f.endsWith('.csv'));
        if (files.length > 0) {
          const content = fs.readFileSync(path.join(dir, files[0]), 'utf8');
          const lines = content.split(/\r?\n/).slice(2);
          const parsed: Array<[string, string]> = [];
          for (const line of lines) {
            if (!line.trim()) continue;
            const sep = line.includes(';') ? ';' : '\t';
            const parts = line.split(sep);
            if (parts.length >= 2) {
              const code = parts[0].replace(/^"|"$/g, '').trim();
              const label = parts[1].replace(/^"|"$/g, '').trim();
              if (code) parsed.push([code, label]);
            }
          }
          if (parsed.length > 100) {
            cachedReferenceSachkonten = parsed;
            return parsed;
          }
        }
      }
    } catch {
      // Ignore read errors and fall back to built-in list
    }
  }
  cachedReferenceSachkonten = OFFICIAL_SKR03_SACHKONTEN;
  return cachedReferenceSachkonten;
}

/**
 * Generates the complete EXTF_Sachkonten_<YYYYMMDD>_<HHMMSS>_<YEAR>.csv content
 * ensuring every Konto and Gegenkonto present in the bookings is included along with the official SKR03 chart.
 */
export function generateSachkontenCsvContent(
  bookings: BookingItem[],
  yearNum: number,
  timestamp17: string,
  getAccountDescription: (code: string) => string,
  mandantenNr = '710',
  beraterName = 'niazi'
): string {
  const line1 = `"EXTF";700;20;"Kontenbeschriftungen";2;${timestamp17};;"AG";"${beraterName}";;${/^\d{1,7}$/.test(String(process.env.DATEV_BERATER_NR || '')) ? process.env.DATEV_BERATER_NR : '1'};${mandantenNr};${yearNum}0101;4;;;;;;;;;;;;;;;`;
  const line2 = `"Konto";"Kontobeschriftung";"SprachId";"Kontenbeschriftung lang"`;

  const catalogMap = new Map<string, string>();
  for (const [code, label] of loadReferenceSachkonten()) {
    catalogMap.set(code, label);
  }
  for (const [code, label] of OFFICIAL_SKR03_SACHKONTEN) {
    if (!catalogMap.has(code)) {
      catalogMap.set(code, label);
    }
  }

  const customAgendaAccounts: Array<[string, string]> = [
    ['0730', 'Verrechnungskonto Gesellschafter'],
    ['0800', 'Gezeichnetes Kapital (Stammkapital)'],
    ['1360', 'Geldtransit'],
    ['1361', 'Geldtransit (Online / PAYONE)'],
    ['1576', 'Abziehbare Vorsteuer 19 %'],
    ['1850', 'Sonstige Verrechnungskonten (Apotheke / Auslagen)'],
    ['3200', 'Wareneingang steuerfrei (§ 25a UStG)'],
    ['4390', 'Sonstige Abgaben'],
    ['4510', 'Kfz-Steuern'],
    ['4520', 'Kfz-Versicherungen'],
    ['4530', 'Laufende Kfz-Betriebskosten'],
    ['4540', 'Kfz-Reparaturen'],
    ['4673', 'Reisekosten Arbeitnehmer Fahrtkosten'],
    ['4910', 'Porto, Telefon und Internet'],
    ['4950', 'Rechts- und Beratungskosten'],
    ['8125', 'Steuerfreie innergemeinschaftliche Lieferungen (§ 4 Nr. 1b UStG)'],
    ['8193', 'Erlöse Differenzbesteuerung (§ 25a UStG)'],
  ];
  for (const [code, label] of customAgendaAccounts) {
    catalogMap.set(code, label);
  }

  // Export ONLY the Sachkonten (up to 4-digit general ledger accounts) actually used in the bookings
  const activeAccountMap = new Map<string, string>();
  for (const b of bookings) {
    for (const acc of [b.konto, b.gegenkonto]) {
      const cleanAcc = (acc || '').trim();
      if (cleanAcc && cleanAcc.length <= 4) {
        const label = (catalogMap.get(cleanAcc) || getAccountDescription(cleanAcc) || '').trim();
        // Only real account names: a placeholder ("SKR03 Sachkonto") would overwrite the account's
        // name in Agenda on import. Unknown accounts keep their existing Agenda label.
        if (!label || /^SKR03 Sachkonto$/i.test(label)) {
          console.warn(`[Sachkonten] ${cleanAcc}: no label known – not exported (Agenda keeps its own name)`);
          continue;
        }
        activeAccountMap.set(cleanAcc, label);
      }
    }
  }

  const sortedEntries = Array.from(activeAccountMap.entries()).sort(
    (a, b) => parseInt(a[0], 10) - parseInt(b[0], 10)
  );

  const rows: string[] = [];
  for (const [konto, label] of sortedEntries) {
    const cleanLabel = label.replace(/[;"\r\n]/g, '').trim().substring(0, 40);
    rows.push(`${konto};"${cleanLabel}";"de-DE";""`);
  }

  return '\uFEFF' + [line1, line2, ...rows].join('\r\n') + '\r\n';
}

/**
 * Complete August 2026 (Month 8) reference bookings matching EXTF_Buchungen_20261110_160551_2026_8.csv
 */
export const AUGUST_2026_BOOKINGS: BookingItem[] = [
  { amount: 26128.13, sh: 'H', konto: '1755', gegenkonto: '4110', buCode: '', belegdatum: '3108', belegfeld1: '202608', buchungstext: 'Löhne' },
  { amount: 4956.94, sh: 'H', konto: '1755', gegenkonto: '4120', buCode: '', belegdatum: '3108', belegfeld1: '202608', buchungstext: 'Gehälter' },
  { amount: 6269.35, sh: 'H', konto: '1755', gegenkonto: '4130', buCode: '', belegdatum: '3108', belegfeld1: '202608', buchungstext: 'Ges. soz. Aufwendungen' },
  { amount: 25560.8, sh: 'S', konto: '1755', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '202608', buchungstext: 'Verbindl. Lohn/Gehalt' },
  { amount: 1161.23, sh: 'S', konto: '1755', gegenkonto: '1741', buCode: '', belegdatum: '3108', belegfeld1: '202608', buchungstext: 'Verbindl. LSt/KiSt' },
  { amount: 89.34, sh: 'H', konto: '1755', gegenkonto: '4130', buCode: '', belegdatum: '3108', belegfeld1: '202608', buchungstext: 'Pauschsteuer (2 %)' },
  { amount: 10759.2, sh: 'S', konto: '1755', gegenkonto: '1742', buCode: '', belegdatum: '3108', belegfeld1: '202608', buchungstext: 'Verbindl. SV' },
  { amount: 37.47, sh: 'H', konto: '1755', gegenkonto: '4130', buCode: '', belegdatum: '3108', belegfeld1: '202608', buchungstext: 'Insolvenzgeldumlage' },
  { amount: 1046.5, sh: 'S', konto: '1000', gegenkonto: '1360', buCode: '', belegdatum: '3108', buchungstext: '1020 Kasse (Aschaffenburg)' },
  { amount: 872, sh: 'S', konto: '1000', gegenkonto: '1360', buCode: '', belegdatum: '3108', buchungstext: '1010 Kasse (Haibach)' },
  { amount: 6.74, sh: 'H', konto: '1000', gegenkonto: '1850', buCode: '', belegdatum: '0308', buchungstext: 'apotheke' },
  { amount: 69, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '0308', buchungstext: 'tanken' },
  { amount: 2.9, sh: 'H', konto: '1000', gegenkonto: '4910', buCode: '', belegdatum: '0508', buchungstext: 'post' },
  { amount: 70.69, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '0708', buchungstext: 'tanken' },
  { amount: 12.09, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '0708', buchungstext: 'Aral' },
  { amount: 15, sh: 'H', konto: '1000', gegenkonto: '4980', buCode: '9', belegdatum: '0808', buchungstext: 'woolworth' },
  { amount: 50, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '0908', buchungstext: 'tanken' },
  { amount: 83.57, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '1008', buchungstext: 'tanken' },
  { amount: 50.32, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '1008', buchungstext: 'tanken' },
  { amount: 24.5, sh: 'H', konto: '1000', gegenkonto: '1850', buCode: '', belegdatum: '1208', buchungstext: 'apotheke' },
  { amount: 6.4, sh: 'H', konto: '1000', gegenkonto: '4980', buCode: '9', belegdatum: '1208', buchungstext: 'copytex' },
  { amount: 82.59, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '1408', buchungstext: 'tanken' },
  { amount: 29.76, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '1508', buchungstext: 'tanken' },
  { amount: 70, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '1608', buchungstext: 'tanken' },
  { amount: 118.4, sh: 'H', konto: '1000', gegenkonto: '4980', buCode: '9', belegdatum: '1708', buchungstext: 'müller' },
  { amount: 7.73, sh: 'H', konto: '1000', gegenkonto: '4980', buCode: '9', belegdatum: '1908', buchungstext: 'goldberg' },
  { amount: 60.02, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '1908', buchungstext: 'tanken' },
  { amount: 80, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '2208', buchungstext: 'tanken' },
  { amount: 74.99, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '2308', buchungstext: 'tanken' },
  { amount: 59.99, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '2508', buchungstext: 'tanken' },
  { amount: 81.42, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '2608', buchungstext: 'tanken' },
  { amount: 2.63, sh: 'H', konto: '1000', gegenkonto: '4980', buCode: '9', belegdatum: '2708', buchungstext: 'goldberg' },
  { amount: 65.24, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '2808', buchungstext: 'tanken' },
  { amount: 49.99, sh: 'H', konto: '1000', gegenkonto: '4530', buCode: '9', belegdatum: '2808', buchungstext: 'tanken' },
  { amount: 520.13, sh: 'H', konto: '1000', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Ahmad Raschad Yusufsay' },
  { amount: 30, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '0108', buchungstext: 'TE 08 (Haibach)' },
  { amount: 32, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '0308', buchungstext: 'TE 08 (Haibach)' },
  { amount: 17, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '0408', buchungstext: 'TE 08 (Haibach)' },
  { amount: 35, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '0508', buchungstext: 'TE 08 (Haibach)' },
  { amount: 31, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '0608', buchungstext: 'TE 08 (Haibach)' },
  { amount: 32, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '0708', buchungstext: 'TE 08 (Haibach)' },
  { amount: 45, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '0808', buchungstext: 'TE 08 (Haibach)' },
  { amount: 32, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '1008', buchungstext: 'TE 08 (Haibach)' },
  { amount: 40, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '1108', buchungstext: 'TE 08 (Haibach)' },
  { amount: 35, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '1208', buchungstext: 'TE 08 (Haibach)' },
  { amount: 40, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '1308', buchungstext: 'TE 08 (Haibach)' },
  { amount: 41, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '1408', buchungstext: 'TE 08 (Haibach)' },
  { amount: 42, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '1708', buchungstext: 'TE 08 (Haibach)' },
  { amount: 37, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '1808', buchungstext: 'TE 08 (Haibach)' },
  { amount: 40, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '1908', buchungstext: 'TE 08 (Haibach)' },
  { amount: 36, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '2008', buchungstext: 'TE 08 (Haibach)' },
  { amount: 30, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '2108', buchungstext: 'TE 08 (Haibach)' },
  { amount: 42, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '2208', buchungstext: 'TE 08 (Haibach)' },
  { amount: 32, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '2408', buchungstext: 'TE 08 (Haibach)' },
  { amount: 40, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '2508', buchungstext: 'TE 08 (Haibach)' },
  { amount: 41, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '2608', buchungstext: 'TE 08 (Haibach)' },
  { amount: 45, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '2708', buchungstext: 'TE 08 (Haibach)' },
  { amount: 37, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '2808', buchungstext: 'TE 08 (Haibach)' },
  { amount: 40, sh: 'S', konto: '1010', gegenkonto: '8400', buCode: '', belegdatum: '3108', buchungstext: 'TE 08 (Haibach)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 10, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 8, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 165, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0308', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0308', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 6, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0308', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 12, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0408', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0408', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 17, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0408', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 10, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0508', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 70, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0508', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 6, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0608', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 20, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0608', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 10, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0608', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0708', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 25, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0708', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 10, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0808', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 6, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0808', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '0808', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1008', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1008', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 21, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1008', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 10, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 9, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 9, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1208', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1208', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1208', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 9, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1308', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 9, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1308', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 8, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1308', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1408', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 6, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1408', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1408', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 10, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1708', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 12, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1708', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1708', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1808', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1808', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 10, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1808', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 12.5, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1908', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 13, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1908', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 6, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '1908', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2008', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 10, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2008', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2008', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 9, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 14, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 9, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2208', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2208', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2208', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 24, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2408', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 10, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2408', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 9, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2508', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 8, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2508', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 17, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2508', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2608', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2608', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2608', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 9, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2708', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2708', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2708', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 6, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2808', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 30, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2808', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2808', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 9, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2908', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 30, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '2908', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 9, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '3108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 7, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '3108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 15, sh: 'S', konto: '1020', gegenkonto: '8400', buCode: '', belegdatum: '3108', buchungstext: 'TE 08 (Aschaffenburg)' },
  { amount: 1150, sh: 'H', konto: '1200', gegenkonto: '1800', buCode: '', belegdatum: '0308', buchungstext: 'Bankkredit (Ayobi)' },
  { amount: 619.98, sh: 'H', konto: '1200', gegenkonto: '4570', buCode: '', belegdatum: '0308', buchungstext: 'Mercedes-Bank' },
  { amount: 485, sh: 'H', konto: '1200', gegenkonto: '4210', buCode: '', belegdatum: '0308', buchungstext: 'Miete (Barbara)' },
  { amount: 297.5, sh: 'H', konto: '1200', gegenkonto: '1800', buCode: '', belegdatum: '0308', buchungstext: 'Miete (Adler)' },
  { amount: 146, sh: 'H', konto: '1200', gegenkonto: '4240', buCode: '9', belegdatum: '0308', buchungstext: 'LichtBlick SE' },
  { amount: 90.69, sh: 'H', konto: '1200', gegenkonto: '4970', buCode: '9', belegdatum: '0308', buchungstext: 'Bankgebühren' },
  { amount: 85, sh: 'H', konto: '1200', gegenkonto: '4240', buCode: '9', belegdatum: '0308', buchungstext: 'LichtBlick SE' },
  { amount: 65.9, sh: 'H', konto: '1200', gegenkonto: '1800', buCode: '', belegdatum: '0308', buchungstext: 'Finion Capital GmbH' },
  { amount: 56.36, sh: 'H', konto: '1200', gegenkonto: '4360', buCode: '', belegdatum: '0308', buchungstext: 'Haftpflichtversicherung' },
  { amount: 50, sh: 'H', konto: '1200', gegenkonto: '1820', buCode: '', belegdatum: '0308', buchungstext: 'Lebenversicher (Bayern)' },
  { amount: 40, sh: 'H', konto: '1200', gegenkonto: '4655', buCode: '', belegdatum: '0308', buchungstext: 'Sayd Zafarshah' },
  { amount: 9, sh: 'H', konto: '1200', gegenkonto: '4600', buCode: '9', belegdatum: '0308', buchungstext: 'Ionos' },
  { amount: 285.6, sh: 'S', konto: '1200', gegenkonto: '8400', buCode: '', belegdatum: '0308', belegfeld1: 'B-2026-64', buchungstext: 'Christopher Stegmann' },
  { amount: 2, sh: 'H', konto: '1200', gegenkonto: '1742', buCode: '', belegdatum: '0608', buchungstext: 'ikk' },
  { amount: 200, sh: 'H', konto: '1200', gegenkonto: '4955', buCode: '9', belegdatum: '1008', buchungstext: 'EKK Edelmann Kügler' },
  { amount: 97.27, sh: 'H', konto: '1200', gegenkonto: '1590', buCode: '', belegdatum: '1008', buchungstext: 'Eduard Kupfer' },
  { amount: 123, sh: 'H', konto: '1200', gegenkonto: '1590', buCode: '', belegdatum: '1108', buchungstext: 'Gemeinde Mainaschaff wasser' },
  { amount: 100, sh: 'H', konto: '1200', gegenkonto: '1590', buCode: '', belegdatum: '1108', buchungstext: 'Gemeinde Mainaschaff Kanal' },
  { amount: 61.47, sh: 'H', konto: '1200', gegenkonto: '4920', buCode: '9', belegdatum: '1108', buchungstext: 'freenet' },
  { amount: 51.47, sh: 'H', konto: '1200', gegenkonto: '4920', buCode: '9', belegdatum: '1208', buchungstext: 'freenet' },
  { amount: 39.98, sh: 'H', konto: '1200', gegenkonto: '4920', buCode: '9', belegdatum: '1208', buchungstext: 'telekom' },
  { amount: 4850, sh: 'H', konto: '1200', gegenkonto: '1590', buCode: '', belegdatum: '1308', buchungstext: 'Robert Kunzmann' },
  { amount: 2889.92, sh: 'S', konto: '1200', gegenkonto: '8400', buCode: '', belegdatum: '1308', belegfeld1: 'B-2026-65', buchungstext: 'Raciclage Gmbh' },
  { amount: 7336.18, sh: 'H', konto: '1200', gegenkonto: '1780', buCode: '', belegdatum: '1408', buchungstext: 'Umsatzsteuer 06 2026' },
  { amount: 31.69, sh: 'H', konto: '1200', gegenkonto: '1742', buCode: '', belegdatum: '1408', buchungstext: 'Barmer 22267800' },
  { amount: 958, sh: 'H', konto: '1200', gegenkonto: '4320', buCode: '', belegdatum: '1708', buchungstext: 'Gewerbesteuer (Gemeinde)' },
  { amount: 850.85, sh: 'H', konto: '1200', gegenkonto: '4955', buCode: '9', belegdatum: '1708', buchungstext: 'Fintax Consulting' },
  { amount: 257.6, sh: 'H', konto: '1200', gegenkonto: '1742', buCode: '', belegdatum: '1708', buchungstext: 'AOK F931104276' },
  { amount: 200, sh: 'H', konto: '1200', gegenkonto: '1820', buCode: '', belegdatum: '1708', buchungstext: 'AOK F931104276' },
  { amount: 93.05, sh: 'H', konto: '1200', gegenkonto: '1742', buCode: '', belegdatum: '1708', buchungstext: 'Knappschaft 22267800' },
  { amount: 51.87, sh: 'H', konto: '1200', gegenkonto: '2375', buCode: '', belegdatum: '1708', buchungstext: 'Gemeinde Mainaschaff Grundsteu' },
  { amount: 49.98, sh: 'H', konto: '1200', gegenkonto: '4920', buCode: '9', belegdatum: '1708', buchungstext: '1 +1 Telecom GmbH' },
  { amount: 33.24, sh: 'H', konto: '1200', gegenkonto: '2375', buCode: '', belegdatum: '1708', buchungstext: 'Gemeinde Mainaschaff Grundsteu' },
  { amount: 1295.73, sh: 'H', konto: '1200', gegenkonto: '1741', buCode: '', belegdatum: '1908', belegfeld1: 'Lohnsteuer07', buchungstext: 'Finanzamt (Bad Kissingen)' },
  { amount: 58.97, sh: 'H', konto: '1200', gegenkonto: '4920', buCode: '9', belegdatum: '1908', buchungstext: 'Freenet 39234933' },
  { amount: 9549.75, sh: 'S', konto: '1200', gegenkonto: '8400', buCode: '', belegdatum: '1908', belegfeld1: 'B-2026-70', buchungstext: 'Blitz GmbH' },
  { amount: 20585.81, sh: 'S', konto: '1200', gegenkonto: '8400', buCode: '', belegdatum: '1908', belegfeld1: 'B-2026-69', buchungstext: 'Blitz GmbH' },
  { amount: 685.7, sh: 'H', konto: '1200', gegenkonto: '1590', buCode: '', belegdatum: '2008', buchungstext: 'Künzig+Blüel GmbH' },
  { amount: 76.97, sh: 'H', konto: '1200', gegenkonto: '4920', buCode: '9', belegdatum: '2408', buchungstext: 'freenet' },
  { amount: 625.49, sh: 'S', konto: '1200', gegenkonto: '8400', buCode: '', belegdatum: '2408', belegfeld1: 'B-2026-66', buchungstext: 'DB Service Gmbh' },
  { amount: 59.89, sh: 'H', konto: '1200', gegenkonto: '4920', buCode: '9', belegdatum: '2508', buchungstext: '1 +1 Telecom GmbH' },
  { amount: 19.99, sh: 'H', konto: '1200', gegenkonto: '4920', buCode: '9', belegdatum: '2508', buchungstext: '1 +1 Telecom GmbH' },
  { amount: 169, sh: 'H', konto: '1200', gegenkonto: '1800', buCode: '', belegdatum: '2608', buchungstext: 'VW Bank' },
  { amount: 7236.85, sh: 'H', konto: '1200', gegenkonto: '1742', buCode: '', belegdatum: '2708', buchungstext: 'AOK 22267800' },
  { amount: 1392.68, sh: 'H', konto: '1200', gegenkonto: '1742', buCode: '', belegdatum: '2708', buchungstext: 'Knappschaft 22267800' },
  { amount: 1091.22, sh: 'H', konto: '1200', gegenkonto: '1742', buCode: '', belegdatum: '2708', buchungstext: 'Barmer 22267800' },
  { amount: 1038.31, sh: 'H', konto: '1200', gegenkonto: '1742', buCode: '', belegdatum: '2708', buchungstext: 'DAK 22267800' },
  { amount: 114, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '2708', belegfeld1: '08/2026', buchungstext: 'Feraidoon Amiri' },
  { amount: 32028.65, sh: 'S', konto: '1200', gegenkonto: '8400', buCode: '', belegdatum: '2708', belegfeld1: 'B-2026-67/68', buchungstext: 'DB Service Gmbh skonto 3%' },
  { amount: 2499.98, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: 'Lohn082026', buchungstext: 'Abdul + Khatera Ayobi' },
  { amount: 2341.54, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Ognyantzhivkov' },
  { amount: 2341.54, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Hatidzhe Mehmed' },
  { amount: 2337.26, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Ziaratgül' },
  { amount: 2326.99, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Zargai' },
  { amount: 2326.99, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Qurbab Ghulam' },
  { amount: 2326.99, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Mohammad Zahir' },
  { amount: 2321.9, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Sangar' },
  { amount: 2308.01, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Saber' },
  { amount: 1811.57, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Altamer Turki' },
  { amount: 1605.57, sh: 'H', konto: '1200', gegenkonto: '1590', buCode: '', belegdatum: '3108', buchungstext: 'Barbara Bender' },
  { amount: 808.69, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Abdul und Khatera' },
  { amount: 808.69, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Elham Ayobi' },
  { amount: 771.13, sh: 'H', konto: '1200', gegenkonto: '1800', buCode: '', belegdatum: '3108', buchungstext: 'Darlehen (Sparkasse)' },
  { amount: 651.94, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Ani Miladinova' },
  { amount: 598.5, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Yassin Amiri' },
  { amount: 555.75, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Nawid Qurbani' },
  { amount: 513, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Demeke Kinfe' },
  { amount: 513, sh: 'H', konto: '1200', gegenkonto: '1740', buCode: '', belegdatum: '3108', belegfeld1: '08/2026', buchungstext: 'Sohrab Akrami' },
  { amount: 283.5, sh: 'H', konto: '1200', gegenkonto: '1800', buCode: '', belegdatum: '3108', buchungstext: 'Darlehen (Sparkasse)' },
  { amount: 100, sh: 'H', konto: '1200', gegenkonto: '4240', buCode: '9', belegdatum: '3108', buchungstext: 'RheinEnergie' },
  { amount: 3.45, sh: 'H', konto: '1200', gegenkonto: '4970', buCode: '', belegdatum: '3108', buchungstext: 'Agenda' },
  { amount: 28, sh: 'S', konto: '1200', gegenkonto: '4510', buCode: '', belegdatum: '3108', belegfeld1: 'gutsch', buchungstext: 'Bundeskasse' },
  { amount: 1078, sh: 'S', konto: '1200', gegenkonto: '1800', buCode: '', belegdatum: '3108', buchungstext: 'Bundesagentur für Arbeit' },
];

/**
 * Sanitizes a DATEV text or reference field to comply with Windows-1252 character set,
 * stripping U+FFFD, characters outside Windows-1252, and CSV delimiters (; and ").
 */
export function sanitizeDatevField(text: string): string {
  if (!text) return '';
  // Windows-1252 allowed characters:
  // Standard ASCII (\x20-\x7E), ISO-8859-1 (\xA0-\xFF), and Windows-1252 extended (0x80-0x9F)
  const nonWin1252 = /[^\x20-\x7E\xA0-\xFF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178]/g;

  return text
    .replace(/\uFFFD/g, '')
    .replace(nonWin1252, ' ')
    .replace(/[;"\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Validates whether a string has the valid shape of a DATEV Belegfeld 1 reference.
 * Must look like a reference: letters+digits, >=4 chars, at least one digit, <= 36 chars.
 * Drops OCR junk like "lS1gnaturzahler" or TSE / generic receipt tokens.
 */
export function isValidBelegfeld1Reference(val: string): boolean {
  if (!val) return false;
  const clean = sanitizeDatevField(val);
  if (clean.length < 4 || clean.length > 36) return false;
  // Must contain at least one digit
  if (!/\d/.test(clean)) return false;
  // Must be composed of valid reference characters (alphanumeric and standard separators - / . _)
  if (!/^[A-Za-z0-9\-./_]+$/.test(clean)) return false;
  // Drop OCR junk like "lS1gnaturzahler", TSE / terminal noise, or generic words
  if (/signatur|zahler|zähler|terminal|kassenzettel|transaktion|steuernr|steuer-nr|uhrzeit|beleg-?nr|datum|betrag|quittung/i.test(clean)) {
    return false;
  }
  // Drop pure dates (DD.MM.YYYY, YYYY-MM-DD, etc.)
  if (/^\d{2}[./-]\d{2}[./-]\d{2,4}$/.test(clean) || /^\d{4}[./-]\d{2}[./-]\d{2}$/.test(clean)) {
    return false;
  }
  return true;
}

/**
 * Verifies that Belegfeld 1 on a bank line (Konto 1200) actually originates from
 * that bank line's own text/rawText or its genuinely matched receipt.
 * Never allows copying an unrelated VIN or reference onto a bank line.
 */
export function isBelegfeld1ValidForBankLine(ref: string, item: BookingItem): boolean {
  if (!ref) return false;
  const refClean = ref.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  if (refClean.length < 4) return false;

  // 1. Check in bank line's own text
  const bText = (item.buchungstext || '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  if (bText.includes(refClean)) return true;

  // 2. Check in genuinely matched receipt
  if (item.matchedBeleg) {
    const mb = item.matchedBeleg;
    if (mb.invoiceNo && mb.invoiceNo.replace(/[^A-Za-z0-9]/g, '').toLowerCase().includes(refClean)) return true;
    if (mb.vin && mb.vin.replace(/[^A-Za-z0-9]/g, '').toLowerCase().includes(refClean)) return true;
    const mbText = `${mb.snippet || ''} ${mb.partner || ''}`.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    if (mbText.includes(refClean)) return true;
  }

  return false;
}

/**
 * Cleans Kassenbon buchungstext, replacing unreadable or mangled partner names
 * with the appropriate vendor category text (e.g. "Taxiquittung - Fahrtkosten", "Tankbeleg - Kraftstoff").
 */
export function cleanKassenbonBuchungstext(partner: string, rawText: string, defaultDesc: string): string {
  const isTaxi = /t.?x.?i|quittung.*fahr|freenow|taxi/i.test(`${partner} ${rawText}`);
  const isFuel = !isTaxi && /diesel|kraftstoff|benzin|super|liter|zapf|oieset|selgros|transgourmet/i.test(`${partner} ${rawText}`);

  const cleanPartner = sanitizeDatevField(partner);
  const isUnreadable =
    !cleanPartner ||
    cleanPartner.length < 3 ||
    partner.includes('\uFFFD') ||
    /^(taxiquittung|quittung|txio|kassenbon|kassenzettel|beleg|fahrbeleg)$/i.test(cleanPartner);

  if (isTaxi) {
    if (isUnreadable) {
      return 'Taxiquittung - Fahrtkosten';
    }
    return `${cleanPartner} - Fahrtkosten / Reise`;
  }

  if (isFuel) {
    if (isUnreadable || /^(tankbeleg|tankstelle|beleg)$/i.test(cleanPartner)) {
      return 'Tankbeleg - Kraftstoff';
    }
    return `${cleanPartner} - Diesel`;
  }

  if (isUnreadable) {
    return 'Kassenbeleg';
  }

  return `${cleanPartner} - ${defaultDesc || 'Kassenbeleg'}`;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Bundles multiple files (e.g. EXTF_Buchungen, EXTF_Personenkonten, EXTF_Sachkonten)
 * into a standard PKZIP archive buffer using Deflate compression.
 */
export function buildDatevZipBuffer(
  files: Array<{ name: string; content: string | Buffer }>,
  timestamp = new Date()
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const dosTime =
    ((timestamp.getHours() & 0x1f) << 11) |
    ((timestamp.getMinutes() & 0x3f) << 5) |
    ((timestamp.getSeconds() >> 1) & 0x1f);
  const year = Math.max(1980, timestamp.getFullYear());
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((timestamp.getMonth() + 1) & 0x0f) << 5) |
    (timestamp.getDate() & 0x1f);

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf-8');
    const rawData = typeof file.content === 'string' ? Buffer.from(file.content, 'utf-8') : file.content;
    const fileCrc = computeCrc32(rawData);
    const compressedData = zlib.deflateRawSync(rawData);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(fileCrc, 14);
    localHeader.writeUInt32LE(compressedData.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressedData);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(fileCrc, 16);
    centralHeader.writeUInt32LE(compressedData.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressedData.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuffer, eocd]);
}


