// Ambient module declaration for Single-File Components.
// Lets plain TypeScript tooling (and editors/parsers that do not run the
// vue-tsc language plugin) resolve `import X from '*.vue'` imports. vue-tsc
// still resolves each `.vue` file to its real component type; this is only a
// fallback so `.ts` files importing a component type-check cleanly.
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, never>, Record<string, never>, unknown>;
  export default component;
}