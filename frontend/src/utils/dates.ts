/** Utilitaires de dates (mois civil, navigation) — purs, testables. */

const MONTH_RE = /^(\d{4})-(\d{2})$/;

export function currentMonthKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function currentDateKey(now: Date = new Date()): string {
  return `${currentMonthKey(now)}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Décale un mois civil de `delta` mois (négatif = arrière). */
export function shiftMonth(monthKey: string, delta: number): string {
  const m = MONTH_RE.exec(monthKey);
  if (!m) throw new Error(`Mois invalide : ${monthKey}`);
  const year = Number.parseInt(m[1]!, 10);
  const month = Number.parseInt(m[2]!, 10);
  const total = year * 12 + (month - 1) + delta;
  const y = Math.floor(total / 12);
  const mo = (total % 12) + 1;
  return `${y}-${String(mo).padStart(2, '0')}`;
}

/** Libellé français d'un mois : "décembre 2026". */
export function monthLabel(monthKey: string): string {
  const m = MONTH_RE.exec(monthKey);
  if (!m) return monthKey;
  const year = Number.parseInt(m[1]!, 10);
  const month = Number.parseInt(m[2]!, 10);
  const label = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
  return label;
}

/** Libellé français court d'un mois : "déc. 2026". */
export function shortMonthLabel(monthKey: string): string {
  const m = MONTH_RE.exec(monthKey);
  if (!m) return monthKey;
  const year = Number.parseInt(m[1]!, 10);
  const month = Number.parseInt(m[2]!, 10);
  const label = new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
  return `${label} ${year}`;
}

/** Libellé d'axe de chart : « déc. '24 » (façon YNAB4). */
export function axisMonthLabel(monthKey: string): string {
  const m = MONTH_RE.exec(monthKey);
  if (!m) return monthKey;
  const year = Number.parseInt(m[1]!, 10);
  const month = Number.parseInt(m[2]!, 10);
  const label = new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
  return `${label} '${String(year).slice(2)}`;
}

/** Dernier jour du mois civil (YYYY-MM-DD). */
export function lastDayOfMonth(monthKey: string): string {
  const m = MONTH_RE.exec(monthKey);
  if (!m) throw new Error(`Mois invalide : ${monthKey}`);
  const year = Number.parseInt(m[1]!, 10);
  const month = Number.parseInt(m[2]!, 10);
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${monthKey}-${String(day).padStart(2, '0')}`;
}