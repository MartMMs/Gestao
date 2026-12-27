// CSV de "Horas Previstas" para o Excel em pt-BR: mesmo formato e proteção contra fórmula de @shared/csv
import { montarCsv } from '@shared/csv';

export type LinhaHorasPrevistas = { nome: string; cargo?: string; dias: number; semTurno: number; normais: number; extras: number; total: number };

const horas = (valor: number) => String(Math.round(valor * 100) / 100).replace('.', ',');

export function csvHorasPrevistas(linhas: LinhaHorasPrevistas[], mesLabel: string): string {
  const cabecalho = ['Colaborador', 'Cargo', 'Mês', 'Dias trabalhados', 'Dias sem turno', 'Horas normais', 'Horas extras', 'Total'];
  const numeros = (l: Pick<LinhaHorasPrevistas, 'dias' | 'semTurno' | 'normais' | 'extras' | 'total'>) => [l.dias, l.semTurno, l.normais, l.extras, l.total].map(horas);
  const soma = (campo: 'dias' | 'semTurno' | 'normais' | 'extras' | 'total') => linhas.reduce((s, l) => s + l[campo], 0);
  const total = { dias: soma('dias'), semTurno: soma('semTurno'), normais: soma('normais'), extras: soma('extras'), total: soma('total') };
  return montarCsv([cabecalho, ...linhas.map((l) => [l.nome, l.cargo || '', mesLabel, ...numeros(l)]), ['Total', '', mesLabel, ...numeros(total)]]) + '\r\n';
}
