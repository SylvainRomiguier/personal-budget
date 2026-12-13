/**
 * Garde d'architecture (NFR-03) : domain/ et application/ ne doivent importer
 * aucune dépendance externe (fastify, better-sqlite3, vue, zod, @fastify/*).
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FORBIDDEN = [/fastify/, /better-sqlite3/, /^vue/, /zod/, /@fastify\//];

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...tsFiles(full));
    else if (entry.endsWith('.ts')) out.push(full);
  }
  return out;
}

function importsOf(file: string): string[] {
  const src = readFileSync(file, 'utf8');
  const specs: string[] = [];
  const re = /(?:from|import)\s*['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) specs.push(m[1]!);
  return specs;
}

describe('NFR-03 — hexagonale stricte', () => {
  for (const layer of ['domain', 'application']) {
    it(`${layer}/ n'importe aucune dépendance externe`, () => {
      const root = join(process.cwd(), 'src', layer);
      const files = tsFiles(root);
      expect(files.length, `aucun fichier TS dans ${layer}`).toBeGreaterThan(0);
      for (const file of files) {
        for (const spec of importsOf(file)) {
          const forbidden = FORBIDDEN.some((re) => re.test(spec));
          expect(forbidden, `${file} importe ${spec}`).toBe(false);
          // Les imports internes doivent rester relatifs (pas de traversée de couche par alias).
          if (!spec.startsWith('.') && !spec.startsWith('node:')) {
            throw new Error(`${file} importe un module non relatif : ${spec}`);
          }
        }
      }
    });
  }
});