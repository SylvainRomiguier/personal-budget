<script lang="ts">
/** Option partagée des combobox (exportée pour les composants qui les consomment). */
export interface ComboboxOption {
  id: string;
  label: string;
  groupLabel?: string;
}
</script>

<script setup lang="ts">
/**
 * Combobox de recherche fuzzy (SPEC F2) — remplace les <select> natifs
 * « Enveloppe » / « Compte destination » du registre.
 *
 * - Filtrage live par sous-séquence (utils/fuzzy.ts), insensible casse/accents ;
 * - pattern WAI-ARIA combobox complet : ↑↓ bouclent, Entrée sélectionne,
 *   Échap/blur/Tab rétablit la sélection, aria-activedescendant ;
 * - dropdown téléporté dans document.body (position: fixed) pour ne jamais
 *   être rogné par un conteneur overflow (ex. .register-scroll) ;
 * - se ferme au scroll/resize (position figée, pas de repositionnement) ;
 * - v-model : '' = aucune sélection (miroir de l'option « — enveloppe — ») ;
 * - mode « saisie libre » (prop allowFreeEntry) : la valeur validée est le texte tapé
 *   (trimé), aligné sur l'écriture d'une option existante en cas de correspondance
 *   insensible casse/accents — utilisé pour le « Bénéficiaire » (nouveau par défaut).
 */
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { fuzzyFilter, normalize } from '../utils/fuzzy.js';

type Row =
  | { kind: 'option'; key: string; opt: ComboboxOption; index: number; optionId: string }
  | { kind: 'group'; key: string; label: string }
  | { kind: 'no-result'; key: string };

const props = defineProps<{
  options: ComboboxOption[];
  modelValue: string; // '' = aucune sélection
  /** Nom accessible du contrôle (rendu en aria-label sur l'input et le listbox).
 *  Prop « label » (pas « ariaLabel ») : Volar/vue-tsc traite les attributs aria-*
 *  comme des attributs natifs de transmission et ne les apparie pas aux props. */
  label: string;
  emptyLabel?: string;
  /** Saisie libre : valider (Entrée sans option surlignée, blur, Tab, clic extérieur)
   *  enregistre le texte tapé comme valeur ; Échap annale toujours. */
  allowFreeEntry?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'change', value: string): void;
}>();

const uid = useId();
const listboxId = `${uid}-listbox`;
const optionId = (index: number): string => `${uid}-o${index}`;

const open = ref(false);
const query = ref('');
const activeIndex = ref(-1);
/** Saisie libre : distingue « focus sans frappe » (blur/Tab = aucune émission, comme
 *  le rétablissement non-libre) d'une frappe réelle (blur/Tab = commit du texte). */
const touched = ref(false);
const inputEl = ref<HTMLInputElement | null>(null);
const dropdownEl = ref<HTMLUListElement | null>(null);
const dropdownPos = ref<{ top: number; left: number; width: number } | null>(null);

/** Texté de l'input : la requête tant que le dropdown est ouvert ; sinon le libellé
 *  sélectionné (ou emptyLabel quand rien n'est choisi — comme l'option « — enveloppe — »).
 *  En saisie libre, une valeur absente des options s'affiche brute (nouveau bénéficiaire). */
const displayText = computed(() => {
  if (open.value) return query.value;
  if (props.modelValue === '') return props.emptyLabel ?? '';
  return props.options.find((o) => o.id === props.modelValue)?.label ?? props.modelValue;
});

/** Filtrage live : sous-séquence sur le label uniquement (AC-F2.4). */
const filtered = computed(() => fuzzyFilter(props.options, query.value, (o) => o.label));

/** Liste navigable au clavier : entrée « aucune sélection » en tête quand la requête est vide. */
const listOptions = computed(() => {
  if (query.value.trim() === '' && props.emptyLabel !== undefined) {
    return [{ id: '', label: props.emptyLabel }, ...filtered.value];
  }
  return filtered.value;
});

/** Lignes rendues : en-têtes de groupe non sélectionnables + options (+ « Aucun résultat »). */
const rows = computed<Row[]>(() => {
  const out: Row[] = [];
  let lastGroup: string | undefined;
  listOptions.value.forEach((opt, index) => {
    if (opt.groupLabel !== undefined && opt.groupLabel !== lastGroup) {
      out.push({ kind: 'group', key: `g-${index}-${opt.groupLabel}`, label: opt.groupLabel });
      lastGroup = opt.groupLabel;
    }
    out.push({ kind: 'option', key: optionId(index), opt, index, optionId: optionId(index) });
  });
  // En saisie libre, le texte tapé est déjà une valeur valide : pas de « Aucun résultat ».
  if (out.length === 0 && query.value.trim() !== '' && !props.allowFreeEntry) {
    out.push({ kind: 'no-result', key: 'no-result' });
  }
  return out;
});

function openDropdown(): void {
  if (open.value) return;
  query.value = '';
  activeIndex.value = -1;
  touched.value = false;
  open.value = true;
  positionDropdown();
}

/** Fermeture avec rétablit : la sélection courante (modelValue) reste affichée. */
function closeDropdown(): void {
  if (!open.value) return;
  open.value = false;
  query.value = '';
  activeIndex.value = -1;
  touched.value = false;
}

/** Saisie libre : valide le texte tapé (trimé) comme valeur ; s'il correspond à une option
 *  existante en ignorant casse/accents, on s'aligne sur son id (écriture canonique). */
function commitFree(): void {
  const text = query.value.trim();
  const match =
    text === '' ? undefined : props.options.find((o) => normalize(o.label) === normalize(text));
  const next = text === '' ? '' : match ? match.id : text;
  emit('update:modelValue', next);
  emit('change', next);
  open.value = false;
  query.value = '';
  activeIndex.value = -1;
  touched.value = false;
}

/** Fermeture des chemins « sortie du contrôle » (blur, Tab, clic extérieur, scroll) :
 *  en mode saisie libre et après frappe, valide le texte tapé ; sans frappe (ou hors
 *  saisie libre), rétablit la sélection. */
function closeForCommit(): void {
  if (props.allowFreeEntry && open.value && touched.value) {
    commitFree();
    return;
  }
  closeDropdown();
}

function positionDropdown(): void {
  const rect = inputEl.value?.getBoundingClientRect();
  if (!rect) return;
  dropdownPos.value = { top: rect.bottom + 2, left: rect.left, width: rect.width };
}

function selectOption(opt: ComboboxOption): void {
  emit('update:modelValue', opt.id);
  emit('change', opt.id);
  closeDropdown();
}

function onInput(e: Event): void {
  query.value = (e.target as HTMLInputElement).value;
  activeIndex.value = -1;
  touched.value = true;
}

function moveActive(delta: number): void {
  const n = listOptions.value.length;
  if (n === 0) return;
  if (delta > 0) activeIndex.value = (activeIndex.value + 1) % n;
  else activeIndex.value = activeIndex.value <= 0 ? n - 1 : activeIndex.value - 1;
  void nextTick(scrollActiveIntoView);
}

function scrollActiveIntoView(): void {
  if (activeIndex.value < 0) return;
  const el = dropdownEl.value?.querySelector<HTMLElement>(`[data-option-index="${activeIndex.value}"]`);
  el?.scrollIntoView?.({ block: 'nearest' });
}

function onKeydown(e: KeyboardEvent): void {
  switch (e.key) {
    case 'ArrowDown':
    case 'ArrowUp':
      e.preventDefault();
      if (!open.value) openDropdown();
      else moveActive(e.key === 'ArrowDown' ? 1 : -1);
      break;
    case 'Enter':
      e.preventDefault();
      if (!open.value) {
        openDropdown();
        break;
      }
      if (props.allowFreeEntry) {
        // Saisie libre : Entrée valide le texte tapé, sauf option surlignée par les flèches.
        // Sans frappe ni option surlignée : rien à valider (ne pas effacer la valeur).
        if (activeIndex.value >= 0) selectOption(listOptions.value[activeIndex.value]!);
        else if (touched.value) commitFree();
        break;
      }
      if (listOptions.value.length > 0) {
        selectOption(listOptions.value[activeIndex.value >= 0 ? activeIndex.value : 0]!);
      }
      break;
    case 'Escape':
      if (open.value) {
        e.preventDefault();
        closeDropdown();
      }
      break;
    case 'Tab':
      closeForCommit(); // saisie libre : valide ; sinon rétablit la sélection
      break;
  }
}

/** Clic extérieur : fermeture (le clic sur une option est géré par @mousedown.prevent). */
function onDocumentMousedown(e: MouseEvent): void {
  const target = e.target as Node | null;
  if (!target) return;
  if (inputEl.value?.contains(target)) return;
  if (dropdownEl.value?.contains(target)) return;
  closeForCommit();
}

/** Scroll/resize ferme le dropdown (position fixed figée — AC-F2.9) ; le scroll interne
 *  de la liste du dropdown est ignoré. */
function onScrollCapture(e: Event): void {
  if (dropdownEl.value && e.target instanceof Node && dropdownEl.value.contains(e.target)) return;
  closeForCommit();
}

watch(open, (isOpen) => {
  if (isOpen) {
    document.addEventListener('mousedown', onDocumentMousedown, true);
    window.addEventListener('scroll', onScrollCapture, true);
    window.addEventListener('resize', closeForCommit);
  } else {
    document.removeEventListener('mousedown', onDocumentMousedown, true);
    window.removeEventListener('scroll', onScrollCapture, true);
    window.removeEventListener('resize', closeDropdown);
  }
});

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocumentMousedown, true);
  window.removeEventListener('scroll', onScrollCapture, true);
  window.removeEventListener('resize', closeForCommit);
});
</script>

<template>
  <input
    ref="inputEl"
    type="text"
    class="fuzzy-input"
    :value="displayText"
    role="combobox"
    :aria-label="label"
    :aria-expanded="open"
    :aria-controls="open ? listboxId : undefined"
    :aria-activedescendant="open && activeIndex >= 0 ? optionId(activeIndex) : undefined"
    aria-autocomplete="list"
    autocomplete="off"
    spellcheck="false"
    :placeholder="open ? 'Rechercher…' : undefined"
    @focus="openDropdown"
    @input="onInput"
    @keydown="onKeydown"
    @blur="closeForCommit"
  />
  <Teleport to="body">
    <ul
      v-if="open"
      :id="listboxId"
      ref="dropdownEl"
      class="fuzzy-dropdown"
      role="listbox"
      :aria-label="label"
      :style="
        dropdownPos
          ? { top: `${dropdownPos.top}px`, left: `${dropdownPos.left}px`, width: `${dropdownPos.width}px` }
          : undefined
      "
    >
      <template v-for="row in rows" :key="row.key">
        <li v-if="row.kind === 'group'" class="fuzzy-group" role="presentation">{{ row.label }}</li>
        <li v-else-if="row.kind === 'no-result'" class="fuzzy-no-result" role="presentation">Aucun résultat</li>
        <li
          v-else
          :id="row.optionId"
          role="option"
          :data-option-index="row.index"
          :aria-selected="row.index === activeIndex"
          @mousedown.prevent="selectOption(row.opt)"
          @mouseenter="activeIndex = row.index"
        >
          {{ row.opt.label }}
        </li>
      </template>
    </ul>
  </Teleport>
</template>

<style scoped>
/* L'input hérite des styles globaux input (App.vue) ; il remplit sa cellule comme un select. */
.fuzzy-input { width: 100%; min-width: 0; box-sizing: border-box; }
.fuzzy-dropdown {
  position: fixed; z-index: 1000; margin: 0; padding: 4px; list-style: none;
  background: var(--glass-bg-strong); backdrop-filter: blur(var(--glass-blur));
  color: var(--text); border: 1px solid var(--glass-border);
  border-radius: var(--glass-radius); box-shadow: var(--glass-shadow-sm);
  max-height: 280px; overflow-y: auto;
}
.fuzzy-dropdown li[role='option'] { padding: 6px 8px; border-radius: 6px; cursor: pointer; font-size: 0.95rem; }
.fuzzy-dropdown li[role='option'][aria-selected='true'] { background: var(--cell-hover); }
.fuzzy-group { padding: 6px 8px 2px; font-size: 0.75rem; font-weight: 600; color: var(--muted); }
.fuzzy-no-result { padding: 6px 8px; font-size: 0.9rem; color: var(--muted); }
</style>