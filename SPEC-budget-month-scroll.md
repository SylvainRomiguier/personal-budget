# SPEC — Budget month scroll (fix/budget-month-scroll)

> Version : 1.0
> Date : 2026-12-19
> Auteur : Sylvain + assistant Pi
> Statut : **approuvée par l'utilisateur — implémentée (tests verts, typecheck/build propres)**
> Branche : `fix/budget-month-scroll` (depuis `master`), travail isolé dans le worktree
> `../personal-budget-budget-month-scroll` — les autres branches sont travaillées en parallèle.
> Complète : `specifications.md` v2.0 (FR-6 : grille glissante 13 mois) et `SPEC.md` (changement
> « registre CRUD », déjà implémenté — non touché par celui-ci).

## 1. Objective

Corriger la navigation par mois de la vue Budget (`/budget`), dont le comportement est erratique :

1. **Clic sur un mois de la barre de mois** : le mois cliqué doit **toujours** devenir la première
   colonne (à gauche), suivie des 12 mois suivants — fenêtre de 13 mois au total
   (`WINDOW_MONTHS = 13` inchangé, mois courant inclus dans les 13).
2. **Flèches ◀ ▶ de la barre de mois** : doivent glisser la fenêtre d'**un mois** (et non d'un an).
3. **Boutons ‹ › de la toolbar** : supprimés (redondants une fois (2) corrigé) ; le titre `<h1>`
   affichant la plage (« Budget — X → Y ») est conservé et suit la fenêtre.

**Utilisateur cible** : Sylvain, utilisateur unique, UI française, app locale. **Backend : aucun
changement.**

### Racines du bug (vérifiées dans `frontend/src/views/BudgetView.vue`)

| # | Racine | Symptôme |
|---|--------|----------|
| R1 | `selectMonthTab(m)` ne déplace la fenêtre que si `!months.value.includes(m)` : un mois déjà visible ne déplace rien (simple highlight), un mois hors fenêtre fait sauter la fenêtre | clics erratiques sur la barre de mois |
| R2 | les flèches ◀ ▶ de la barre de mois appellent `changeYear(±1)` (saut d'un an) | navigation trop brutale |
| R3 | `rows` est dérivé de `budgets[focusedMonth]` ; `loadWindow()` remplace `budgets` par les seuls mois de la fenêtre — si `focusedMonth` quitte la fenêtre (glissement long), `rows` devient vide et la grille se vide | grille corps vide après plusieurs clics ▶ |

## 2. Acceptance criteria

- **AC1** : cliquer n'importe quel mois de la barre de mois le place en **première colonne** ;
  13 colonnes mois affichées, de `m` à `shiftMonth(m, 12)`.
- **AC2** : ◀ glisse la fenêtre d'un mois en arrière, ▶ d'un mois en avant ; la première colonne
  suit ; en franchissant une frontière d'année, la barre de mois (onglets + cellule d'année) se
  re-rend pour la nouvelle année (comportement actuel de `yearOfWindow`, conservé).
- **AC3** : les boutons ‹ › de la toolbar n'existent plus ; le `<h1>` « Budget — X → Y » reste et
  reflète la fenêtre.
- **AC4** : le mois ciblé (`focusedMonth`, highlight bleu + onglet actif) reste **toujours dans la
  fenêtre** après un glissement : s'il est chassé hors fenêtre, il est replié sur la première colonne
  (`windowStart`). La grille ne se vide jamais.
- **AC5** : suite de tests frontend verte (dont nouveaux tests §6), `npm run typecheck` propre,
  `npm run build` propre.

## 3. Commands

| Tâche | Commande |
|-------|----------|
| Tests frontend uniquement | `cd frontend && npm test` |
| Tests backend + frontend | `npm test` (racine du worktree) |
| Typecheck (backend + frontend) | `npm run typecheck` (racine) |
| Build | `npm run build` (racine) |
| Dev | `npm run dev` (racine) |

## 4. Project structure

| Fichier | Action |
|---------|--------|
| `frontend/src/views/BudgetView.vue` | **Edit** : R1–R3 (voir §5) |
| `frontend/test/budget-view.spec.ts` | **Edit** : nouveaux tests navigation (§6), ajustement du test existant « › décale la fenêtre d'un mois » |
| `frontend/src/utils/dates.ts` | **Untouched** (`shiftMonth` est correct et déjà testé) |
| `frontend/src/stores/budget.ts` | **Untouched** |
| backend, autres vues | **Untouched** |

## 5. Code style / changes

Même fichier, corrections ciblées — pas de refonte :

```ts
// R1 — le mois cliqué devient TOUJOURS la première colonne (plus de condition)
function selectMonthTab(m: string): void {
  windowStart.value = m;
  focusedMonth.value = m;
  void loadWindow();
}

// R3 — après un glissement, le mois ciblé reste dans la fenêtre
function slide(delta: number): void {
  windowStart.value = shiftMonth(windowStart.value, delta);
  if (!months.value.includes(focusedMonth.value)) focusedMonth.value = windowStart.value;
  void loadWindow();
}

// R2 — changeYear() supprimé (code mort) ; les flèches ◀ ▶ de la barre de mois :
// <button class="month-arrow" aria-label="Mois précédent" @click="slide(-1)">◀</button>
// <button class="month-arrow" aria-label="Mois suivant" @click="slide(1)">▶</button>
```

- Suppression des boutons `‹` / `›` du `.month-nav` (le `<h1>` reste).
- Renommage cosmétique de la classe CSS `.year-arrow` → `.month-arrow` (template + 2 règles
  scoped) : la classe ne doit pas mentir sur le comportement.
- Conventions existantes respectées : TypeScript strict, NOMME en camelCase, labels UI en français,
  `aria-label` descriptifs.

## 6. Testing strategy

Vitest + `@vue/test-utils` (mock `api/client.js` déjà en place dans `budget-view.spec.ts`).
Nouveaux tests dans `frontend/test/budget-view.spec.ts`, describe « navigation par mois » :

1. **AC1** : clic sur un onglet de mois (ex. le 3ᵉ) → `labels[0] === shortMonthLabel(m)` et
   `labels.length === 13` ; `api.getBudget` appelé avec `m` comme premier mois rechargé.
2. **AC1 (cas limite R1)** : clic sur un mois déjà visible dans la fenêtre → il devient aussi
   première colonne (avant le fix : rien ne bougeait).
3. **AC2** : clic ▶ → première colonne = `shiftMonth(CURRENT, 1)` ; clic ◀ →
   `shiftMonth(CURRENT, -1)` ; le test existant « › décale la fenêtre d'un mois » est repris avec
   le sélecteur de la barre de mois (`aria-label="Mois suivant"`).
4. **AC3** : `.month-nav` ne contient plus aucun `button` ; le `<h1>` contient toujours la plage.
5. **AC4** : après 14 clics ▶ successifs, les lignes d'enveloppes (`.label-link`) sont toujours
   rendues (grille non vidée).
6. Non-régression : toute la suite `frontend/test/*.spec.ts` reste verte ; `vue-tsc` propre.

## 7. Boundaries

- **Always** : travailler uniquement dans le worktree `../personal-budget-budget-month-scroll`
  (branche `fix/budget-month-scroll`) ; lancer tests + typecheck avant chaque commit ; commits
  atomiques avec message conventionné (`fix(ui): …`).
- **Ask first** : toute modification de `WINDOW_MONTHS`, du nombre/affichage d'onglets de la barre
  de mois, du comportement des en-têtes de colonnes de la grille (`focusMonth`), ou du backend.
- **Never** : committer sur `master` ou une autre branche ; toucher au checkout principal
  (`refacto/ui-ux`, modifications non commitées d'un autre agent) ni aux autres worktrees ;
  supprimer des tests existants sans approval.

## 8. Success criteria

- AC1–AC5 vérifiés (tests + vérification manuelle `npm run dev` par Sylvain).
- Suite complète `npm test` verte, typecheck propre.

## 9. Open questions

- Aucune bloquante. Décisions prises avec Sylvain : fenêtre = 13 mois (mois cliqué inclus),
  flèches de la barre de mois = glissement d'un mois, boutons ‹ › toolbar supprimés.
- **Hypothèse confirmée par l'utilisateur** : les libellés de mois **dans l'en-tête de la grille**
  (colonnes collantes) restent de simples « cibler/highlight » (`focusMonth`), sans déplacement de
  fenêtre — seule la barre de mois au-dessus de la grille déplace la fenêtre.
