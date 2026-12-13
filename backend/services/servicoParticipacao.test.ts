import { describe, expect, it } from 'vitest';
import { validarServico } from '../routes/servicosRoutes';

const base = { nome: 'Massagem', preco: 100, duracao: 60 };

describe('validarServico: participação e sala', () => {
  it('sem os campos novos vira serviço individual, sem sala e visível no totem', () => {
    expect(validarServico(base).data).toMatchObject({
      visivelNoTotem: true, usaSala: false, minPessoas: 1, maxPessoas: 1,
      profissionalPorPessoa: false, precoPorPessoa: false, pedirDadosAcompanhantes: false,
    });
  });

  it('casal guarda as opções de acompanhante', () => {
    const data = validarServico({ ...base, minPessoas: 2, maxPessoas: 2, profissionalPorPessoa: true, precoPorPessoa: true, usaSala: true }).data;
    expect(data).toMatchObject({ minPessoas: 2, maxPessoas: 2, profissionalPorPessoa: true, precoPorPessoa: true, pedirDadosAcompanhantes: true, usaSala: true });
  });

  it('individual desliga as opções de acompanhante mesmo se vierem marcadas', () => {
    expect(validarServico({ ...base, profissionalPorPessoa: true, precoPorPessoa: true }).data).toMatchObject({ profissionalPorPessoa: false, precoPorPessoa: false });
  });

  it('recusa faixa de pessoas inválida', () => {
    expect(validarServico({ ...base, minPessoas: 4, maxPessoas: 2 }).erro).toMatch(/pessoas/);
    expect(validarServico({ ...base, minPessoas: 0 }).erro).toMatch(/pessoas/);
    expect(validarServico({ ...base, maxPessoas: 21 }).erro).toMatch(/pessoas/);
  });
});
