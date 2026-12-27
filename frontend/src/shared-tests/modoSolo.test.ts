import { describe, expect, it } from 'vitest';
import { abreNaData, avisosDeFechamento, funcionamentoNaData, lerFuncionamento, textoPublico, validarHorarioAgendamento, type HorarioDoDia } from '@shared/agenda';

const dia = (aberto: boolean, almoco = true): HorarioDoDia => ({
  aberto, inicio: '09:00', fim: '18:00', almocoInicio: aberto && almoco ? '12:00' : null, almocoFim: aberto && almoco ? '13:00' : null,
});
// Domingo fechado, seg–sáb 09–18 com almoço 12–13
const semana = [dia(false), dia(true), dia(true), dia(true), dia(true), dia(true), dia(true)];
const SEG = '2027-01-04';
const TER = '2027-01-05';
const DOM = '2027-01-03';
const cfg = (extra: Record<string, unknown> = {}) => lerFuncionamento({
  horaAbertura: '07:00', horaFechamento: '22:00', diasFuncionamento: [0, 1, 2, 3, 4, 5, 6], modoSolo: true, meuHorario: semana, ...extra,
});
const ok = (f: ReturnType<typeof cfg>, data: string, hora: string, dur = 60) => validarHorarioAgendamento(data, hora, dur, { funcionamento: f, intervaloMin: 15 }) === null;

describe('modo solo: Meu Horário na agenda', () => {
  it('segue o Meu Horário (e não o horário da empresa) e fecha o dia desligado', () => {
    const f = cfg();
    expect(ok(f, SEG, '09:00')).toBe(true);
    expect(ok(f, SEG, '07:00')).toBe(false);
    expect(ok(f, SEG, '17:30')).toBe(false);
    expect(abreNaData(f, DOM)).toBe(false);
  });

  it('almoço da semana bloqueia quem invade a pausa', () => {
    const f = cfg();
    expect(ok(f, SEG, '11:30')).toBe(false);
    expect(validarHorarioAgendamento(SEG, '12:00', 30, { funcionamento: f, intervaloMin: 15 })).toMatch(/almoço \(12:00–13:00\)/);
    expect(ok(f, SEG, '11:00')).toBe(true);
    expect(ok(f, SEG, '13:00')).toBe(true);
  });

  it('almoço do dia troca o da semana; "sem almoço" libera a faixa só naquela data', () => {
    const f = cfg({ almocosDoDia: [{ data: SEG, inicio: '13:00', fim: '14:00' }, { data: TER, inicio: null, fim: null }] });
    expect(ok(f, SEG, '12:00')).toBe(true);
    expect(ok(f, SEG, '13:00')).toBe(false);
    expect(ok(f, TER, '12:00')).toBe(true);
    expect(funcionamentoNaData(f, '2027-01-06').almoco).toEqual({ inicio: '12:00', fim: '13:00' });
  });

  it('dia fechado e recesso (dias especiais) valem sobre o Meu Horário', () => {
    const fechado = (data: string) => ({ data, fechado: true, abertura: null, fechamento: null, motivo: 'Recesso' });
    const f = cfg({ diasEspeciais: [fechado(SEG), fechado(TER)] });
    expect(abreNaData(f, SEG)).toBe(false);
    expect(abreNaData(f, TER)).toBe(false);
    expect(abreNaData(f, '2027-01-06')).toBe(true);
  });

  it('sem modo solo, nada muda (Meu Horário e almoço ignorados)', () => {
    const f = cfg({ modoSolo: false });
    expect(ok(f, SEG, '07:00')).toBe(true);
    expect(ok(f, SEG, '12:00')).toBe(true);
    expect(abreNaData(f, DOM)).toBe(true);
  });
});

describe('aviso público de dias fechados', () => {
  it('junta datas seguidas com o mesmo aviso, só dentro da janela, só datas e texto', () => {
    const fechado = (data: string, motivo: string | null) => ({ data, fechado: true, abertura: null, fechamento: null, motivo });
    const f = cfg({ diasEspeciais: [fechado('2027-01-04', 'Recesso'), fechado('2027-01-05', 'Recesso'), fechado('2027-01-08', null), fechado('2027-03-01', 'Longe')] });
    const avisos = avisosDeFechamento(f, '2027-01-02', 14);
    expect(avisos).toEqual([
      { dataInicio: '2027-01-04', dataFim: '2027-01-05', motivoPublico: 'Recesso' },
      { dataInicio: '2027-01-08', dataFim: '2027-01-08', motivoPublico: null },
    ]);
    expect(Object.keys(avisos[0]).sort()).toEqual(['dataFim', 'dataInicio', 'motivoPublico']);
  });

  it('sanitiza o motivo: sem tags nem controle, uma linha, até 160', () => {
    expect(textoPublico('<b>Feriado</b>\n<script>x</script> volto')).toBe('Feriado x volto');
    expect(textoPublico('a'.repeat(300))).toHaveLength(160);
    expect(textoPublico('   ')).toBeNull();
  });
});
