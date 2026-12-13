/**
 * Point d'entrée backend — serveur Fastify local (127.0.0.1 uniquement).
 * Configuration : PORT (défaut 3000), DB_PATH (défaut backend/data/budget.db).
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createContainer } from './container.js';
import { buildApp } from './presentation/http/app.js';

const port = Number(process.env.PORT ?? 3000);
const defaultDb = join(dirname(new URL(import.meta.url).pathname), '..', 'data', 'budget.db');
const dbPath = process.env.DB_PATH ?? defaultDb;
mkdirSync(dirname(dbPath), { recursive: true });

const { useCases } = createContainer(dbPath);

// Production : servir le build frontend s'il existe (frontend/dist).
const staticRoot = join(dirname(new URL(import.meta.url).pathname), '..', '..', 'frontend', 'dist');
const app = buildApp(useCases, { staticRoot });

app.listen({ port, host: '127.0.0.1' }).then((address) => {
  app.log.info(`Personal Budget API sur ${address} (db: ${dbPath})`);
}).catch((err) => {
  app.log.error(err);
  process.exit(1);
});