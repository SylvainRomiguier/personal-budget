/**
 * Classification des comptes YNAB4 (on-budget / off-budget / closed) lue depuis
 * l'environnement, afin que les valeurs personnelles ne soient pas versionnées.
 * Le fichier `.env` (racine du dépôt) est gitignoré ; `.env.example` documente les clés.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ENV_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../.env');

let loaded = false;

/** Charge le `.env` de la racine du dépôt dans process.env (sans écraser l'existant). */
export function loadEnvFile(): void {
  if (loaded) return;
  loaded = true;
  let text: string;
  try {
    text = readFileSync(ENV_PATH, 'utf8');
  } catch {
    return; // pas de .env : uniquement process.env
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function listFromEnv(key: string): Set<string> {
  loadEnvFile();
  const raw = process.env[key];
  if (!raw) return new Set();
  return new Set(raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0));
}

export function onBudgetAccounts(): Set<string> {
  return listFromEnv('YNAB4_ON_BUDGET_ACCOUNTS');
}

export function offBudgetAccounts(): Set<string> {
  return listFromEnv('YNAB4_OFF_BUDGET_ACCOUNTS');
}

export function closedAccounts(): Set<string> {
  return listFromEnv('YNAB4_CLOSED_ACCOUNTS');
}

/** Réinitialise le cache de chargement (tests). */
export function resetEnvCache(): void {
  loaded = false;
}
