/**
 * SPEC C4.3 — modale accessible partagée : role=dialog aria-modal, Échap ferme,
 * le focus entre dans la modale et le piège de focus retient le Tab.
 */
import { describe, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import AppModal from '../src/components/AppModal.vue';

describe('AppModal — accessibilité (SPEC C4.3)', () => {
  it('rend role=dialog aria-modal et place le focus dans la modale', async () => {
    const wrapper = mount(AppModal, {
      props: { title: 'Confirmer' },
      slots: {
        default: '<input data-testid="first" /><div class="modal-actions"><button>OK</button></div>',
      },
      attachTo: document.body,
    });
    await flushPromises();
    const dialog = wrapper.find('[role="dialog"]');
    expect(dialog.exists()).toBe(true);
    expect(dialog.attributes('aria-modal')).toBe('true');
    expect(dialog.attributes('aria-label')).toBe('Confirmer');
    await flushPromises();
    expect(document.activeElement).toBe(document.querySelector('[data-testid="first"]'));
    wrapper.unmount();
  });

  it('Échap émet close (fermeture)', async () => {
    const onClose = vi.fn();
    const wrapper = mount(AppModal, { props: { title: 'X' }, attrs: { onClose }, attachTo: document.body });
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('le clic sur le fond émet close', async () => {
    const onClose = vi.fn();
    const wrapper = mount(AppModal, { props: { title: 'X' }, attrs: { onClose }, attachTo: document.body });
    await flushPromises();
    await wrapper.find('.modal-backdrop').trigger('click');
    expect(onClose).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });
});