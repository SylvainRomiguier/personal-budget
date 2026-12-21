/**
 * Parser pur de l'export registre YNAB4 (CSV tabulé, UTF-8 BOM, montants français,
 * dates dd/mm/yyyy). Aucune IO : le texte arrive déjà lu.
 */

export interface RegisterRow {
  accountName: string;
  date: string; // YYYY-MM-DD
  payee: string;
  category: string; // enveloppe YNAB4 (peut être vide)
  masterCategory: string; // groupe YNAB4 (peut être vide)
  memo: string;
  outflowMins: number; // grandeur positive (0 si absent)
  inflowMins: number; // grandeur positive (0 si absent)
  cleared: boolean; // colonne Cleared : U = non réglée, R/C = réglée
}

const MONTHS_FR: Record<string, string> = {
  janvier: '01', février: '02', mars: '03', avril: '04', mai: '05', juin: '06',
  juillet: '07', août: '08', septembre: '09', octobre: '10', novembre: '11', décembre: '12',
};

/** « -4 058,25€ » / « 392,42€ » → centimes entiers signés. */
export function parseFrenchMoney(text: string): number {
  const cleaned = text.replace(/€/g, '').replace(/[\s\u202f\u00a0]/g, '').trim();
  if (cleaned === '' || cleaned === '-') return 0;
  const negative = cleaned.startsWith('-');
  const body = negative ? cleaned.slice(1) : cleaned;
  const [intPart, fracPart] = body.split(',');
  const whole = intPart === '' ? 0 : Number(intPart);
  const frac = fracPart === undefined ? 0 : Number(fracPart.padEnd(2, '0').slice(0, 2));
  if (Number.isNaN(whole) || Number.isNaN(frac)) throw new Error(`Montant illisible : « ${text} »`);
  const mins = whole * 100 + frac;
  return negative ? -mins : mins;
}

/** « 09/03/2016 » → « 2016-03-09 ». */
export function parseFrenchDate(text: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) throw new Error(`Date illisible : « ${text} » (dd/mm/yyyy attendu)`);
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** « mars 2016 » → « 2016-03 ». */
export function parseFrenchMonth(text: string): string {
  const m = /^([^\s]+)\s+(\d{4})$/.exec(text.trim().toLowerCase());
  if (!m) throw new Error(`Mois illisible : « ${text} »`);
  const month = MONTHS_FR[m[1]!];
  if (!month) throw new Error(`Mois inconnu : « ${text} »`);
  return `${m[2]}-${month}`;
}

export function splitCsvLine(line: string): string[] {
  // CSV tabulé avec guillemets doubles ; pas de guillemets imbriqués dans les exports YNAB4.
  const out: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === '\t') {
      out.push(field);
      field = '';
    } else {
      field += ch;
    }
  }
  out.push(field);
  return out;
}

/** Découpe le registre YNAB4 en lignes typées. Lève sur en-tête/montants/dates invalides. */
export function parseRegister(text: string): RegisterRow[] {
  const body = text.replace(/^\uFEFF/, '');
  const lines = body.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];
  const header = splitCsvLine(lines[0]!);
  const col = (name: string): number => {
    const i = header.indexOf(name);
    if (i === -1) throw new Error(`Colonne attendue absente : « ${name} »`);
    return i;
  };
  const cAccount = col('Account');
  const cDate = col('Date');
  const cPayee = col('Payee');
  const cCategory = col('Category');
  const cMaster = col('Master Category');
  const cMemo = col('Memo');
  const cOutflow = col('Outflow');
  const cInflow = col('Inflow');
  const cCleared = col('Cleared');

  return lines.slice(1).map((line) => {
    const f = splitCsvLine(line);
    const clearedRaw = (f[cCleared] ?? '').trim();
    return {
      accountName: (f[cAccount] ?? '').trim(),
      date: parseFrenchDate(f[cDate] ?? ''),
      payee: (f[cPayee] ?? '').trim(),
      category: (f[cCategory] ?? '').trim(),
      masterCategory: (f[cMaster] ?? '').trim(),
      memo: (f[cMemo] ?? '').trim(),
      outflowMins: Math.abs(parseFrenchMoney(f[cOutflow] ?? '')),
      inflowMins: Math.abs(parseFrenchMoney(f[cInflow] ?? '')),
      cleared: clearedRaw !== 'U',
    };
  });
}
