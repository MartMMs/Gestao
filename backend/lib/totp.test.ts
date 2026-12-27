import { describe, expect, it } from 'vitest';
import { base32, codigoTotp, totpConfere } from './totp';

// Vetor da RFC 6238 (SHA-1): segredo ASCII "12345678901234567890"
const SEGREDO = base32(Buffer.from('12345678901234567890'));
describe('totp', () => {
  it('bate com os vetores da RFC 6238 (6 dígitos)', () => {
    expect(codigoTotp(SEGREDO, 59_000)).toBe('287082');
    expect(codigoTotp(SEGREDO, 1_111_111_109_000)).toBe('081804');
  });
  it('aceita a janela vizinha e recusa código errado ou malformado', () => {
    expect(totpConfere(SEGREDO, '287082', 59_000 + 30_000)).toBe(true);
    expect(totpConfere(SEGREDO, '287082', 59_000 + 90_000)).toBe(false);
    expect(totpConfere(SEGREDO, '12345', 59_000)).toBe(false);
  });
});
