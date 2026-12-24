/**
 * Recherche fuzzy « sous-séquence » — maison, sans dépendance (SPEC F1).
 * Chaque caractère de la requête doit apparaître dans le texte dans l'ordre,
 * pas nécessairement contigu : « crfr » → « Carrefour », « cp » → « Courses ».
 * Insensible à la casse et aux accents ; `œ` est mappé sur `oe` (la NFD ne le décompose pas).
 */

const COMBINING_MARKS = /[\u0300-\u036f]/g;

/** Mémoïisation de normalize : les libellés d'options (bénéficiaires, enveloppes) sont des
 *  chaînes stables — sans cache, chaque frappe re-normalisait tous les labels (des milliers
 *  de NFD par frappe → sensation de lenteur). Borne de taille simple (clear intégral). */
const normalizeCache = new Map<string, string>();
const NORMALIZE_CACHE_MAX = 20000;

/** Minuscules + suppression des diacritiques ; mapping explicite œ → oe. */
export function normalize(s: string): string {
  const hit = normalizeCache.get(s);
  if (hit !== undefined) return hit;
  const out = s
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .normalize('NFD')
    .replace(COMBINING_MARKS, '');
  if (normalizeCache.size >= NORMALIZE_CACHE_MAX) normalizeCache.clear();
  normalizeCache.set(s, out);
  return out;
}

/** Sous-séquence : chaque caractère de `nq` (déjà normalisé) apparaît dans `text` (normalisé
 *  via cache), dans l'ordre. */
function matchNormalized(nq: string, text: string): boolean {
  if (nq.length === 0) return true;
  const t = normalize(text);
  let i = 0;
  for (const ch of t) {
    if (ch === nq[i]) i += 1;
    if (i === nq.length) return true;
  }
  return i === nq.length;
}

/** true si chaque caractère de `query` apparaît dans `text`, dans l'ordre (après normalisation).
 *  Query vide ou blanche → true (tout correspond). */
export function fuzzyMatch(query: string, text: string): boolean {
  return matchNormalized(normalize(query.trim()), text);
}

/** Filtre `items` sur les labels via fuzzyMatch ; ordre d'origine conservé (pas de re-classement).
 *  Query vide ou blanche → copie de `items`. La requête est normalisée UNE fois (et non par item). */
export function fuzzyFilter<T>(items: readonly T[], query: string, labelOf: (item: T) => string): T[] {
  const nq = normalize(query.trim());
  if (nq.length === 0) return [...items];
  return items.filter((item) => matchNormalized(nq, labelOf(item)));
}