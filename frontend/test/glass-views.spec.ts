/**
 * SPEC-glass-views — restyle des 5 vues (lisibilité d'abord).
 * CSS asserté par lecture de source (pattern glass-tokens / glass-components) :
 * cartes glass pour les vues lecture, grilles denses quasi opaques sans
 * backdrop-filter sur les lignes/cellules. Montages DOM uniquement pour les
 * comportements inchangés.
 */
import { vi, beforeEach, describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import DashboardView from '../src/views/DashboardView.vue';
import ReportView from '../src/views/ReportView.vue';

vi.mock('../src/api/client.js', () => ({
  ApiError: class ApiError extends Error {
    constructor(public code: string, message: string) { super(message); this.name = 'ApiError'; }
  },
  api: {
    listAccounts: vi.fn(async () => ({ accounts: [] })),
    listGroups: vi.fn(async () => ({ groups: [] })),
    listCategories: vi.fn(async () => ({ categories: [] })),
    listTransactions: vi.fn(async () => ({ transactions: [] })),
    getBudget: vi.fn(async () => null),
    getReadyToAssign: vi.fn(async () => ({
      month: '2026-12', ready_to_assign_mins: 0, income_mins: 0, allocated_mins: 0,
    })),
    getNetWorth: vi.fn(async () => ({ months: [], totals: { assets_mins: 0, debts_mins: 0, net_worth_mins: 0 } })),
  },
}));

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf-8');

const dashboard = read('src/views/DashboardView.vue');
const accounts = read('src/views/AccountsView.vue');
const report = read('src/views/ReportView.vue');
const register = read('src/views/RegisterView.vue');
const budget = read('src/views/BudgetView.vue');

/** Règles CSS (sélecteur → corps) extraites d'une source Vue. */
function cssRules(source: string): Array<{ selector: string; body: string }> {
  const style = source.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';
  const rules: Array<{ selector: string; body: string }> = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of style.matchAll(re)) rules.push({ selector: m[1].trim(), body: m[2] });
  return rules;
}

/** Corps des règles touchant des lignes/cellules d'une grille (tr / td / th / thead). */
function gridCellRules(source: string, gridSelector: string): string[] {
  return cssRules(source)
    .filter((r) => r.selector.includes(gridSelector) && /\b(tr|td|th|thead)\b/.test(r.selector))
    .map((r) => r.body);
}

describe('glass-views : vues lecture (glass)', () => {
  it('DashboardView n’a pas de <style> : il hérite des globals glass', () => {
    expect(dashboard).not.toContain('<style');
  });

  it('AccountsView : override scopé .card glass', () => {
    expect(accounts).toContain('.card {');
    expect(accounts).toContain('background: var(--glass-bg); backdrop-filter: blur(var(--glass-blur));');
    expect(accounts).toContain('border-radius: var(--glass-radius-lg);');
  });

  it('ReportView : onglets pilules glass, actif sauge, carte .rn glass', () => {
    expect(report).toContain('.rn-tabs button.rn-tab--active { background: var(--sage);');
    expect(report).toContain('.rn { border: 1px solid var(--glass-border); background: var(--glass-bg);');
    expect(report).toContain('border-radius: var(--glass-radius-lg); box-shadow: var(--glass-shadow-sm);');
    // Panneau des mois : couleur YNAB4 inchangée.
    expect(report).toContain('.rn-months { position: absolute; top: 0; right: 0; bottom: 0; width: 300px; background: var(--ynab-panel);');
  });
});

describe('glass-views : grilles denses quasi opaques', () => {
  it('RegisterView : aucun backdrop-filter sur les lignes/cellules, en-tête --glass-bg-strong', () => {
    for (const body of gridCellRules(register, 'table.register')) {
      expect(body).not.toContain('backdrop-filter');
    }
    expect(register).toContain('table.register td { background: color-mix(in srgb, var(--card) 92%, transparent); }');
    expect(register).toContain('table.register thead th { position: sticky; top: 0; z-index: 3; background: var(--glass-bg-strong);');
    // Toolbar glass (hors grille) et <style> non scopé conservés.
    expect(register).toContain('<style>\n');
    expect(register).toContain('background: var(--glass-bg); backdrop-filter: blur(var(--glass-blur));');
  });

  it('BudgetView : aucun backdrop-filter sur les lignes/cellules, quasi-opacité 92 %, onglet actif sauge', () => {
    for (const body of gridCellRules(budget, '.ynab-grid')) {
      expect(body).not.toContain('backdrop-filter');
    }
    expect(budget).toContain('background: color-mix(in srgb, var(--card) 92%, transparent);');
    expect(budget).toContain('.month-tab.active { background: var(--sage);');
    expect(budget).toContain('.ynab-grid thead tr:nth-child(2) th { background: var(--glass-bg-strong);');
    // En-tête sticky des mois : chrome clair conservé.
    expect(budget).toContain('background: var(--chrome); color: var(--on-band);');
  });

  it('aucun token de fallback hex non défini dans les vues restylées', () => {
    for (const source of [register, budget]) {
      expect(source).not.toContain('var(--warn-accent');
      expect(source).not.toContain('var(--ok-accent');
      expect(source).not.toContain('var(--red,');
    }
  });
});

describe('glass-views : comportements inchangés', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('DashboardView : cartes KPI rendues', async () => {
    const wrapper = mount(DashboardView);
    await flushPromises();
    expect(wrapper.findAll('.kpi').length).toBe(4);
    expect(wrapper.text()).toContain('À budgéter');
  });

  it('ReportView : onglets cliquables, Valeur nette inchangée', async () => {
    const wrapper = mount(ReportView);
    await flushPromises();
    const tabs = wrapper.findAll('.rn-tabs button');
    expect(tabs.length).toBeGreaterThan(0);
    expect(wrapper.text()).toContain('Valeur nette');
    await tabs[0].trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.rn-tabs button').length).toBeGreaterThan(0);
  });
});
