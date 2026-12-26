import { describe, expect, it } from 'vitest';
import type { Appointment } from '../../../types';
import { estaSemBaixa, resumoDoProfissional } from './appointmentCore';

const ag = (id: string, date: string, time: string, status: Appointment['status'] = 'scheduled'): Appointment => ({
  id, clientName: id, contact: '', services: [], date, time, guests: 1, specialNeeds: [], assignedEmployeeId: 'p1', status,
});

describe('cartões do Portal do Colaborador', () => {
  it('conta só os concluídos do mês', () => {
    const r = resumoDoProfissional([
      ag('a', '2026-12-01', '09:00', 'completed'), ag('b', '2026-12-10', '09:00', 'completed'),
      ag('mes-passado', '2026-11-30', '09:00', 'completed'), ag('falta', '2026-12-02', '09:00', 'no_show'), ag('aberto', '2026-12-03', '09:00'),
    ], '2026-12-10', '12:00');
    expect(r.concluidosNoMes).toBe(2);
  });

  it('próximo cliente é o primeiro que ainda não começou', () => {
    const dia = [ag('tarde', '2026-12-10', '16:00'), ag('cedo', '2026-12-10', '09:00'), ag('proximo', '2026-12-10', '14:00'), ag('amanha', '2026-12-11', '08:00')];
    expect(resumoDoProfissional(dia, '2026-12-10', '13:25').proximo?.id).toBe('proximo');
    expect(resumoDoProfissional(dia, '2026-12-10', '17:00').proximo).toBeUndefined();
  });

  it('sem baixa: hoje também conta, depois que o atendimento termina', () => {
    const app = ag('x', '2026-12-10', '09:00'); // sem serviço, 60 min: termina 10:00 em Brasília
    expect(estaSemBaixa(app, [], new Date('2026-12-10T12:30:00Z'))).toBe(false);
    expect(estaSemBaixa(app, [], new Date('2026-12-10T16:25:00Z'))).toBe(true);
    expect(estaSemBaixa({ ...app, status: 'completed' }, [], new Date('2026-12-10T16:25:00Z'))).toBe(false);
  });
});
