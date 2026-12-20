<script setup lang="ts">
/**
 * SPEC C4.3 — modale accessible partagée : role=dialog aria-modal, Échap ferme,
 * piège de focus (Tab/Shift-Tab cyclent dans la modale), focus restauré à la fermeture.
 * Les classes .modal-backdrop/.modal/.modal-actions sont conservées (tests existants).
 */
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

defineProps<{ title?: string }>();
const emit = defineEmits<{ close: [] }>();

const panel = ref<HTMLElement | null>(null);
let previouslyFocused: HTMLElement | null = null;

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.stopPropagation();
    emit('close');
    return;
  }
  if (e.key !== 'Tab' || panel.value === null) return;
  const focusables = Array.from(panel.value.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (focusables.length === 0) return;
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const active = document.activeElement;
  if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

onMounted(() => {
  previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  void nextTick(() => {
    const target = panel.value?.querySelector<HTMLElement>(FOCUSABLE);
    (target ?? panel.value)?.focus();
  });
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  previouslyFocused?.focus();
});
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div ref="panel" class="modal" role="dialog" aria-modal="true" :aria-label="title">
      <h2 v-if="title">{{ title }}</h2>
      <slot />
    </div>
  </div>
</template>