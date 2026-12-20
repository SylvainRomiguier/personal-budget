/**
 * SPEC C6 — thème clair/sombre : préférence persistée dans localStorage (`pb.theme`),
 * défaut selon prefers-color-scheme. Appliquée via data-theme sur <html>.
 */
import { ref } from 'vue';
import { defineStore } from 'pinia';

const KEY = 'pb.theme';
type Theme = 'light' | 'dark';

function stored(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function system(): Theme {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
}

export const useThemeStore = defineStore('theme', () => {
  const theme = ref<Theme>(stored() ?? system());

  function apply(): void {
    document.documentElement.dataset.theme = theme.value;
  }

  function toggle(): void {
    theme.value = theme.value === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, theme.value);
    } catch {
      /* stockage indisponible : le thème reste en mémoire */
    }
    apply();
  }

  return { theme, apply, toggle };
});