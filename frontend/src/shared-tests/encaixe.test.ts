import { describe, expect, it } from 'vitest';
import { instanteNoFuso, lerFuncionamento, validarHorarioAgendamento } from '@shared/agenda';

// Segunda 2027-01-04, casa das 09:00 às 18:00
const casa = (extra: Record<string, unknown> = {}) => lerFuncionamento({ horaAbertura: '09:00', horaFechamento: '18:00', diasFuncionamento: [1], ...extra });
const DIA = '2027-01-04';

describe('trava do último encaixe', () => {
  it('padrão: o atendimento inteiro cabe antes do fechamento', () => {
    expect(validarHorarioAgendamento(DIA, '17:00', 60, { funcionamento: casa() })).toBeNull();
    expect(validarHorarioAgendamento(DIA, '17:30', 60, { funcionamento: casa() })).toMatch(/termina depois do fechamento/);
  });
  it('liberado: pode terminar depois, mas ainda começa antes do fechamento', () => {
    const f = casa({ permitirPassarFechamento: true });
    expect(validarHorarioAgendamento(DIA, '17:30', 60, { funcionamento: f })).toBeNull();
    expect(validarHorarioAgendamento(DIA, '18:00', 60, { funcionamento: f })).toMatch(/só podem começar/);
  });
});

describe('antecedência mínima do link público', () => {
  const agora = instanteNoFuso(DIA, '10:00');
  const f = casa({ antecedenciaMinimaMinutos: 120 });
  it('recusa antes de agora + antecedência e aceita a partir dela', () => {
    expect(validarHorarioAgendamento(DIA, '11:45', 30, { agora, funcionamento: f, comAntecedencia: true })).toMatch(/2 h de antecedência/);
    expect(validarHorarioAgendamento(DIA, '12:00', 30, { agora, funcionamento: f, comAntecedencia: true })).toBeNull();
  });
  it('vale só no link público: a equipe encaixa sem antecedência', () => {
    expect(validarHorarioAgendamento(DIA, '10:15', 30, { agora, funcionamento: f })).toBeNull();
  });
  it('valores inválidos viram "sem mínimo"', () => {
    expect(lerFuncionamento({ antecedenciaMinimaMinutos: -30 }).antecedenciaMin).toBe(0);
  });
});
