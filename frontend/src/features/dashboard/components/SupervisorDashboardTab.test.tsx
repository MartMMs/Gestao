import { describe, expect, it } from 'vitest';
import type { RelatorioFinanceiro } from '../../../api';
import type { Employee } from '../../../types';
import { produtividadeDaEquipe } from './SupervisorDashboardTab';

const pessoa = (id: string) => ({ id, name: id, avatar: `${id}.svg` }) as Employee;
const linha = (colaboradorId: string, concluidos: number, ativo = true) =>
  ({ colaboradorId, nome: colaboradorId, ativo, concluidos }) as RelatorioFinanceiro['profissionais'][number];

describe('produtividade da equipe no período', () => {
  it('usa os números do relatório, do maior para o menor, com zero para quem não atendeu', () => {
    const lista = produtividadeDaEquipe([pessoa('ana'), pessoa('bia'), pessoa('caio')], [linha('ana', 2), linha('caio', 5)]);
    expect(lista.map((p) => [p.id, p.concluidos])).toEqual([['caio', 5], ['ana', 2], ['bia', 0]]);
  });

  it('quem atendeu e já saiu continua na lista: a soma fecha com o total', () => {
    const lista = produtividadeDaEquipe([pessoa('ana')], [linha('ana', 2), linha('saiu', 4, false), linha('so-faltas', 0, false)]);
    expect(lista.map((p) => [p.id, p.ativo])).toEqual([['saiu', false], ['ana', true]]);
    expect(lista.reduce((soma, p) => soma + p.concluidos, 0)).toBe(6);
  });
});
