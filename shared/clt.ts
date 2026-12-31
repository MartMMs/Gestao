import { formatarDataBR } from './datasBR';
/**
 * utils/cltValidator.ts
 * Validações de conformidade com a CLT baseadas na malha de escala.
 */

import { type DiaEscala } from './escala';
import { horarioParaMinutos } from './agenda';

export interface AnaliseConformidadeCLT {
  interjornada: {
    conforme: boolean;
    menorInterjornada: number; // em horas
    alertas: string[];
  };
  cargaSemanal: {
    conforme: boolean;
    cargaTotal: number; // em horas
    limite: number; // em horas, o que valia na semana analisada
    semanaAnalisada: string;
    alertas: string[];
  };
  descansoRemunerado: {
    conforme: boolean;
    ultimaFolga: string;
    diasSemFolga: number;
    semanasSemDoisDescansos: string[]; // segundas-feiras
    alertas: string[];
  };
  statusGeral: boolean;
  resumo: string[];
}

export interface ViolacaoInterjornada {
  dataTurnoAnterior: string;
  dataTurnoAtual: string;
  descansoHoras: number;
  turnoAnterior: string;
  turnoAtual: string;
}

export interface ViolacaoSetimoDia {
  data: string;
  diasConsecutivos: number;
}

export const INTERJORNADA_MINIMA_HORAS = 11;
export const LIMITE_DIAS_CONSECUTIVOS_TRABALHO = 6; // violacao no 7o dia
// CF, art. 7º, XV, com a EC 141/2026 (art. 10, I): dois descansos semanais a partir desta data
export const INICIO_DOIS_DESCANSOS = '2026-12-16';
const INICIO_42_HORAS = '2026-12-16';
const INICIO_40_HORAS = '2027-12-16';
const MAX_DIAS_TRABALHO_NA_SEMANA = 5;

/** Limite da jornada semanal no dia (CF, art. 7º, XIII, com o art. 6º da EC 141/2026): 44h, 42h e depois 40h */
export const limiteSemanalHoras = (data: string) => (data >= INICIO_40_HORAS ? 40 : data >= INICIO_42_HORAS ? 42 : 44);

/** As mesmas datas por extenso, para as telas não escreverem à mão */
export const TEXTO_LIMITE_SEMANAL = `44h antes de ${formatarDataBR(INICIO_42_HORAS)}, 42h a partir dessa data e 40h a partir de ${formatarDataBR(INICIO_40_HORAS)}`;

const HOUR_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

const isValidDate = (value: string): boolean => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
};

const isValidHour = (value?: string): value is string => Boolean(value && HOUR_PATTERN.test(value));

const parseDate = (value: string): Date | null => {
  if (!isValidDate(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 0, 0, 0, 0);
};

const combineDateAndHour = (date: string, hour: string): Date | null => {
  const baseDate = parseDate(date);
  if (!baseDate || !isValidHour(hour)) return null;

  return new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 0, horarioParaMinutos(hour), 0, 0);
};

const roundHour = (value: number) => Math.round(value * 10) / 10;

const toDayNumber = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()) / 86_400_000;

const formatDateBR = (value: string) => {
  const [year, month, day] = value.split('-');
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
};

const formatTurno = (dia: DiaEscala, fallback: { inicio: string; fim: string }) => (
  dia.turno && dia.turno.includes('-') ? dia.turno : `${fallback.inicio}-${fallback.fim}`
);

const getShiftHours = (dia: DiaEscala): { inicio: string; fim: string } | null => {
  if (dia.tipo !== 'trabalho') return null;

  if (isValidHour(dia.horaInicio) && isValidHour(dia.horaFim)) {
    return { inicio: dia.horaInicio, fim: dia.horaFim };
  }

  if (typeof dia.turno === 'string' && dia.turno.includes('-')) {
    const [inicio, fim] = dia.turno.split('-').map((value) => value.trim());
    if (isValidHour(inicio) && isValidHour(fim)) {
      return { inicio, fim };
    }
  }

  return null;
};

const getShiftDateRange = (dia: DiaEscala): { inicio: Date; fim: Date; turnoLabel: string } | null => {
  const shiftHours = getShiftHours(dia);
  if (!shiftHours) return null;

  const start = combineDateAndHour(dia.data, shiftHours.inicio);
  const end = combineDateAndHour(dia.data, shiftHours.fim);
  if (!start || !end) return null;

  const adjustedEnd = new Date(end);
  if (adjustedEnd.getTime() <= start.getTime()) {
    adjustedEnd.setDate(adjustedEnd.getDate() + 1);
  }

  return {
    inicio: start,
    fim: adjustedEnd,
    turnoLabel: formatTurno(dia, shiftHours),
  };
};

/**
 * Função pura para calcular a diferença entre fim do turno anterior
 * e início do turno atual.
 */
export function calcularDiferencaInterjornada(
  fimTurnoAnterior: Date,
  inicioTurnoAtual: Date,
): { conforme: boolean; horasDescanso: number } {
  const horasExatas = (inicioTurnoAtual.getTime() - fimTurnoAnterior.getTime()) / 3_600_000;

  // Compara o valor exato: arredondar antes deixaria 10h58 passar como 11h
  return {
    conforme: horasExatas >= INTERJORNADA_MINIMA_HORAS,
    horasDescanso: roundHour(horasExatas),
  };
}

/**
 * Analisa interjornada na malha de escala e retorna violações (< 11h).
 */
export function analisarInterjornadaEscala(diasEscala: DiaEscala[]): {
  conforme: boolean;
  menorInterjornada: number;
  violacoes: ViolacaoInterjornada[];
  alertas: string[];
} {
  const ordered = [...diasEscala]
    .filter((dia) => dia.tipo === 'trabalho')
    .sort((a, b) => a.data.localeCompare(b.data));

  const pairs: Array<{ descansoHoras: number; violacao?: ViolacaoInterjornada }> = [];

  for (let index = 1; index < ordered.length; index += 1) {
    const anterior = ordered[index - 1];
    const atual = ordered[index];

    const anteriorRange = getShiftDateRange(anterior);
    const atualRange = getShiftDateRange(atual);
    if (!anteriorRange || !atualRange) continue;

    const resultado = calcularDiferencaInterjornada(anteriorRange.fim, atualRange.inicio);

    const possibleViolation: ViolacaoInterjornada | undefined = resultado.conforme
      ? undefined
      : {
          dataTurnoAnterior: anterior.data,
          dataTurnoAtual: atual.data,
          descansoHoras: resultado.horasDescanso,
          turnoAnterior: anteriorRange.turnoLabel,
          turnoAtual: atualRange.turnoLabel,
        };

    pairs.push({
      descansoHoras: resultado.horasDescanso,
      violacao: possibleViolation,
    });
  }

  const violacoes = pairs
    .map((pair) => pair.violacao)
    .filter((pair): pair is ViolacaoInterjornada => Boolean(pair));

  const menorInterjornada = pairs.length > 0
    ? Math.min(...pairs.map((pair) => pair.descansoHoras))
    : 24;

  const alertas = violacoes.map((violacao) => (
    `❌ Interjornada abaixo do mínimo em ${formatDateBR(violacao.dataTurnoAtual)}: ${violacao.descansoHoras}h (${violacao.turnoAnterior} → ${violacao.turnoAtual}).`
  ));

  return {
    conforme: violacoes.length === 0,
    menorInterjornada,
    violacoes,
    alertas,
  };
}

/**
 * Função pura para rastrear 7 dias consecutivos de trabalho sem folga (DSR).
 */
export function analisarSetimoDiaConsecutivo(diasEscala: DiaEscala[]): {
  conforme: boolean;
  sequenciaAtual: number;
  maiorSequencia: number;
  violacoes: ViolacaoSetimoDia[];
  ultimaFolga: string | null;
  alertas: string[];
} {
  // Uma entrada por data; se houver duplicidade, prevalece "trabalho" (não pode esconder dias trabalhados)
  const porData = new Map<string, DiaEscala>();
  for (const dia of diasEscala) {
    const existente = porData.get(dia.data);
    if (!existente || dia.tipo === 'trabalho') porData.set(dia.data, dia);
  }
  const ordered = [...porData.values()].sort((a, b) => a.data.localeCompare(b.data));

  let sequenciaAtual = 0;
  let maiorSequencia = 0;
  let previousDate: Date | null = null;
  let previousWasWork = false;

  const violacoes: ViolacaoSetimoDia[] = [];

  for (const dia of ordered) {
    const currentDate = parseDate(dia.data);
    if (!currentDate) continue;

    const isWorkDay = dia.tipo === 'trabalho';
    const hasGap = previousDate ? toDayNumber(currentDate) - toDayNumber(previousDate) !== 1 : false;

    if (isWorkDay) {
      const continuaSequencia = previousWasWork && !hasGap;
      sequenciaAtual = continuaSequencia ? sequenciaAtual + 1 : 1;
      maiorSequencia = Math.max(maiorSequencia, sequenciaAtual);

      if (sequenciaAtual >= 7) {
        violacoes.push({
          data: dia.data,
          diasConsecutivos: sequenciaAtual,
        });
      }
    } else {
      sequenciaAtual = 0;
    }

    previousDate = currentDate;
    previousWasWork = isWorkDay;
  }

  const ultimaFolga = [...ordered]
    .reverse()
    .find((dia) => dia.tipo !== 'trabalho')?.data || null;

  const alertas: string[] = [];

  if (violacoes.length > 0) {
    const firstViolation = violacoes[0];
    alertas.push(
      `❌ DSR violado: sequência de ${firstViolation.diasConsecutivos} dias consecutivos de trabalho (primeira ocorrência em ${formatDateBR(firstViolation.data)}).`,
    );
  } else if (sequenciaAtual === LIMITE_DIAS_CONSECUTIVOS_TRABALHO) {
    alertas.push('⚠️ DSR no limite: colaborador com 6 dias consecutivos de trabalho.');
  }

  return {
    conforme: violacoes.length === 0,
    sequenciaAtual,
    maiorSequencia,
    violacoes,
    ultimaFolga,
    alertas,
  };
}

/**
 * O máximo de trabalho que cabe num turno de `h` horas respeitando o intervalo da CLT (art. 71), que depende das horas
 * TRABALHADAS: até 4h, nenhum; até 6h, 15 min; acima de 6h, 1h. O turno guarda só início e fim, então o intervalo real
 * não fica registrado e a conta assume o mínimo legal. Cresce com o turno: 6h15 a 7h dá 6h (trabalhar mais exigiria 1h
 * de pausa), 4h a 4h15 dá 4h.
 */
const trabalhoMaximoNoTurno = (h: number) => (h <= 4 ? h : Math.max(4, Math.min(h - 0.25, 6), h - 1));

// Horas trabalhadas num dia: o turno (que vira a meia-noite conta até o fim no dia seguinte) menos o intervalo mínimo
export const horasDoDia = (dia: DiaEscala): number => {
  // Mesma regra de "tem turno" da tela (horaInicio/horaFim válidos ou o campo turno): dia sem turno não soma horas
  const turno = getShiftHours(dia);
  if (!turno) return 0;
  const minutos = horarioParaMinutos(turno.fim) - horarioParaMinutos(turno.inicio);
  if (Number.isNaN(minutos)) return 0;
  return trabalhoMaximoNoTurno((minutos < 0 ? minutos + 24 * 60 : minutos) / 60);
};

/** Segunda-feira (YYYY-MM-DD) da semana do dia */
export const inicioDaSemana = (dataISO: string): string => {
  const data = new Date(`${dataISO}T12:00:00Z`);
  data.setUTCDate(data.getUTCDate() - ((data.getUTCDay() + 6) % 7));
  return data.toISOString().slice(0, 10);
};

const domingoDaSemana = (segunda: string) => new Date(Date.parse(`${segunda}T12:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);

/** Limite da semana que começa em `segunda`: na semana em que a lei muda, já vale o limite novo */
export const limiteDaSemana = (segunda: string) => limiteSemanalHoras(domingoDaSemana(segunda));

/**
 * Semanas (chave = a segunda) com mais de 5 dias de trabalho, ou seja, sem os dois descansos da lei.
 * shortcut: feriado que cai em dia útil conta aqui como descanso, separar se o RH precisar cobrar o feriado à parte.
 */
export function semanasSemDoisDescansos(diasEscala: DiaEscala[]): string[] {
  const trabalhados = new Map<string, number>();
  for (const dia of diasEscala) {
    if (dia.tipo !== 'trabalho') continue;
    const semana = inicioDaSemana(dia.data);
    trabalhados.set(semana, (trabalhados.get(semana) ?? 0) + 1);
  }
  return [...trabalhados]
    .filter(([semana, dias]) => dias > MAX_DIAS_TRABALHO_NA_SEMANA && domingoDaSemana(semana) >= INICIO_DOIS_DESCANSOS)
    .map(([semana]) => semana)
    .sort();
}

/**
 * Horas extras (acima do limite legal na semana de segunda a domingo) que caem nos dias do mês `prefixoMes` ("YYYY-MM-").
 * A semana conta inteira, mesmo cruzando o mês; o excedente cai nos últimos dias trabalhados da semana.
 */
export function horasExtrasNoMes(diasEscala: DiaEscala[], prefixoMes: string): number {
  const acumulado = new Map<string, number>();
  let extras = 0;
  for (const dia of [...diasEscala].sort((a, b) => a.data.localeCompare(b.data))) {
    const semana = inicioDaSemana(dia.data);
    const antes = acumulado.get(semana) ?? 0;
    const depois = antes + horasDoDia(dia);
    acumulado.set(semana, depois);
    if (dia.data.startsWith(prefixoMes)) {
      const limite = limiteDaSemana(semana);
      extras += Math.max(0, depois - limite) - Math.max(0, antes - limite);
    }
  }
  return extras;
}

/** Horas de trabalho de cada semana (segunda a domingo, chave = a segunda): a conta única do limite semanal */
export function horasPorSemana(diasEscala: DiaEscala[]): Map<string, number> {
  const porSemana = new Map<string, number>();
  for (const dia of diasEscala) {
    const semana = inicioDaSemana(dia.data);
    porSemana.set(semana, (porSemana.get(semana) ?? 0) + horasDoDia(dia));
  }
  return porSemana;
}

/**
 * Semana (segunda a domingo) mais pesada da malha, medida contra o limite dela (o limite muda por data). A lei limita
 * cada semana: uma semana de 60h não pode sumir na média do mês.
 */
export function calcularMaiorCargaSemanal(diasEscala: DiaEscala[]): { horas: number; inicioSemana: string | null } {
  let maior = { horas: 0, inicioSemana: null as string | null, excesso: -Infinity };
  for (const [semana, horas] of horasPorSemana(diasEscala)) {
    const excesso = horas - limiteDaSemana(semana);
    if (horas > 0 && excesso > maior.excesso) maior = { horas, inicioSemana: semana, excesso };
  }
  return { horas: Math.round(maior.horas * 10) / 10, inicioSemana: maior.inicioSemana };
}

/**
 * Média semanal do período. Usada na 12x36 (CLT art. 59-A): o regime alterna semanas de 36h e 48h e é legal desde que a
 * média fique dentro do limite; cobrar o limite semana a semana marcaria toda 12x36 como irregular.
 */
export function calcularCargaSemanalMedia(diasEscala: DiaEscala[]): number {
  if (diasEscala.length === 0) return 0;
  const total = diasEscala.reduce((soma, dia) => soma + horasDoDia(dia), 0);
  return Math.round((total / (diasEscala.length / 7)) * 10) / 10;
}

/** Aviso único da API e das telas para `semanasSemDoisDescansos` */
export const mensagemSemDoisDescansos = (semanas: string[]) =>
  `Menos de 2 folgas ${semanas.length === 1 ? 'na semana' : `em ${semanas.length} semanas, a primeira`} de ${formatarDataBR(semanas[0])}. Desde ${formatarDataBR(INICIO_DOIS_DESCANSOS)} a lei pede duas por semana, salvo acordo ou convenção coletiva.`;

/**
 * Análise completa de conformidade CLT baseada na malha de escala.
 */
export function analisarConformidadeCLT(diasEscala: DiaEscala[], opcoes: { tipoEscala?: string } = {}): AnaliseConformidadeCLT {
  const interjornada = analisarInterjornadaEscala(diasEscala);
  const setimoDia = analisarSetimoDiaConsecutivo(diasEscala);

  const regime12x36 = opcoes.tipoEscala === '12x36';
  const maiorSemana = calcularMaiorCargaSemanal(diasEscala);
  const cargaTotal = regime12x36 ? calcularCargaSemanalMedia(diasEscala) : maiorSemana.horas;
  const semanaAnalisada = regime12x36
    ? 'média do período (12x36)'
    : maiorSemana.inicioSemana ? `semana de ${formatarDataBR(maiorSemana.inicioSemana)}` : 'N/A';

  const ultimoDia = diasEscala.reduce((ultimo, dia) => (dia.data > ultimo ? dia.data : ultimo), '');
  const limite = !regime12x36 && maiorSemana.inicioSemana ? limiteDaSemana(maiorSemana.inicioSemana) : limiteSemanalHoras(ultimoDia);
  const cargaConforme = cargaTotal <= limite;
  const alertasCarga = cargaConforme
    ? []
    : [regime12x36
      ? `⚠️ Média de ${cargaTotal}h semanais na 12x36 excede o limite legal de ${limite}h.`
      : `⚠️ Carga de ${cargaTotal}h na ${semanaAnalisada} excede o limite legal de ${limite}h semanais.`];

  const semanasSemDescanso = semanasSemDoisDescansos(diasEscala);
  const alertasDescanso = semanasSemDescanso.length > 0 ? [`⚠️ ${mensagemSemDoisDescansos(semanasSemDescanso)}`] : [];

  const resumo = [
    ...interjornada.alertas,
    ...setimoDia.alertas,
    ...alertasDescanso,
    ...alertasCarga,
  ];

  if (resumo.length === 0) {
    resumo.push('✅ Nenhum alerta de descanso entre jornadas, folgas da semana ou carga semanal.');
  }

  return {
    interjornada: {
      conforme: interjornada.conforme,
      menorInterjornada: interjornada.menorInterjornada,
      alertas: interjornada.alertas,
    },
    cargaSemanal: {
      conforme: cargaConforme,
      cargaTotal,
      limite,
      semanaAnalisada,
      alertas: alertasCarga,
    },
    descansoRemunerado: {
      conforme: setimoDia.conforme && semanasSemDescanso.length === 0,
      ultimaFolga: setimoDia.ultimaFolga || 'Não registrada',
      diasSemFolga: setimoDia.sequenciaAtual,
      semanasSemDoisDescansos: semanasSemDescanso,
      alertas: [...setimoDia.alertas, ...alertasDescanso],
    },
    statusGeral: interjornada.conforme && setimoDia.conforme && semanasSemDescanso.length === 0 && cargaConforme,
    resumo,
  };
}
