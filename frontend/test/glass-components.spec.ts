/**
 * SPEC-glass-components — restyle des composants partagés (kit §1–4, §10–12).
 * Les règles CSS sont assertées par lecture de source (happy-dom ne résout pas
 * fiablement les variables CSS ni backdrop-filter) ; les montages DOM ne couvrent
 * que les comportements inchangés (ARIA, absence du toggle de thème, icônes).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { createRouter, createMemoryHistory } from 'vue-router';
import AppModal from '../src/components/AppModal.vue';
import AppSidebar from '../src/components/AppSidebar.vue';
import AppAlerts from '../src/components/AppAlerts.vue';
import IconAction from '../src/components/IconAction.vue';
import { useBudgetStore } from '../src/stores/budget.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf-8');

const appVue = read('src/App.vue');
const sidebar = read('src/components/AppSidebar.vue');
const combobox = read('src/components/FuzzyCombobox.vue');
const chart = read('src/components/NetWorthChart.vue');

function mountWithRouter(component: object, template = '<div />') {
  setActivePinia(createPinia());
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template } }] });
  return mount(component as never, { global: { plugins: [router] } });
}

describe('glass-components : primitives globales (App.vue)', () => {
  it('bouton primaire sauge foncée, hover et actif kit', () => {
    expect(appVue).toContain('background: var(--sage-deep); color: #fff; border: 0; border-radius: 12px;');
    expect(appVue).toContain('button:hover { background: #3e6154; }');
    expect(appVue).toContain('button:active { background: var(--slate); }');
    expect(appVue).toContain('button:disabled { opacity: .45;');
  });

  it('bouton secondaire rose décoratif, danger inchangé', () => {
    expect(appVue).toContain('button.secondary {');
    expect(appVue).toContain('background: var(--rose); color: var(--slate);');
    expect(appVue).toContain('color-mix(in srgb, var(--rose) 82%, var(--slate))');
    expect(appVue).toContain('button.danger { background: var(--danger); }');
  });

  it('champs glass avec focus ring sauge et checkbox sauge', () => {
    expect(appVue).toContain('backdrop-filter: blur(var(--glass-blur));');
    expect(appVue).toContain('border: 1px solid var(--glass-border); border-radius: 12px;');
    expect(appVue).toContain('box-shadow: 0 0 0 3px rgb(94 139 126 / 20%);');
    expect(appVue).toContain("input[type='checkbox'] { accent-color: var(--sage); }");
  });

  it('modale glass sur backdrop assombri, cartes et KPI glass', () => {
    expect(appVue).toContain('background: rgb(47 62 70 / 45%);');
    expect(appVue).toContain('background: var(--glass-bg-strong); backdrop-filter: blur(var(--glass-blur));');
    expect(appVue).toContain('border-radius: var(--glass-radius-lg);');
    expect(appVue).toContain('box-shadow: var(--glass-shadow);');
    expect(appVue).toContain('border-radius: var(--glass-radius);');
    expect(appVue).toContain('border-radius: 12px; margin: 8px 0; border: 1px solid var(--glass-border);');
  });

  it('barre de progression : piste glass, remplissage sauge', () => {
    expect(appVue).toContain('.bar > span { display: block; height: 100%; border-radius: 999px; background: var(--sage); }');
  });
});

describe('glass-components : rail et dropdown scopés', () => {
  it('rail AppSidebar : fond deep translucide + pilule active sauge', () => {
    expect(sidebar).toContain('background: var(--glass-bg-deep);');
    expect(sidebar).toContain('border-right: 1px solid var(--glass-border-deep);');
    expect(sidebar).toContain('.sidebar-nav a.router-link-active { background: var(--sage); color: #fff; }');
    expect(sidebar).toContain('.account-link.router-link-active { background: var(--sage); color: #fff; }');
    expect(sidebar).not.toContain('var(--sidebar-bg)');
  });

  it('dropdown FuzzyCombobox : panneau glass', () => {
    expect(combobox).toContain('background: var(--glass-bg-strong); backdrop-filter: blur(var(--glass-blur));');
    expect(combobox).toContain('border-radius: var(--glass-radius); box-shadow: var(--glass-shadow-sm);');
    expect(combobox).not.toContain('background: var(--card)');
  });

  it('NetWorthChart : séries --ynab-* inchangées', () => {
    expect(chart).toContain('.nw-debt { fill: var(--ynab-debt); }');
    expect(chart).toContain('.nw-asset { fill: var(--ynab-asset); }');
    expect(chart).toContain('.nw-line { stroke: var(--ynab-line);');
    expect(chart).toContain('.nw-area { fill: var(--ynab-area); }');
  });
});

describe('glass-components : comportements inchangés', () => {
  it('AppModal : dialogue accessible', () => {
    const wrapper = mount(AppModal, { props: { title: 'Test' }, slots: { default: '<p>Contenu</p>' } });
    const panel = wrapper.find('.modal');
    expect(panel.attributes('role')).toBe('dialog');
    expect(panel.attributes('aria-modal')).toBe('true');
    expect(panel.text()).toContain('Test');
  });

  it('AppSidebar : aucun toggle de thème', () => {
    const wrapper = mountWithRouter(AppSidebar);
    expect(wrapper.find('.theme-toggle').exists()).toBe(false);
  });

  it('AppAlerts : erreur role=alert, info role=status', async () => {
    setActivePinia(createPinia());
    const store = useBudgetStore();
    const wrapper = mount(AppAlerts);
    store.error = 'Boum';
    await nextTick();
    expect(wrapper.find('.alert.error').attributes('role')).toBe('alert');
    store.error = null;
    store.info = 'Tout va bien';
    await nextTick();
    expect(wrapper.find('.alert.info').attributes('role')).toBe('status');
  });

  it('IconAction : rendu de l’icône lock inchangé', () => {
    const wrapper = mount(IconAction, { props: { name: 'lock' } });
    expect(wrapper.find('svg').exists()).toBe(true);
    expect(wrapper.findAll('path')).toHaveLength(2);
  });
});
