/**
 * SPEC F2 — FuzzyCombobox : filtrage live, navigation clavier (↑↓ bouclent,
 * Entrée sélectionne), rétablit sur Échap/blur/clic extérieur, groupes non
 * sélectionnables, « Aucun résultat », attributs ARIA combobox.
 *
 * Chaque interaction mutante est suivie d'un `await flushPromises()` : le rendu
 * Vue est asynchrone (job planifié en microtask) et le dropdown est téléporté.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import FuzzyCombobox from '../src/components/FuzzyCombobox.vue';

interface Opt {
  id: string;
  label: string;
  groupLabel?: string;
}

const grouped: Opt[] = [
  { id: 'c1', label: 'Courses', groupLabel: 'Vie courante' },
  { id: 'c2', label: 'Carburant', groupLabel: 'Vie courante' },
  { id: 'c3', label: 'Loyer', groupLabel: 'Logement' },
  { id: 'c4', label: 'Loisirs', groupLabel: 'Plaisir' },
];
const flat: Opt[] = [
  { id: 'a1', label: 'Courant' },
  { id: 'a2', label: 'Épargne' },
];

let wrapper: ReturnType<typeof mount> | null = null;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

function mountBox(props: Record<string, unknown>) {
  wrapper = mount(FuzzyCombobox, {
    props: { options: grouped, modelValue: '', label: 'Enveloppe', emptyLabel: '— enveloppe —', ...props },
    attachTo: document.body,
  });
  return wrapper;
}

const input = (): HTMLInputElement => document.querySelector('input[role="combobox"]') as HTMLInputElement;
const listbox = (): HTMLUListElement | null => document.querySelector('ul[role="listbox"]');
const options = (): HTMLElement[] => Array.from(document.querySelectorAll('li[role="option"]'));
const optionTexts = (): string[] => options().map((li) => (li.textContent ?? '').trim());

/** Ouvre le dropdown (focus) et attend le rendu. */
async function openBox(): Promise<void> {
  input().dispatchEvent(new FocusEvent('focus'));
  await flushPromises();
}

/** Tape dans l'input (événement input) et attend le filtrage. */
async function type(q: string): Promise<void> {
  input().value = q;
  input().dispatchEvent(new Event('input', { bubbles: true }));
  await flushPromises();
}

const key = (k: string): void => {
  input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
};

describe('FuzzyCombobox — rendu & ARIA (AC-F2.1, AC-F2.8)', () => {
  it('rend un input role=combobox avec aria-label et aria-autocomplete', () => {
    mountBox({});
    const el = input();
    expect(el).toBeTruthy();
    expect(el.getAttribute('aria-label')).toBe('Enveloppe');
    expect(el.getAttribute('aria-autocomplete')).toBe('list');
    expect(el.getAttribute('aria-expanded')).toBe('false');
    expect(listbox()).toBeNull(); // dropdown fermé : rien dans le body
  });

  it('affiche le libellé sélectionné quand fermé, ou emptyLabel si rien n\'est choisi', async () => {
    mountBox({ modelValue: '' });
    expect(input().value).toBe('— enveloppe —');
    wrapper?.unmount();
    wrapper = mountBox({ modelValue: 'c1' });
    expect(input().value).toBe('Courses');
  });

  it('aria-expanded passe à true et aria-controls référence le listbox à l\'ouverture', async () => {
    mountBox({});
    await openBox();
    expect(input().getAttribute('aria-expanded')).toBe('true');
    const lb = listbox();
    expect(lb).toBeTruthy();
    expect(input().getAttribute('aria-controls')).toBe(lb!.id);
  });
});

describe('FuzzyCombobox — filtrage live (AC-F2.4)', () => {
  it('à l\'ouverture : liste complète + entrée emptyLabel en tête, en-têtes de groupe', async () => {
    mountBox({});
    await openBox();
    expect(optionTexts()).toEqual(['— enveloppe —', 'Courses', 'Carburant', 'Loyer', 'Loisirs']);
    const groups = Array.from(document.querySelectorAll('.fuzzy-group')).map((g) => g.textContent?.trim());
    expect(groups).toEqual(['Vie courante', 'Logement', 'Plaisir']);
  });

  it('filtre à la frappe par sous-séquence ; entrée emptyLabel absente dès que la query est non vide', async () => {
    mountBox({});
    await openBox();
    await type('cr');
    expect(optionTexts()).toEqual(['Courses', 'Carburant']); // sous-séquence « cr »
    expect(optionTexts()).not.toContain('— enveloppe —');
  });

  it('est insensible à la casse et aux accents', async () => {
    mountBox({ options: flat, emptyLabel: undefined });
    await openBox();
    await type('EPGN');
    expect(optionTexts()).toEqual(['Épargne']);
  });

  it('affiche « Aucun résultat » quand rien ne correspond', async () => {
    mountBox({});
    await openBox();
    await type('zzz');
    expect(options()).toHaveLength(0);
    expect(document.body.textContent).toContain('Aucun résultat');
    expect(listbox()).toBeTruthy(); // le dropdown reste ouvert
  });

  it('sans emptyLabel : pas d\'entrée « aucune sélection »', async () => {
    mountBox({ options: flat, emptyLabel: undefined });
    await openBox();
    expect(optionTexts()).toEqual(['Courant', 'Épargne']);
  });
});

describe('FuzzyCombobox — clavier (AC-F2.5)', () => {
  it('ArrowDown puis Entrée sélectionne l\'option active et émet', async () => {
    mountBox({});
    await openBox();
    key('ArrowDown'); // active l'entrée « — enveloppe — » (index 0)
    await flushPromises();
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[0]!.id);
    expect(options()[0]!.getAttribute('aria-selected')).toBe('true');
    key('Enter');
    await flushPromises();
    expect(wrapper!.emitted('update:modelValue')?.[0]).toEqual(['']);
    expect(wrapper!.emitted('change')?.[0]).toEqual(['']);
    expect(listbox()).toBeNull(); // fermé après sélection
  });

  it('Entrée sans option active sélectionne la première correspondance', async () => {
    mountBox({ emptyLabel: undefined });
    await openBox();
    await type('car');
    key('Enter');
    await flushPromises();
    expect(wrapper!.emitted('update:modelValue')?.[0]).toEqual(['c2']); // Carburant — seule correspondance
  });

  it('ArrowUp boucle en début de liste (depuis l\'inactif → dernière option)', async () => {
    mountBox({ emptyLabel: undefined });
    await openBox();
    key('ArrowUp');
    await flushPromises();
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[options().length - 1]!.id);
    key('Enter');
    await flushPromises();
    expect(wrapper!.emitted('update:modelValue')?.[0]).toEqual(['c4']); // Loisirs (dernier)
  });

  it('ArrowDown boucle de la dernière option vers la première', async () => {
    mountBox({});
    await openBox();
    // 5 options (empty + 4) : depuis l'inactif, 5 Appui → index 4 (dernière) ;
    // le 6e Appui boucle vers l'index 0 (première).
    for (let i = 0; i < 5; i += 1) key('ArrowDown');
    await flushPromises();
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[4]!.id);
    key('ArrowDown');
    await flushPromises();
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[0]!.id);
  });

  it('Échap ferme et rétablit la sélection', async () => {
    const onUpdate = vi.fn();
    wrapper = mount(FuzzyCombobox, {
      props: { options: grouped, modelValue: 'c3', label: 'X', emptyLabel: undefined, onUpdate },
      attachTo: document.body,
    });
    await openBox();
    await type('zzz');
    key('Escape');
    await flushPromises();
    expect(listbox()).toBeNull();
    expect(input().value).toBe('Loyer'); // rétabli (modelValue inchangé)
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('Tab ferme et rétablit sans émettre', async () => {
    const onUpdate = vi.fn();
    wrapper = mount(FuzzyCombobox, {
      props: { options: grouped, modelValue: 'c1', label: 'X', emptyLabel: undefined, onUpdate },
      attachTo: document.body,
    });
    await openBox();
    key('Tab');
    await flushPromises();
    expect(listbox()).toBeNull();
    expect(input().value).toBe('Courses');
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe('FuzzyCombobox — saisie libre (allowFreeEntry)', () => {
  const free = (props: Record<string, unknown> = {}) => mountBox({ allowFreeEntry: true, emptyLabel: undefined, ...props });

  it('Entrée sans option surlignée valide le texte tapé, trimé', async () => {
    free();
    await openBox();
    await type('  Nouveau bénéficiaire  ');
    key('Enter');
    await flushPromises();
    expect(wrapper!.emitted('update:modelValue')?.[0]).toEqual(['Nouveau bénéficiaire']);
    expect(wrapper!.emitted('change')?.[0]).toEqual(['Nouveau bénéficiaire']);
    expect(listbox()).toBeNull();
  });

  it('aligne sur l\'écriture canonique d\'une option existante (casse/accents ignorés)', async () => {
    free({ options: flat });
    await openBox();
    await type('epargne'); // correspondance exacte, casse/accents ignorés (pas la sous-séquence)
    key('Enter');
    await flushPromises();
    expect(wrapper!.emitted('update:modelValue')?.[0]).toEqual(['a2']); // Épargne
  });

  it('blur valide le texte tapé', async () => {
    free();
    await openBox();
    await type('Boulangerie');
    input().dispatchEvent(new FocusEvent('blur'));
    await flushPromises();
    expect(wrapper!.emitted('update:modelValue')?.[0]).toEqual(['Boulangerie']);
    expect(listbox()).toBeNull();
  });

  it('Tab valide le texte tapé', async () => {
    free();
    await openBox();
    await type('Pharmacie');
    key('Tab');
    await flushPromises();
    expect(wrapper!.emitted('update:modelValue')?.[0]).toEqual(['Pharmacie']);
  });

  it('masque « Aucun résultat » quand rien ne correspond', async () => {
    free();
    await openBox();
    await type('zzz');
    expect(document.body.textContent).not.toContain('Aucun résultat');
    expect(listbox()).toBeTruthy();
  });

  it('flèche + Entrée sélectionne l\'option surlignée, pas le texte tapé', async () => {
    free({ options: flat });
    await openBox();
    await type('a'); // filtre sur les deux options ; la première est « Courant »
    key('ArrowDown');
    await flushPromises();
    key('Enter');
    await flushPromises();
    expect(wrapper!.emitted('update:modelValue')?.[0]).toEqual(['a1']);
  });

  it('focus puis blur sans frappe : aucune émission (sélection conservée)', async () => {
    const onUpdate = vi.fn();
    wrapper = mount(FuzzyCombobox, {
      props: { options: grouped, modelValue: 'c3', label: 'X', emptyLabel: undefined, allowFreeEntry: true, onUpdate },
      attachTo: document.body,
    });
    await openBox();
    input().dispatchEvent(new FocusEvent('blur'));
    await flushPromises();
    expect(onUpdate).not.toHaveBeenCalled();
    expect(input().value).toBe('Loyer');
  });

  it('Échap sans frappe : aucune émission', async () => {
    const onUpdate = vi.fn();
    wrapper = mount(FuzzyCombobox, {
      props: { options: grouped, modelValue: 'c3', label: 'X', emptyLabel: undefined, allowFreeEntry: true, onUpdate },
      attachTo: document.body,
    });
    await openBox();
    key('Escape');
    await flushPromises();
    expect(onUpdate).not.toHaveBeenCalled();
    expect(input().value).toBe('Loyer');
  });
});

describe('FuzzyCombobox — souris & fermeture (AC-F2.3, AC-F2.5)', () => {
  it('le mousedown sur une option sélectionne et ferme', async () => {
    const onChange = vi.fn();
    wrapper = mount(FuzzyCombobox, {
      props: { options: grouped, modelValue: '', label: 'X', emptyLabel: undefined, onChange },
      attachTo: document.body,
    });
    await openBox();
    options()[1]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); // Carburant
    await flushPromises();
    expect(onChange).toHaveBeenCalledWith('c2');
    expect(listbox()).toBeNull();
  });

  it('le blur ferme et rétablit', async () => {
    mountBox({});
    await openBox();
    expect(listbox()).toBeTruthy();
    input().dispatchEvent(new FocusEvent('blur'));
    await flushPromises();
    expect(listbox()).toBeNull();
    expect(input().value).toBe('— enveloppe —');
  });

  it('un mousedown extérieur ferme le dropdown', async () => {
    mountBox({});
    await openBox();
    expect(listbox()).toBeTruthy();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await flushPromises();
    expect(listbox()).toBeNull();
  });

  it('le scroll externe ferme le dropdown (position fixed figée)', async () => {
    mountBox({});
    await openBox();
    expect(listbox()).toBeTruthy();
    document.body.dispatchEvent(new Event('scroll')); // capturé par le listener window
    await flushPromises();
    expect(listbox()).toBeNull();
  });
});