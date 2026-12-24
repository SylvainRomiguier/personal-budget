/**
 * Recherche fuzzy « sous-séquence » — maison, sans dépendance (SPEC F1).
 * Chaque caractère de la requête doit apparaître dans le texte dans l'ordre,
 * pas nécessairement contigu : « crfr » → « Carrefour », « cp » → « Courses ».
 * Insensible à la casse et aux accents ; `œ` est mappé sur `oe` (la NFD ne le décompose pas).
 */

const COMBINING_MARKS = /[\u0300-\u036f]/g;

/** Minuscules + suppression des diacritiques ; mapping explicite œ → oe. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .normalize('NFD')
    .replace(COMBINING_MARKS, '');
}

/** true si chaque caractère de `query` apparaît dans `text`, dans l'ordre (après normalisation).
 *  Query vide ou blanche → true (tout correspond). */
export function fuzzyMatch(query: string, text: string): boolean {
  const q = normalize(query.trim());
  if (q.length === 0) return true;
  const t = normalize(text);
  let i = 0;
  for (const ch of t) {
    if (ch === q[i]) i += 1;
    if (i === q.length) return true;
  }
  return i === q.length; // q vide traité ci-dessus ; sinon i < q.length → false
}

/** Filtre `items` sur les labels via fuzzyMatch ; ordre d'origine conservé (pas de re-classement).
 *  Query vide ou blanche → copie de `items`. */
export function fuzzyFilter<T>(items: readonly T[], query: string, labelOf: (item: T) => string): T[] {
  if (query.trim().length === 0) return [...items];
  return items.filter((item) => fuzzyMatch(query, labelOf(item)));
}