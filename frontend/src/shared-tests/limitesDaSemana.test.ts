import { describe, expect, it } from 'vitest';
import { analisarConformidadeCLT, horasExtrasNoMes, limiteDaSemana, limiteSemanalHoras, semanasSemDoisDescansos } from '@shared/clt';
import { gerarEscalaComRegras, type DiaEscala } from '@shared/escala';

// EC 141/2026: 42h e duas folgas por semana desde 16/12/2026; 40h desde 16/12/2027
const semana = (segunda: string, diasTrabalhados: number, turno = '08:00-17:00'): DiaEscala[] => Array.from({ length: 7 }, (_, i) => {
  const data = new Date(Date.parse(`${segunda}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
  return i < diasTrabalhados ? { data, tipo: 'trabalho', turno } : { data, tipo: 'folga' };
});

describe('limites da semana (EC 141/2026)', () => {
  it('44h até 15/12/2026, 42h até 15/12/2027 e 40h depois', () => {
    expect(['2026-12-15', '2026-12-16', '2027-12-15', '2027-12-16'].map(limiteSemanalHoras)).toEqual([44, 42, 42, 40]);
  });
  it('a semana em que a lei muda já segue o limite novo', () => {
    expect(['2026-12-07', '2026-12-14', '2027-12-06', '2027-12-13'].map(limiteDaSemana)).toEqual([44, 42, 42, 40]);
  });
  it('cinco dias por semana passam; seis só passam antes da lei', () => {
    expect(semanasSemDoisDescansos(semana('2026-12-07', 6))).toEqual([]);
    expect(semanasSemDoisDescansos(semana('2026-12-14', 6))).toEqual(['2026-12-14']);
    expect(semanasSemDoisDescansos(semana('2027-01-04', 5))).toEqual([]);
  });
  it('a mesma semana de 43h45 passa antes e estoura depois, com o limite certo no aviso e na hora extra', () => {
    const turno = '08:00-17:45'; // 8h45 por dia, 43h45 em cinco dias
    expect(analisarConformidadeCLT(semana('2026-12-07', 5, turno)).statusGeral).toBe(true);
    const depois = analisarConformidadeCLT(semana('2027-01-04', 5, turno));
    expect(depois.statusGeral).toBe(false);
    expect(depois.cargaSemanal.limite).toBe(42);
    expect(horasExtrasNoMes(semana('2027-01-04', 5, turno), '2027-01-')).toBe(1.75);
  });
  it('a semana analisada é a que mais passa do limite dela, não a de mais horas', () => {
    const antes = semana('2026-12-07', 5, '08:00-17:45'); // 43h45 de 44h
    const depois = semana('2026-12-21', 5, '08:00-17:30'); // 42h30 de 42h
    expect(analisarConformidadeCLT([...antes, ...depois]).cargaSemanal).toMatchObject({ conforme: false, limite: 42, cargaTotal: 42.5 });
  });
  it('5x2 e 12x36 nascem dentro da regra das folgas; 6x1 e 5x1 recebem aviso', () => {
    const sem = (tipo: '6x1' | '5x2' | '5x1' | '12x36') => semanasSemDoisDescansos(gerarEscalaComRegras({ tipo, dataInicio: '2027-02-01' }, 28, { folgasDomingoNoMes: 2 })).length;
    expect(sem('5x2')).toBe(0);
    expect(sem('12x36')).toBe(0);
    expect(sem('6x1')).toBeGreaterThan(0);
    expect(sem('5x1')).toBeGreaterThan(0);
  });
});
