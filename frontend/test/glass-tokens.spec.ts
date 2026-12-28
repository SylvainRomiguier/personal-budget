/**
 * SPEC-glass-tokens — fondation « Glass UI » : polices, tokens du kit, scène dégradée
 * CSS-only, thème clair uniquement. Assertions par lecture de source (happy-dom ne
 * résout pas fiablement les variables CSS ni backdrop-filter) ; le DOM n'est testé
 * que pour l'absence du toggle de thème dans la sidebar.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createRouter, createMemoryHistory } from 'vue-router';
import AppSidebar from '../src/components/AppSidebar.vue';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string): string => readFileSync(resolve(root, p), 'utf-8');

const indexHtml = read('index.html');
const appVue = read('src/App.vue');

describe('glass-tokens : polices', () => {
  it('charge Inter (600, 700) et DM Sans (400, 500, 700) avec display=swap', () => {
    expect(indexHtml).toContain('family=DM+Sans:wght@400;500;700');
    expect(indexHtml).toContain('family=Inter:wght@600;700');
    expect(indexHtml).toContain('display=swap');
    expect(indexHtml).toContain('https://fonts.googleapis.com/css2?');
  });

  it('définit les tokens de typographie et les applique à body / h1 / h2', () => {
    expect(appVue).toContain("--font-heading: 'Inter', system-ui");
    expect(appVue).toContain("--font-body: 'DM Sans', system-ui");
    expect(appVue).toContain('font-family: var(--font-body)');
    expect(appVue).toContain('h1, h2 { font-family: var(--font-heading); }');
  });
});

describe('glass-tokens : tokens du kit', () => {
  it('définit la palette brute du kit', () => {
    for (const token of [
      '--sage: #5e8b7e',
      '--sage-deep: #4a7265',
      '--sky: #a7c7e7',
      '--slate: #2f3e46',
      '--slate-soft: #5c6e78',
      '--paper: #f1f5f4',
      '--rose: #e8aeb7',
    ]) {
      expect(appVue, token).toContain(token);
    }
  });

  it('définit les tokens glass et remappe les tokens sémantiques', () => {
    for (const token of [
      '--glass-bg: rgb(255 255 255 / 55%)',
      '--glass-bg-strong: rgb(255 255 255 / 78%)',
      '--glass-bg-deep: rgb(47 62 70 / 72%)',
      '--glass-border: rgb(255 255 255 / 65%)',
      '--glass-blur: 14px',
      '--glass-radius: 16px',
      '--glass-radius-lg: 20px',
      '--glass-shadow: 0 8px 32px rgb(47 62 70 / 12%)',
      '--bg: var(--paper)',
      '--text: var(--slate)',
      '--accent: var(--sage)',
    ]) {
      expect(appVue, token).toContain(token);
    }
  });

  it('conserve les couleurs de séries du graphique Valeur nette (--ynab-*)', () => {
    for (const token of ['--ynab-debt: #e0502e', '--ynab-asset: #a6d3e2', '--ynab-line: #5c7c8c']) {
      expect(appVue, token).toContain(token);
    }
  });
});

describe('glass-tokens : scène dégradée et fallbacks', () => {
  it('applique une scène fixe sur .app : lavis dégradé sur photo de verre dépoli', () => {
    expect(appVue).toContain('background-attachment: fixed');
    expect(appVue).toContain('linear-gradient(160deg');
    expect(appVue).toContain('radial-gradient(1200px 600px');
    expect(appVue).toContain("url('/background.jpg')");
    expect(appVue).toContain('background-size: cover');
    expect(existsSync(resolve(root, 'public/background.jpg'))).toBe(true);
  });

  it('rend les surfaces glass opaques sans backdrop-filter', () => {
    expect(appVue).toContain('@supports not (backdrop-filter: blur(1px))');
    expect(appVue).toContain('--glass-bg: #ffffff');
  });

  it('neutralise les transitions en prefers-reduced-motion', () => {
    expect(appVue).toContain('@media (prefers-reduced-motion: reduce)');
  });
});

describe('glass-tokens : thème clair uniquement', () => {
  it('ne contient plus aucun sélecteur de thème sombre', () => {
    expect(appVue).not.toContain("[data-theme='dark']");
    expect(appVue).not.toContain('useThemeStore');
    expect(existsSync(`${root}src/stores/theme.ts`)).toBe(false);
  });

  it('ne rend plus de toggle de thème dans la sidebar', () => {
    setActivePinia(createPinia());
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] });
    const wrapper = mount(AppSidebar, { global: { plugins: [router] } });
    expect(wrapper.find('.theme-toggle').exists()).toBe(false);
  });
});
