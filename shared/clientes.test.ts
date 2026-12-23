import { describe, expect, it } from 'vitest';
import { lerCliente, lerDataNascimento } from './clientes';

describe('lerDataNascimento', () => {
  it('aceita AAAA-MM-DD, vazio apaga, undefined não mexe e recusa data impossível, futura ou em outro formato', () => {
    expect(lerDataNascimento('1990-05-17')).toEqual({ valor: new Date(Date.UTC(1990, 4, 17)) });
    expect(lerDataNascimento('')).toEqual({ valor: null });
    expect(lerDataNascimento(undefined)).toEqual({ valor: undefined });
    for (const ruim of ['1990-02-31', '2999-01-01', '1899-12-31', '17/05/1990', 19900517, '1990-05-17T10:00']) {
      expect(lerDataNascimento(ruim)).toHaveProperty('erro');
    }
  });
});

describe('lerCliente: data de nascimento', () => {
  it('recusa data futura ou inválida com a mensagem do sistema e aceita vazio', () => {
    expect(lerCliente({ nome: 'Ana Souza', dataNascimento: '2999-01-01' }).erros.map((e) => e.campo)).toEqual(['dataNascimento']);
    expect(lerCliente({ nome: 'Ana Souza', dataNascimento: '2001-02-31' }).erros).toHaveLength(1);
    expect(lerCliente({ nome: 'Ana Souza', dataNascimento: '' }).erros).toHaveLength(0);
    expect(lerCliente({ nome: 'Ana Souza', dataNascimento: '1990-05-10' }).erros).toHaveLength(0);
  });
});
