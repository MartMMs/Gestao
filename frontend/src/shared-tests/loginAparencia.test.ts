import { describe, expect, it } from 'vitest';
import { usaMarcaKore } from '@shared/loginAparencia';

describe('usaMarcaKore (login e Painel TV)', () => {
  it('Kore sem empresa ou na empresa padrão sem logo; nas outras, a marca da empresa', () => {
    expect(usaMarcaKore(null)).toBe(true);
    expect(usaMarcaKore({ slug: 'padrao', logoUrl: null })).toBe(true);
    expect(usaMarcaKore({ slug: 'padrao', logoUrl: '/uploads/l.png' })).toBe(false);
    expect(usaMarcaKore({ slug: 'spa-x', logoUrl: null })).toBe(false);
  });
});
