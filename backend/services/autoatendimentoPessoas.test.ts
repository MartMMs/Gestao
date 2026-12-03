import { describe, expect, it } from 'vitest';
import { ocupacaoSala } from './agendaService';
import { documentoValido, lerClienteTotem } from './autoatendimentoService';
import { VERSAO_CONSENTIMENTO_GERAL as VERSAO_CONSENTIMENTO } from '../../shared/consentimento';
import { dividirValor, lerAcompanhantes, lerPessoas, regrasDaReserva, resumoServicos } from './autoatendimentoService';

const individual = { minPessoas: 1, maxPessoas: 1, profissionalPorPessoa: false, usaSala: false };
const casal = { minPessoas: 2, maxPessoas: 2, profissionalPorPessoa: true, usaSala: true };
const grupo = { minPessoas: 2, maxPessoas: 6, profissionalPorPessoa: false, usaSala: false };

describe('reserva para mais de uma pessoa', () => {
  it('lê a quantidade dentro da faixa do serviço', () => {
    expect(lerPessoas([individual, individual], undefined)).toBe(1);
    expect(lerPessoas([casal], undefined)).toBe(2);
    expect(lerPessoas([grupo], '4')).toBe(4);
    expect(() => lerPessoas([grupo], 7)).toThrow(/2 a 6/);
    expect(() => lerPessoas([casal, individual], 2)).toThrow(/sozinhos/);
  });

  it('pede um profissional por pessoa só quando o serviço manda', () => {
    expect(regrasDaReserva([casal], 2)).toEqual({ pessoas: 2, profissionais: 2, usaSala: true });
    expect(regrasDaReserva([grupo], 5)).toEqual({ pessoas: 5, profissionais: 1, usaSala: false });
  });

  it('multiplica o preço só com preço por pessoa', () => {
    const base = { id: 'a', duracao: 60, tempoHigienizacaoMin: 0, preco: 99.9 };
    expect(resumoServicos([base], 3).valorTotal).toBe(99.9);
    expect(resumoServicos([{ ...base, precoPorPessoa: true }], 3).valorTotal).toBe(299.7);
  });

  it('divide o valor em centavos sem perder nenhum', () => {
    expect(dividirValor(100, 3)).toEqual([33.34, 33.33, 33.33]);
    expect(dividirValor(0, 2)).toEqual([0, 0]);
  });

  it('exige nome e CPF válido e diferente de cada acompanhante', () => {
    const cpf = '529.982.247-25';
    expect(lerAcompanhantes(undefined, 0, null)).toEqual([]);
    expect(lerAcompanhantes([{ nome: '  Ana   Souza ', cpf }], 1, null)).toEqual([{ nome: 'Ana Souza', cpf: '52998224725' }]);
    expect(() => lerAcompanhantes([{ nome: 'Ana Souza', cpf }], 2, null)).toThrow(/2 acompanhantes/);
    expect(() => lerAcompanhantes([{ nome: 'A1', cpf }], 1, null)).toThrow(/nome/);
    expect(() => lerAcompanhantes([{ nome: 'Ana Souza', cpf: '111.111.111-11' }], 1, null)).toThrow(/CPF válido/);
    expect(() => lerAcompanhantes([{ nome: 'Ana Souza', cpf }], 1, '52998224725')).toThrow(/diferente/);
  });

  it('conta as pessoas na sala por reserva, sem contar os agendamentos ligados', () => {
    const agendados = [
      { salaId: 's1', inicioMin: 600, fimMin: 660, quantidadePessoas: 2, reservaPrincipalId: null },
      { salaId: 's1', inicioMin: 600, fimMin: 660, quantidadePessoas: 2, reservaPrincipalId: 'p1' },
      { salaId: 's1', inicioMin: 630, fimMin: 690, quantidadePessoas: 1, reservaPrincipalId: null },
      { salaId: 's2', inicioMin: 600, fimMin: 660, quantidadePessoas: 1, reservaPrincipalId: null },
    ];
    expect(ocupacaoSala(agendados, 's1', 600, 630)).toBe(2);
    expect(ocupacaoSala(agendados, 's1', 630, 660)).toBe(3);
    expect(ocupacaoSala(agendados, 's1', 660, 690)).toBe(1);
  });

  it('identificação rápida aceita CPF ou telefone e não exige nome', () => {
    expect(documentoValido('529.982.247-25')).toBe(true);
    expect(documentoValido('(11) 98765-4321')).toBe(true);
    expect(documentoValido('123')).toBe(false);
    const cliente = lerClienteTotem({ documento: '529.982.247-25', consentimento: true, consentimentoVersao: VERSAO_CONSENTIMENTO });
    expect(cliente).toMatchObject({ documento: '52998224725', nome: '', telefone: '' });
    expect(() => lerClienteTotem({ documento: '529.982.247-25' })).toThrow(/autorização/);
  });
});
