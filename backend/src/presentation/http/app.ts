/**
 * Factory Fastify — assemble l'application HTTP (routes + mapping d'erreurs).
 * Utilisée par main.ts (production) et par les tests d'intégration (app.inject).
 */
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import type { UseCases } from './routes.js';
import { registerApiRoutes } from './routes.js';
import { mapError } from './error-mapper.js';

export interface BuildAppOptions {
  /** Répertoire du build frontend à servir en statique (production). Null = pas de statique. */
  staticRoot?: string | null;
}

export function buildApp(useCases: UseCases, options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: false });

  app.setErrorHandler((error, _request, reply) => {
    const mapped = mapError(error);
    return reply.code(mapped.statusCode).send({ error: { code: mapped.code, message: mapped.message } });
  });

  // Sonde de vie locale (aucune dépendance au domaine ; la route statique
  // wildcard ne prend pas le pas sur une route statique explicite).
  app.get('/health', async () => ({ status: 'ok' }));

  registerApiRoutes(app, useCases);

  if (options.staticRoot) {
    // Production : sert frontend/dist + fallback SPA pour les routes non /api.
    void import('@fastify/static').then((mod) => {
      app.register(mod.default, { root: options.staticRoot!, prefix: '/', index: ['index.html'] });
    });
    app.setNotFoundHandler((request, reply) => {
      const url = request.url.split('?')[0] ?? '';
      if (url.startsWith('/api/')) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'Route API inconnue' } });
      }
      // Fallback SPA : toute autre route GET reçoit index.html.
      return reply.type('text/html').sendFile('index.html');
    });
  }

  return app;
}