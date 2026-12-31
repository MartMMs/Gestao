import { describe, expect, it } from 'vitest';
import { diaNoTotem } from './escalaService';

const contrato = (tipoEscala: string | null, turnoPadrao: string | null = null) => ({ id: 'p1', tipoEscala, folgasDomingoNoMes: 2, turnoPadrao });
const SABADO = '2027-01-23';
const DOMINGO = '2027-01-24';
const SEGUNDA = '2027-01-25';

describe('diaNoTotem', () => {
  it('folga do contrato não é oferecida ao cliente', () => {
    expect(diaNoTotem(contrato('5x2'), SABADO, null, false)?.tipo).not.toBe('trabalho');
    expect(diaNoTotem(contrato('6x1'), DOMINGO, null, false)?.tipo).not.toBe('trabalho');
    expect(diaNoTotem(contrato('6x1'), SABADO, null, false)?.tipo).toBe('trabalho');
    expect(diaNoTotem(contrato('5x2'), SEGUNDA, null, false)?.tipo).toBe('trabalho');
  });

  it('o ajuste salvo na escala vale mais que o contrato, nos dois sentidos', () => {
    expect(diaNoTotem(contrato('5x2'), SABADO, { tipo: 'trabalho' }, false)?.tipo).toBe('trabalho');
    expect(diaNoTotem(contrato('5x2'), SEGUNDA, { tipo: 'folga' }, false)?.tipo).toBe('folga');
  });

  it('dia de trabalho leva o turno padrão do cadastro', () => {
    expect(diaNoTotem(contrato('5x2', '09:00-15:00'), SEGUNDA, null, false)?.turno).toBe('09:00-15:00');
    expect(diaNoTotem(contrato('5x2', '09:00-15:00'), SEGUNDA, { tipo: 'trabalho', turno: '12:00-18:00' }, false)?.turno).toBe('12:00-18:00');
  });

  it('cadastro antigo sem tipo segue o 6x1 que a tela mostra', () => {
    expect(diaNoTotem(contrato(null), DOMINGO, null, false)?.tipo).not.toBe('trabalho');
    expect(diaNoTotem(contrato(null), SABADO, null, false)?.tipo).toBe('trabalho');
  });

  it('modo solo: só o ajuste salvo vale (não há tela de escala para trocar a folga do contrato)', () => {
    expect(diaNoTotem(contrato('6x1'), DOMINGO, null, true)).toBeNull();
    expect(diaNoTotem(contrato('6x1'), DOMINGO, { tipo: 'folga' }, true)?.tipo).toBe('folga');
  });
});
