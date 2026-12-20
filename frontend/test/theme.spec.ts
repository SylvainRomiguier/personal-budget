/**
 * SPEC C6 — thème clair/sombre : bascule persistée dans localStorage (pb.theme) et
 * appliquée via data-theme sur <html>.
 */
import { beforeEach, describe, it, expect } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useThemeStore } from '../src/stores/theme.js';

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('useThemeStore (SPEC C6)', () => {
  it('bascule clair ↔ sombre, persiste et applique data-theme', () => {
    const store = useThemeStore();
    const initial = store.theme;
    store.toggle();
    expect(store.theme).toBe(initial === 'dark' ? 'light' : 'dark');
    expect(localStorage.getItem('pb.theme')).toBe(store.theme);
    expect(document.documentElement.dataset.theme).toBe(store.theme);
    store.toggle();
    expect(localStorage.getItem('pb.theme')).toBe(initial);
  });

  it('apply() reflète l\'état courant sur <html>', () => {
    const store = useThemeStore();
    store.theme = 'dark';
    store.apply();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});