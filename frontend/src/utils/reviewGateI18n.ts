import type { ControlCheck, ReviewIssue, ReviewOption } from '../components/ReviewGateModal';

const EXACT_OPTION_EN: Record<string, string> = {
  // Standard Expense Options
  '4530 Laufende Kfz-Betriebskosten / Tanken (19%)': '4530 Ongoing Vehicle Operating Costs / Fuel (19%)',
  '4540 Kfz-Reparaturen / Teile / TÜV (19%)': '4540 Vehicle Repairs / Parts / Inspection (TÜV) (19%)',
  '3800 Bezugsnebenkosten / Fahrzeugtransport (19%)': '3800 Ancillary Purchase Costs / Vehicle Transport (19%)',
  '4390 Gebühren / Behörden / Zulassung': '4390 Official Fees / Authorities / Registration',
  '4520 Kfz-Versicherungen': '4520 Vehicle Insurance',
  '4510 Kfz-Steuer': '4510 Vehicle Tax (Kfz-Steuer)',
  '3200 Wareneingang (Fahrzeugankauf)': '3200 Cost of Goods / Vehicle Purchase',
  '4210 Miete': '4210 Rent',
  '4600 Werbekosten / Inserate (19%)': '4600 Advertising / Listings (19%)',
  '4650 Bewirtungskosten': '4650 Business Entertainment / Hospitality',
  '4673 Reisekosten / Verpflegung (7%)': '4673 Travel Expenses / Meals (7%)',
  '4920 Telefon / Internet (19%)': '4920 Phone / Internet (19%)',
  '4930 Bürobedarf / Software (19%)': '4930 Office Supplies / Software (19%)',
  '4955 Buchführungs- / Steuerberatungskosten (19%)': '4955 Bookkeeping / Tax Advisory Fees (19%)',
  '4970 Nebenkosten des Geldverkehrs': '4970 Bank Charges & Transaction Fees',
  '0730 Gesellschafter-Verrechnungskonto (Privat)': '0730 Shareholder Clearing Account (Private)',
  '4900 Sonstige betriebliche Aufwendungen (bestätigen)': '4900 Other Operating Expenses (Confirm)',

  // Standard Income Options
  '8400 Erlöse 19% USt': '8400 Revenue 19% VAT',
  '8193 Erlöse §25a Differenzbesteuerung': '8193 Revenue §25a Margin Scheme',
  '8125 Steuerfreie innergemeinschaftliche Lieferung (EU)': '8125 Tax-Exempt Intra-Community Supply (EU)',
  '1718 Erhaltene Anzahlungen (Kundenanzahlung)': '1718 Advance Payments Received (Customer Deposit)',
  '1590 Durchlaufende Posten': '1590 Transitory Items (Pass-Through)',
  '1890 Privateinlagen / Gesellschaftereinlage': '1890 Private / Shareholder Capital Deposit',
  '3200 Rückzahlung / Gutschrift Fahrzeugankauf': '3200 Refund / Credit Note Vehicle Purchase',
  '0730 Gesellschafter-Verrechnungskonto': '0730 Shareholder Clearing Account',

  // Refund Options
  '4540 Kfz-Reparaturen / Teile (Erstattung)': '4540 Vehicle Repairs / Parts (Refund)',
  '4520 Kfz-Versicherung (Erstattung)': '4520 Vehicle Insurance (Refund)',
  '4530 Kfz-Betriebskosten (Erstattung)': '4530 Vehicle Operating Costs (Refund)',
  '4930 Bürobedarf / Software (Erstattung)': '4930 Office Supplies / Software (Refund)',
  '4210 Miete (Erstattung)': '4210 Rent (Refund)',
  '4955 Buchführungskosten (Storno/Erstattung)': '4955 Bookkeeping Fees (Reversal/Refund)',
  '4510 Kfz-Steuer (Erstattung Hauptzollamt)': '4510 Vehicle Tax (Customs Refund)',
  '3200 Rückzahlung Fahrzeugankauf': '3200 Vehicle Purchase Refund',
  '8400 Kundenzahlung (keine Erstattung)': '8400 Customer Payment (Not a Refund)',

  // Share Capital / Owner Deposit Options
  '0800 Gezeichnetes Kapital (Stammkapital)': '0800 Subscribed Share Capital (Stammkapital)',
  '0730 Privateinlage / Gesellschafter-Verrechnungskonto': '0730 Private Deposit / Shareholder Clearing Account',
  '1890 Privateinlage / Gesellschaftereinlage': '1890 Private / Shareholder Deposit',
  '0730 Verbindlichkeiten ggü. Gesellschaftern': '0730 Liabilities to Shareholders',
  '8400 Barverkauf (Erlös 19%)': '8400 Cash Sale (Revenue 19% VAT)',
  '8193 Barverkauf §25a': '8193 Cash Sale (§25a Margin Scheme)',

  // VIN / Car Sale Options
  '8193 §25a Differenzbesteuerung (Ankauf von Privat)': '8193 §25a Margin Scheme (Purchased from Private Seller)',
  '8400 Regelbesteuerung 19% (Ankauf mit MwSt-Rechnung)': '8400 Standard Taxation 19% VAT (Purchased with VAT Invoice)',
  '8125 EU-Lieferung steuerfrei (Käufer mit USt-IdNr.)': '8125 Tax-Exempt EU Supply (Buyer with EU VAT ID)',

  // Restaurant / Vehicle / Private Options
  '4570 Kfz-Leasing (geschäftlich)': '4570 Vehicle Leasing (Business)',
  '1705 Darlehen / Finanzierung Tilgung': '1705 Loan / Financing Principal Repayment',
  '0730 Verrechnungskonto Gesellschafter (Privatfahrzeug)': '0730 Shareholder Clearing Account (Private Vehicle)',
  '1800 Privatentnahme (Privatfahrzeug)': '1800 Private Withdrawal (Private Vehicle)',
  '0730 Verrechnungskonto Gesellschafter (private Einkäufe)': '0730 Shareholder Clearing Account (Private Purchases)',
  '1800 Privatentnahme (private Einkäufe)': '1800 Private Withdrawal (Private Purchases)',
  '0730 Verrechnungskonto Gesellschafter': '0730 Shareholder Clearing Account',
  '1800 Privatentnahme': '1800 Private Withdrawal',
  '1800 Privatentnahme / korrigieren': '1800 Private Withdrawal / Adjust',

  // Action / Cash / Open Item Options
  'Aus Export entfernen': 'Remove from export',
  'Kein Beleg vorhanden → aus Export entfernen': 'No receipt available → Remove from export',
  'Kein Beleg → aus Export entfernen': 'No receipt → Remove from export',
  'Buchung behalten': 'Keep booking',
  'Bar bezahlt aus Kasse bestätigen (3200 / 1000)': 'Confirm cash paid from cash book (3200 / 1000)',
  'Offener Posten (Debitor 1400)': 'Open Item (Debtor 1400)',
  'Offener Posten (Kreditor 1600)': 'Open Item (Creditor 1600)',
  'Keine Kassenbuchung (aus Export entfernen)': 'No cash booking (remove from export)',
  'Privateinlage buchen (1000 / 0730)': 'Book owner deposit (1000 / 0730)',
  'Privateinlage buchen (1000 / 1890)': 'Book owner deposit (1000 / 1890)',
  'Ohne Privateinlage fortfahren': 'Continue without owner deposit',
  'Erst bei Bankzahlung im Folgemonat buchen (nicht relevant für diesen Monat)':
    'Book upon bank payment next month (not relevant for this month)',
  'Ankauf in Kasse buchen (3200 an 1000)': 'Book purchase in cash book (3200 to 1000)',
  'Verkauf (§25a) in Kasse buchen (1000 an 8193)': 'Book sale (§25a) in cash book (1000 to 8193)',
  'Als nicht relevant markieren': 'Mark as not relevant',
  'Anfangsbestand 0,00 € bestätigen': 'Confirm opening balance 0.00 €',
};

export function translateOptionLabel(opt: ReviewOption, isDe: boolean, editedAmount?: string): string {
  let raw = opt.label || '';
  if (editedAmount !== undefined && editedAmount.trim() !== '' && raw.includes('€)')) {
    const num = Number(editedAmount.trim().replace(',', '.'));
    if (Number.isFinite(num) && num > 0) {
      raw = raw.replace(/\([\d.,]+\s*€\)/, `(${num.toFixed(2)} €)`);
    }
  }
  if (isDe) return raw;

  if (EXACT_OPTION_EN[raw]) return EXACT_OPTION_EN[raw];

  let m: RegExpMatchArray | null;
  if ((m = raw.match(/^Ja, Beleg vorhanden → (.+) bestätigen$/))) {
    return `Yes, receipt available → Confirm ${m[1]}`;
  }
  if ((m = raw.match(/^Wie Ursprungsbuchung: (\d+) übernehmen$/))) {
    return `Same as original booking: use ${m[1]}`;
  }
  if ((m = raw.match(/^Datum \/ Buchung bestätigen \((.+)\)$/))) {
    return `Confirm date / booking (${m[1]})`;
  }
  if ((m = raw.match(/^(\d+) Geschäftsfahrzeug bestätigen$/))) {
    return `Confirm ${m[1]} Business Vehicle`;
  }
  if ((m = raw.match(/^(\d+) Wareneingang Restaurant bestätigen$/))) {
    return `Confirm ${m[1]} Restaurant Inventory / Goods`;
  }
  if ((m = raw.match(/^(\d+) \(([\d.,]+ €)\) bestätigen$/))) {
    return `Confirm ${m[1]} (${m[2]})`;
  }
  if ((m = raw.match(/^(\d+) \(([\d.,]+ €)\) bestätigt$/))) {
    return `Confirmed ${m[1]} (${m[2]})`;
  }
  if ((m = raw.match(/^Bar erhalten buchen \(1000 an Debitor (\d+), ([\d.,]+ €)\)$/))) {
    return `Book cash received (1000 to Debtor ${m[1]}, ${m[2]})`;
  }
  if ((m = raw.match(/^Offen auf Debitor (\d+) lassen \(Überweisung folgt \/ nicht bar erhalten\)$/))) {
    return `Leave open on Debtor ${m[1]} (Bank transfer pending / not received in cash)`;
  }
  if ((m = raw.match(/^Bar erhalten in Kasse bestätigen \(1000 \/ (.+)\)$/))) {
    return `Confirm cash received in cash book (1000 / ${m[1]})`;
  }
  if ((m = raw.match(/^Offene Rechnung \(Kreditor 1600 \/ (.+)\) buchen$/))) {
    return `Book open invoice (Creditor 1600 / ${m[1]})`;
  }
  if ((m = raw.match(/^In Kasse buchen \((.+)\)$/))) {
    return `Book in cash book (${m[1]})`;
  }

  return raw;
}

export function translateIssueTitle(issue: ReviewIssue, isDe: boolean): string {
  const t = issue.title || '';
  if (isDe) return t;

  const exactEn: Record<string, string> = {
    'Ungültige Buchung (Betrag/Konto fehlt)': 'Invalid Booking (Amount/Account Missing)',
    'Rückerstattung: Ursprungskonto unklar': 'Refund: Original Account Unclear',
    'Einzahlung eines Gesellschafters: Stammkapital oder Privateinlage?':
      'Shareholder Deposit: Share Capital or Private Deposit?',
    'Beleg fehlt: Erhaltene Anzahlung ohne Rechnung': 'Missing Receipt: Advance Payment Without Invoice',
    'Beleg fehlt: Geldeingang ohne Rechnung': 'Missing Receipt: Incoming Payment Without Invoice',
    'Unbekannter Empfänger / Konto unklar': 'Unknown Recipient / Account Unclear',
    'Bareinzahlung ohne Bank-Abhebung': 'Cash Deposit Without Bank Withdrawal',
    'Hohe Barbuchung (> 5.000 €)': 'Large Cash Transaction (> 5,000 €)',
    'Platzhalter-Buchungstext': 'Placeholder Booking Text',
    'Fahrzeugverkauf: Ankauf (VIN) nicht gefunden': 'Vehicle Sale: Purchase Record (VIN) Not Found',
    'Aus Export entfernt': 'Removed from Export',
  };
  if (exactEn[t]) return exactEn[t];

  let m: RegExpMatchArray | null;
  if ((m = t.match(/^Unbekannter Empfänger \(KI-Sicherheit (\d+%)\)$/))) {
    return `Unknown Recipient (AI Confidence ${m[1]})`;
  }
  if ((m = t.match(/^Vertrags-\/Zahlungsdatum unleserlich: (.+)$/))) {
    return `Contract/Payment Date Unreadable: ${m[1]}`;
  }
  if ((m = t.match(/^Mercedes-Benz Bank Vertrag \((.+)\)$/))) {
    return `Mercedes-Benz Bank Contract (${m[1]})`;
  }
  if ((m = t.match(/^Fahrzeug geschäftlich oder privat\? \((.+)\)$/))) {
    return `Business or Private Vehicle? (${m[1]})`;
  }
  if ((m = t.match(/^Supermarkt-Einkauf geschäftlich oder privat\? \((.+)\)$/))) {
    return `Supermarket Purchase: Business or Private? (${m[1]})`;
  }
  if ((m = t.match(/^Handschriftliche Korrektur am Preis: (.+)$/))) {
    return `Handwritten Price Correction: ${m[1]}`;
  }
  if ((m = t.match(/^Doppelprüfung Abweichung \(Betrag\/Datum\/VIN\): (.+)$/))) {
    return `Double-Check Mismatch (Amount/Date/VIN): ${m[1]}`;
  }
  if ((m = t.match(/^Unbestätigter Betrag \((.+)\): (.+)$/))) {
    return `Unconfirmed Amount (${m[1]}): ${m[2]}`;
  }
  if ((m = t.match(/^Fahrzeugverkauf \((\d+) Teilzahlungen\): Steuerart prüfen$/))) {
    return `Vehicle Sale (${m[1]} Partial Payments): Verify Tax Treatment`;
  }
  if ((m = t.match(/^Restbetrag bar erhalten\? (.+)$/))) {
    return `Remaining Amount Received in Cash? ${m[1]}`;
  }
  if ((m = t.match(/^Restbetrag bar bezahlt\? (.+)$/))) {
    return `Remaining Amount Paid in Cash? ${m[1]}`;
  }
  if ((m = t.match(/^Kasse negativ am (.+) \((.+)\) – Privateinlage \(0730\)\?$/))) {
    return `Negative Cash Balance on ${m[1]} (${m[2]}) – Owner Deposit (0730)?`;
  }
  if ((m = t.match(/^Privateinlage bestätigt \(Kasse gedeckt, vorher (.+) am (.+)\)$/))) {
    return `Owner Deposit Confirmed (Cash Covered, previously ${m[1]} on ${m[2]})`;
  }
  if ((m = t.match(/^Offene Rechnung \(Zahlung per Überweisung\): (.+)$/))) {
    return `Open Invoice (Payment by Bank Transfer): ${m[1]}`;
  }
  if ((m = t.match(/^Gebuchter Kassenbeleg: (.+)$/))) {
    return `Booked Cash Receipt: ${m[1]}`;
  }
  if ((m = t.match(/^Ungebuchter Beleg: (.+)$/))) {
    return `Unbooked Receipt: ${m[1]}`;
  }
  if ((m = t.match(/^Kassen-Anfangsbestand (.+) fehlt$/))) {
    return `Opening Cash Balance ${m[1]} Missing`;
  }

  return t
    .replace(/^Seite\s+/i, 'Page ')
    .replace(/^Fahrzeug\s+/i, 'Vehicle ');
}

export function translateIssueQuestion(issue: ReviewIssue, isDe: boolean): string {
  const q = issue.question || '';
  let m: RegExpMatchArray | null;

  if (isDe) {
    // Translate any English backend question strings into clean German
    const exactDe: Record<string, string> = {
      'This line has no valid amount or account. Exclude it from the DATEV export?':
        'Diese Zeile enthält keinen gültigen Betrag oder kein Konto. Aus dem DATEV-Export entfernen?',
      'Incoming refund — which ORIGINAL expense/income account must be reversed?':
        'Eingehende Rückerstattung — welches ursprüngliche Aufwands- oder Erlöskonto soll korrigiert werden?',
      'The system could not identify this vendor reliably. Which SKR03 account is correct?':
        'Das System konnte diesen Zahlungsempfänger nicht eindeutig zuordnen. Welches SKR03-Konto ist korrekt?',
      'Cash deposit to Kasse has no matching bank withdrawal (Geldtransit 1360 will not be 0). What is the source?':
        'Bareinzahlung in die Kasse ohne passende Bankabhebung (Geldtransit 1360 wäre sonst ungleich 0). Was ist die Herkunft?',
      'Large cash booking. Is there an original Kassebeleg for exactly this amount?':
        'Hohe Barbuchung (> 5.000 €). Liegt für genau diesen Betrag ein Original-Kassenbeleg / Kaufvertrag vor?',
      'Booking text looks like a placeholder. Keep this booking?':
        'Der Buchungstext sieht wie ein Platzhalter aus. Soll diese Buchung behalten werden?',
      'Car sale without VIN / purchase record. Was the car bought §25a (private) or with a VAT invoice?':
        'Fahrzeugverkauf ohne VIN / Ankaufsbeleg. Wurde das Fahrzeug nach §25a (von Privat) oder mit MwSt-Rechnung eingekauft?',
      'Removed by user decision.': 'Durch Nutzerentscheidung entfernt.',
    };
    if (exactDe[q]) return exactDe[q];

    if ((m = q.match(/^VIN (.+) has no purchase record\. How was this car bought — §25a \(private seller\) or with VAT invoice\?$/))) {
      return `Für VIN ${m[1]} wurde kein Ankaufsbeleg gefunden. Wie wurde das Fahrzeug eingekauft — §25a (von Privat) oder mit MwSt-Rechnung?`;
    }
    return q;
  }

  // English mode: translate all German backend question strings into clean English
  const exactEn: Record<string, string> = {
    'Stammkapital 0800 oder Privateinlage 0730?':
      'Share capital (0800) or shareholder private deposit / clearing account (0730)?',
    'Für diesen Geldeingang wurde keine QA24-Rechnung gefunden. Bitte Beleg hochladen oder Konto bestätigen.':
      'No matching QA24 invoice was found for this incoming payment. Please upload the receipt or confirm the account.',
    'Für diesen Geldeingang wurde keine QA24-Rechnung gefunden. Bitte Beleg hochladen oder passendes Konto wählen:':
      'No matching QA24 invoice was found for this incoming payment. Please upload the receipt or select the appropriate account:',
    'Für diesen Geldeingang wurde kein Beleg gefunden. Bitte Beleg hochladen oder Konto bestätigen.':
      'No receipt was found for this incoming payment. Please upload the receipt or confirm the account.',
    'Kunden-Anzahlung ohne zugeordnete Rechnung — auf 1718 (Erhaltene Anzahlungen) buchen oder Rechnung hochladen?':
      'Customer advance payment without a matched invoice — book to 1718 (Advance Payments Received) or upload the invoice?',
  };
  if (exactEn[q]) return exactEn[q];

  if ((m = q.match(/^Beleg gefunden \((.+)\), bitte Gegenkonto bestätigen:$/))) {
    return `Receipt found (${m[1]}), please confirm the counter-account:`;
  }
  if ((m = q.match(/^Kassenbuch-Eintrag "(.+)" \((.+)\): Bitte SKR03-Konto prüfen und bestätigen\.$/))) {
    return `Cash book entry "${m[1]}" (${m[2]}): Please review and confirm the SKR03 account.`;
  }
  if ((m = q.match(/^Kein eindeutiges Vertrags-\/Zahlungsdatum im Beleg lesbar \((.+), S\. (.+)\)\. Bitte Belegdatum eingeben und Buchung bestätigen:$/))) {
    return `No clear contract/payment date readable in the document (${m[1]}, p. ${m[2]}). Please enter the document date and confirm the booking:`;
  }
  if ((m = q.match(/^Mercedes-Benz Bank Zahlung \((.+)\): Handelt es sich um Leasing, Finanzierung oder Privat\?$/))) {
    return `Mercedes-Benz Bank payment (${m[1]}): Is this leasing, financing, or private?`;
  }
  if ((m = q.match(/^Ist das Fahrzeug (.+) ein Geschäftsfahrzeug oder Privatfahrzeug\?$/))) {
    return `Is vehicle ${m[1]} a business vehicle or a private vehicle?`;
  }
  if ((m = q.match(/^Ist dieser Einkauf \((.+)\) Wareneingang für das Restaurant oder Privatentnahme\?$/))) {
    return `Is this purchase (${m[1]}) restaurant inventory/goods or a private withdrawal?`;
  }
  if ((m = q.match(/^Handschriftliche Änderung\/Durchstreichung erkannt \((.+), S\. (.+)\)\. Bitte Betrag & Konto prüfen:$/))) {
    return `Handwritten change/strikethrough detected (${m[1]}, p. ${m[2]}). Please verify amount & account:`;
  }
  if ((m = q.match(/^Vollseite und Ausschnitt weichen bei Betrag, Datum oder VIN ab \((.+), S\. (.+)\)\. Bitte bestätigen:$/))) {
    return `Full page and cropped region differ in amount, date, or VIN (${m[1]}, p. ${m[2]}). Please confirm:`;
  }
  if ((m = q.match(/^Bestätigter Betrag: (.+) wird gebucht\.$/))) {
    return `Confirmed amount: ${m[1]} will be booked.`;
  }
  if ((m = q.match(/^Der extrahierte Betrag \((.+)\) stimmt weder mit einer Bankzeile \(±0,80 €\) noch mit einer Vertragssumme überein\. Bitte prüfen und bestätigen:$/))) {
    return `The extracted amount (${m[1]}) matches neither a bank line (±0.80 €) nor a contract total. Please review and confirm:`;
  }
  if ((m = q.match(/^Kaufpreis ([\d.,]+ €), davon ([\d.,]+ €) bereits verrechnet\/bezahlt\. Wurde der Restbetrag \(([\d.,]+ €)\) bar erhalten\? \(Betrag anpassbar; sonst offen auf Debitor (\d+) lassen\.\)$/))) {
    return `Purchase price ${m[1]}, of which ${m[2]} is already settled/paid. Was the remaining amount (${m[3]}) received in cash? (Amount adjustable; otherwise leave open on Debtor ${m[4]}.)`;
  }
  if ((m = q.match(/^Kaufpreis ([\d.,]+ €) ist auf Debitor (\d+) gebucht \(kein "bar erhalten" \/ "quittiert" im Vertrag\)\. Wurde der Betrag oder ein Teilbetrag bar erhalten\?$/))) {
    return `Purchase price ${m[1]} is booked to Debtor ${m[2]} (no "received in cash" / receipt note in contract). Was the full or partial amount received in cash?`;
  }
  if ((m = q.match(/^Rechnungssumme ist ([\d.,]+ €), davon gingen ([\d.,]+ €) über die Bank ein\. Restbetrag \(([\d.,]+ €)\) bar erhalten\?$/))) {
    return `Invoice total is ${m[1]}, of which ${m[2]} was received via bank. Was the remaining amount (${m[3]}) received in cash?`;
  }
  if ((m = q.match(/^Vertragssumme ist ([\d.,]+ €), davon gingen ([\d.,]+ €) über die Bank\. Restbetrag \(([\d.,]+ €)\) bar bezahlt\?$/))) {
    return `Contract total is ${m[1]}, of which ${m[2]} was paid via bank. Was the remaining amount (${m[3]}) paid in cash?`;
  }
  if ((m = q.match(/^Kassenbestand ging am (.+) ins Minus \((.+)\), da vor den Bankabhebungen bereits Barkäufe getätigt wurden\. Privateinlage auf Konto 0730 buchen \(ab (.+), damit Kasse an keinem Tag negativ ist\)\?$/))) {
    return `Cash balance went negative on ${m[1]} (${m[2]}) because cash purchases occurred before bank withdrawals. Book an owner deposit to account 0730 (as of ${m[3]}, so cash never goes negative on any day)?`;
  }
  if ((m = q.match(/^Privateinlage \((.+)\) wird auf (.+) \/ (.+) am (.+) exportiert\.$/))) {
    return `Owner deposit (${m[1]}) will be exported to ${m[2]} / ${m[3]} on ${m[4]}.`;
  }
  if ((m = q.match(/^Offene Rechnung \(Kreditor\) buchen\? Rechnung über ([\d.,]+ €) \((.+), S\. (.+)\) wird als offener Posten exportiert\.$/))) {
    return `Book open invoice (Creditor)? Invoice of ${m[1]} (${m[2]}, p. ${m[3]}) will be exported as an open item.`;
  }
  if ((m = q.match(/^Offene Rechnung \(Kreditor\) buchen\? Rechnung über ([\d.,]+ €) \((.+), S\. (.+)\) hat "Zahlung per Überweisung" und wurde in diesem Monat nicht über die Bank bezahlt \(niemals Kasse\)\.$/))) {
    return `Book open invoice (Creditor)? Invoice of ${m[1]} (${m[2]}, p. ${m[3]}) specifies payment by bank transfer and was not paid via bank this month (never cash).`;
  }
  if ((m = q.match(/^Hochgeladener Beleg \((.+), Seite (.+)\) wird im Export gebucht\.$/))) {
    return `Uploaded receipt (${m[1]}, page ${m[2]}) will be booked in the export.`;
  }
  if ((m = q.match(/^Hochgeladener Beleg \((.+), Seite (.+)\) wurde noch nicht gebucht\. Bitte Betrag \(EUR\), Datum und Richtung \(Ankauf 3200\/1000 oder Verkauf 1000\/8193\) prüfen\/eingeben:$/))) {
    return `Uploaded document (${m[1]}, page ${m[2]}) has not been booked yet. Please verify/enter the amount (EUR), date, and direction (Purchase 3200/1000 or Sale 1000/8193):`;
  }
  if ((m = q.match(/^Hochgeladener Ausgabenbeleg \((.+), Seite (.+)\) wurde noch nicht gebucht\. Bitte Betrag \(EUR\), Datum und Aufwandskonto wählen:$/))) {
    return `Uploaded expense receipt (${m[1]}, page ${m[2]}) has not been booked yet. Please enter the amount (EUR), date, and select an expense account:`;
  }
  if ((m = q.match(/^Wie hoch war der Kassenbestand \(1000\) am (.+)\? Bitte Anfangsbestand eingeben \(oder 0,00 € bestätigen\):$/))) {
    return `What was the cash balance (1000) on ${m[1]}? Please enter the opening balance (or confirm 0.00 €):`;
  }
  if (q.includes('Summenprüfung: Anfangsbestand')) {
    return q
      .replace('Summenprüfung: Anfangsbestand', 'Balance check: Opening balance')
      .replace('Bewegungen', 'movements')
      .replace('Kassenbuch zeigt Endbestand', 'cash book shows closing balance')
      .replace('eine Zeile fehlt oder ist falsch gelesen.', 'a line is missing or misread.');
  }

  return q;
}

const CHECK_LABELS_EN: Record<string, string> = {
  BANK_STATEMENT: 'Bank Statement (1200) Present',
  BANK_BALANCE: 'Bank 1200 = Statement (Opening → Closing)',
  TRANSIT_1360: 'Cash Transit 1360 = 0',
  KASSE_PLAUSIBLE: 'Cash Balance Never Negative',
  KASSE_SANITY: 'Month-End Cash Balance',
  UNUSED_BELEG: 'All Uploaded Receipts Booked / Verified',
  SOLL_HABEN: 'All Bookings Have Amount, Dr/Cr & Accounts',
  DATES_IN_MONTH: 'Document Date Within Booking Month',
  PLATFORM_1410_BALANCE: 'Clearing Account 1410 (Platforms ≈ 0 €)',
  FINANZBERICHT_VAT_SUM: 'Financial Reports VAT Sum = Total',
  DUPLICATE_VIN_3200: 'No Duplicate Vehicle Purchase (3200) Across Months',
  AMOUNT_MISMATCH: 'Payment Amount = Invoice Amount',
  CSV_KASSE_NON_NEGATIVE: 'CSV Check: Cash 1000 Never < 0 on Any Day',
  CSV_BANK_BALANCE: 'CSV Check: Bank 1200 Closing = Statement',
  CSV_RESOLVED_PRESENT: 'CSV Check: All Confirmed Decisions Exported',
  CSV_BELEGFELD2_VALID: 'CSV Check: Ref Field 2 ≤ 12 Chars & Valid',
  CSV_TRANSIT_1360: 'CSV Check: Cash Transit 1360 = 0.00 €',
  CSV_TEXT_LENGTH: 'CSV Check: Booking Text ≤ 60 Chars',
  CSV_SACHKONTEN_VALID: 'CSV Check: All Accounts Valid SKR03 / Sub-Ledger',
  CSV_SKR03_RULES: 'CSV Check: SKR03 Account Rules & Legal Form',
  CSV_ENCODING_VALID: 'CSV Check: Clean Windows-1252 Encoding',
};

function translateCheckFragmentEn(s: string): string {
  if (!s) return s;
  return s
    .replace(/^(\d+) Bankbuchungen$/, '$1 bank bookings')
    .replace(/^Nur Kassenbuch \(1000\)$/, 'Cash book only (1000)')
    .replace(/^fehlt$/, 'Missing')
    .replace(/^Kassenbuch-Export aktiv$/, 'Cash book export active')
    .replace(/^Kontoauszug des Monats hochgeladen$/, 'Monthly bank statement uploaded')
    .replace(/^Kontostand nicht lesbar$/, 'Balance unreadable')
    .replace(/\(Kasse ↔ Bank\)/g, '(Cash ↔ Bank)')
    .replace(/^Kasse ↔ Bank 1360 gebucht$/, 'Cash ↔ Bank 1360 booked')
    .replace(/Saldo /g, 'Closing ')
    .replace(/Ende /g, 'End ')
    .replace(/Netto /g, 'Net ')
    .replace(/Differenz /g, 'Diff ')
    .replace(/^\≥ 0,00 € \(inkl\. Anfangsbestand\)$/, '≥ 0.00 € (incl. opening balance)')
    .replace(/^≥ 0,00 € \(inkl\. Anfangsbestand\)$/, '≥ 0.00 € (incl. opening balance)')
    .replace(/^≤ 20\.000,00 € \(Prüfungsrisiko bei hohem Bar-Saldo\)$/, '≤ 20,000.00 € (audit risk on high cash balance)')
    .replace(
      /^Kassenbestand ist sehr hoch \(> 20\.000 €\) und ungebuchte Kassenbelege existieren! Export blockiert\.$/,
      'Cash balance is very high (> 20,000 €) and unbooked cash receipts exist! Export blocked.'
    )
    .replace(
      /^Kassenbestand ist sehr hoch \(> 20\.000 €\)\. Prüfen Sie, ob Belege für Barkäufe \(Fahrzeugeinkauf\) noch fehlen\.$/,
      'Cash balance is very high (> 20,000 €). Check whether receipts for cash vehicle purchases are missing.'
    )
    .replace(/^(\d+) ungebucht: /, '$1 unbooked: ')
    .replace(/^0 ungebucht$/, '0 unbooked')
    .replace(/^Ungebucht: /, 'Unbooked: ')
    .replace(/, S\. /g, ', p. ')
    .replace(/^(\d+) fehlerhaft$/, '$1 invalid')
    .replace(/^0 fehlerhaft$/, '0 invalid')
    .replace(/^(\d+) außerhalb$/, '$1 outside month')
    .replace(/^alle im Monat /, 'all in month ')
    .replace(/^≈ 0,00 € \(Online-Umsätze − Gebühren − Bankauszahlungen\)$/, '≈ 0.00 € (online sales − fees − payouts)')
    .replace(/Abweichung\(en\)/g, 'mismatch(es)')
    .replace(/^0 Abweichungen$/, '0 mismatches')
    .replace(/^(\d+) doppelt: /, '$1 duplicate: ')
    .replace(/^0 doppelte VINs auf 3200$/, '0 duplicate VINs on 3200')
    .replace(/Monat /g, 'Month ')
    .replace(/^Offene Posten aus Vormonaten ausgeglichen: (\d+)$/, 'Prior-month open items cleared: $1')
    .replace(/^(\d+) nicht über Debitor\/Kreditor gebucht$/, '$1 not booked via Debtor/Creditor')
    .replace(/^Zahlung auf offenen Posten muss Debitor\/Kreditor ausgleichen$/, 'Payment on open item must clear Debtor/Creditor')
    .replace(/^Belegbetrag = gebuchter Zahlungsbetrag$/, 'Receipt amount = booked payment amount')
    .replace(/^Vormonat (.+) offen$/, 'Prior month $1 open')
    .replace(/^Vormonat gesperrt oder Eröffnungssalden bestätigt$/, 'Prior month locked or opening balances confirmed')
    .replace(/^Bitte zuerst den Vormonat (.+) abschließen\/sperren oder Eröffnungssalden bestätigen\.$/, 'Please lock/complete prior month $1 or confirm opening balances first.')
    .replace(/^≥ 0,00 € an jedem Tag in der CSV$/, '≥ 0.00 € on every day in CSV')
    .replace(/^Am (.+) fällt Kasse 1000 in der CSV ins Minus \((.+)\)\.$/, 'On $1, Cash 1000 drops below zero in the CSV ($2).')
    .replace(/^Bank 1200 in der CSV ergibt (.+) statt Kontoauszug (.+)\.$/, 'Bank 1200 in CSV equals $1 instead of statement $2.')
    .replace(/^(\d+) fehlen$/, '$1 missing')
    .replace(/^0 fehlend$/, '0 missing')
    .replace(/^Fehlend in CSV: /, 'Missing in CSV: ')
    .replace(/\((\d+) Zeilen\)/g, '($1 rows)')
    .replace(/^alle ≤ 12 Zeichen, kein "KeineRechnung"$/, 'all ≤ 12 chars, no "KeineRechnung"')
    .replace(/^Geldtransit 1360 in der CSV ist nicht ausgeglichen \((.+)\)\.$/, 'Cash transit 1360 in CSV is not balanced ($1).')
    .replace(/^(\d+) zu lang$/, '$1 too long')
    .replace(/^alle ≤ 60 Zeichen$/, 'all ≤ 60 chars')
    .replace(/^(\d+) ungültig$/, '$1 invalid')
    .replace(/^alle gültige 4-\/5-stellige Konten$/, 'all valid 4-/5-digit accounts')
    .replace(/^(\d+) Verstoß\/Verstöße$/, '$1 violation(s)')
    .replace(/^0 Verstöße gegen SKR03-Kontenregeln$/, '0 SKR03 rule violations')
    .replace(/^(\d+) Zeilen mit U\+FFFD$/, '$1 rows with U+FFFD')
    .replace(/^0 Zeilen mit U\+FFFD$/, '0 rows with U+FFFD')
    .replace(/^Zeilen mit U\+FFFD: /, 'Rows with U+FFFD: ');
}

function translateCheckHintDe(s: string): string {
  const exactDe: Record<string, string> = {
    'Upload the bank statement (Kontoauszug) of this month first.':
      'Bitte laden Sie zuerst den Kontoauszug dieses Monats hoch.',
    'A bank line is missing or duplicated. Re-upload the complete bank statement.':
      'Eine Bankzeile fehlt oder ist doppelt. Bitte den vollständigen Kontoauszug erneut hochladen.',
    'Opening/closing balance could not be read from the statement — please verify manually.':
      'Anfangs-/Endsaldo konnte nicht gelesen werden — bitte manuell prüfen.',
    'Every bank withdrawal needs exactly one cash deposit (and vice versa).':
      'Jede Barabhebung benötigt genau eine Kassen-Einzahlung (und umgekehrt).',
    'Cash went negative — check opening cash balance or missing deposits.':
      'Kasse wurde negativ — bitte Anfangsbestand oder fehlende Einzahlungen prüfen.',
  };
  return exactDe[s] || s;
}

export function translateCheck(check: ControlCheck, isDe: boolean): {
  label: string;
  value: string;
  footerText: string;
} {
  if (isDe) {
    const hintDe = check.hint ? translateCheckHintDe(check.hint) : undefined;
    return {
      label: check.label,
      value: check.value,
      footerText: hintDe || `Soll: ${check.expected}`,
    };
  }

  let labelEn = CHECK_LABELS_EN[check.id] || check.label;
  let m: RegExpMatchArray | null;
  if ((m = check.label.match(/^Offene Posten aus Vormonaten ausgeglichen: (\d+)$/))) {
    labelEn = `Prior-Month Open Items Cleared: ${m[1]}`;
  } else if ((m = check.label.match(/^Monatsreihenfolge: Vormonat (.+) gesperrt oder Eröffnungssalden erfasst$/))) {
    labelEn = `Month Sequence: Prior Month ${m[1]} Locked or Opening Balances Set`;
  }

  const valueEn = translateCheckFragmentEn(check.value);
  const expectedEn = translateCheckFragmentEn(check.expected);
  const hintEn = check.hint ? translateCheckFragmentEn(check.hint) : undefined;

  return {
    label: labelEn,
    value: valueEn,
    footerText: hintEn || `Target: ${expectedEn}`,
  };
}

export function translateBlockReasons(reasons: string[], isDe: boolean): string[] {
  if (isDe) {
    return reasons.map((r) =>
      r
        .replace(/^(\d+) item\(s\) need review$/, '$1 Position(en) erfordern Prüfung')
        .replace(/\(expected (.+)\)$/, '(Soll: $1)')
    );
  }

  return reasons.map((r) => {
    if (/^\d+ item\(s\) need review$/.test(r)) return r;
    const m = r.match(/^(.+?): (.+) \(expected (.+)\)$/);
    if (m) {
      const rawLabel = m[1];
      let labelEn = rawLabel;
      for (const [, v] of Object.entries(CHECK_LABELS_EN)) {
        void v;
      }
      const labelMap: Record<string, string> = {
        'Kontoauszug (1200) vorhanden': 'Bank Statement (1200) Present',
        'Bank 1200 = Kontoauszug (alter → neuer Kontostand)': 'Bank 1200 = Statement',
        'Geldtransit 1360 = 0': 'Cash Transit 1360 = 0',
        'Kassenbestand am Monatsende': 'Month-End Cash Balance',
        'Alle hochgeladenen Belege gebucht / geprüft': 'All Uploaded Receipts Booked',
        'Alle Buchungen mit Betrag, S/H, Konto & Gegenkonto': 'Valid Booking Fields',
      };
      if (labelMap[rawLabel]) labelEn = labelMap[rawLabel];
      else if (rawLabel.startsWith('Offene Posten aus Vormonaten')) labelEn = 'Prior-Month Open Items';
      else if (rawLabel.startsWith('Monatsreihenfolge:')) labelEn = 'Month Sequence';
      else if (rawLabel.startsWith('CSV-Prüfung:')) labelEn = rawLabel.replace('CSV-Prüfung:', 'CSV Check:');

      return `${labelEn}: ${translateCheckFragmentEn(m[2])} (expected ${translateCheckFragmentEn(m[3])})`;
    }
    return translateCheckFragmentEn(r);
  });
}
