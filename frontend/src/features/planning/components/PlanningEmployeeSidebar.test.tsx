import { describe, expect, it } from 'vitest';
import type { Employee } from '../../../types';
import type { DiaEscala } from '../../../utils/escalaCalculator';
import { avaliar } from './PlanningEmployeeSidebar';

const ana = { id: 'ana', name: 'Ana', tipoEscala: '6x1' } as Employee;
const comTurno: DiaEscala = { data: '2026-12-01', tipo: 'trabalho', horaInicio: '08:00', horaFim: '17:00' };

describe('resumo da CLT no painel lateral', () => {
  it('com todos os turnos definidos, diz que está dentro das regras', () => {
    expect(avaliar(ana, [comTurno], '2026-12-')).toMatchObject({ conforme: true, incompleta: false, motivo: 'Nenhum alerta nas regras conferidas (11h entre turnos, folgas e horas da semana)' });
  });

  it('com dia sem turno, não afirma conformidade: pede o turno', () => {
    const r = avaliar(ana, [comTurno, { data: '2026-12-02', tipo: 'trabalho' }], '2026-12-');
    expect(r.incompleta).toBe(true);
    expect(r.motivo).toBe('Defina o turno de 1 dia(s) para conferir a CLT');
  });

  it('com violação, o alerta vem antes do turno que falta', () => {
    const noite: DiaEscala = { data: '2026-12-01', tipo: 'trabalho', horaInicio: '14:00', horaFim: '23:00' };
    const r = avaliar(ana, [noite, { ...comTurno, data: '2026-12-02', horaInicio: '06:00', horaFim: '14:00' }, { data: '2026-12-03', tipo: 'trabalho' }], '2026-12-');
    expect(r).toMatchObject({ conforme: false, incompleta: false });
  });
});
