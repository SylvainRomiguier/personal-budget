/**
 * Tests unitaires du parser de relevé bancaire LCL (application/import/lcl-bank-parser).
 * Couvre : BOM, découpe point-virgule, décimales françaises, dates dd/mm/yyyy → ISO,
 * détection des lignes de solde (index 3), cohérence clôture == ouverture + Σ,
 * structure inattendue / champs illisibles → InvalidInputError.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseLclBankStatement } from '../../src/application/import/lcl-bank-parser.js';
import { InvalidInputError } from '../../src/domain/errors.js';

const FIXTURE = readFileSync(join(__dirname, '..', 'fixtures', 'lcl-sample.csv'), 'utf8');

describe('LCL parser — cas nominal (fixture anonymisée)', () => {
  const stmt = parseLclBankStatement(FIXTURE);

  it('retire le BOM UTF-8 sans corrompre la première ligne', () => {
    expect(FIXTURE.startsWith('\uFEFF')).toBe(true);
    expect(stmt.openingDate).toBe('2026-12-16');
  });

  it('extrait la référence compte, les soldes et la période', () => {
    expect(stmt.accountRef).toBe('00000 000000A');
    expect(stmt.openingBalanceMins).toBe(672839);
    expect(stmt.closingBalanceMins).toBe(541267);
    expect(stmt.openingDate).toBe('2026-12-16');
    expect(stmt.closingDate).toBe('2026-12-21');
  });

  it('lit les 9 opérations (lignes de solde exclues), normalisées', () => {
    expect(stmt.lines).toHaveLength(9); // 11 lignes - 2 lignes de solde
    expect(stmt.lines[0]).toEqual({
      date: '2026-12-16',
      amountMins: -1599,
      payee: 'PRELEVEMENT AUTOMATIQUE 01',
      bankLabel: 'Virement',
    });
  });

  it('convertit les décimales françaises en centimes entiers', () => {
    const byPayee = (p: string) => stmt.lines.find((l) => l.payee === p)!;
    expect(byPayee('PRELEVEMENT AUTOMATIQUE 01').amountMins).toBe(-1599); // -15,99
    expect(byPayee('PA CB 02').amountMins).toBe(-334); // -3,34
    expect(byPayee('PA CB 03').amountMins).toBe(-1200); // -12 (sans décimales)
    expect(byPayee('PRELEVEMENT AUTOMATIQUE 06').amountMins).toBe(-1630); // -16,3 (1 décimale)
    expect(byPayee('PRET IMMOBILIER EXEMPLE').amountMins).toBe(-106862); // -1068,62
  });

  it('respecte la cohérence clôture == ouverture + Σ opérations', () => {
    const sum = stmt.lines.reduce((acc, l) => acc + l.amountMins, 0);
    expect(stmt.openingBalanceMins + sum).toBe(stmt.closingBalanceMins);
  });
});

describe('LCL parser — structure inattendue → InvalidInputError', () => {
  it('fichier vide ou blanc', () => {
    expect(() => parseLclBankStatement('')).toThrow(InvalidInputError);
    expect(() => parseLclBankStatement('   \r\n  \n')).toThrow(InvalidInputError);
  });

  it('aucune ligne de solde (que des opérations)', () => {
    const csv = ['16/12/2026;-15,99;Virement;;P;;;', '17/12/2026;-3,34;Carte;;P;;0;D'].join('\n');
    expect(() => parseLclBankStatement(csv)).toThrow(/solde/);
  });

  it('clôture incohérente avec ouverture + Σ', () => {
    const csv = [
      '16/12/2026;100,00;;REF', // ouverture 10000
      '16/12/2026;-10,00;Virement;;P;;;', // -1000 → clôture attendue 90,00
      '17/12/2026;50,00;;REF', // clôture 5000 ≠ 9000
    ].join('\n');
    expect(() => parseLclBankStatement(csv)).toThrow(/Cohérence/);
  });

  it('date illisible (format dd/mm/yyyy attendu)', () => {
    const csv = ['16-12-2026;100,00;;REF', '16/12/2026;0,00;;REF'].join('\n');
    expect(() => parseLclBankStatement(csv)).toThrow(InvalidInputError);
  });

  it('montant illisible', () => {
    const csv = [
      '16/12/2026;100,00;;REF',
      '16/12/2026;abc;Virement;;P;;;',
      '16/12/2026;100,00;;REF',
    ].join('\n');
    expect(() => parseLclBankStatement(csv)).toThrow(InvalidInputError);
  });

  it('tolère les fins de ligne CRLF et un BOM', () => {
    const csv = '\uFEFF16/12/2026;10,00;;REF\r\n16/12/2026;-10,00;Virement;;P;;;\r\n16/12/2026;0,00;;REF\r\n';
    const stmt = parseLclBankStatement(csv);
    expect(stmt.lines).toHaveLength(1);
    expect(stmt.lines[0]!.amountMins).toBe(-1000);
    expect(stmt.openingBalanceMins).toBe(1000);
    expect(stmt.closingBalanceMins).toBe(0);
  });
});