import { describe, expect, it } from 'vitest';
import { campoCsv, montarCsv } from './csv';

describe('csv', () => {
  it('neutraliza fórmula (inclusive com espaço, tab ou quebra antes) e mantém número negativo', () => {
    for (const v of ['=1+1', '+cmd', '@x', ' =1', '\t=1', '\n=1', '-1+2', '=cmd|"/c calc"!A1']) expect(campoCsv(v).startsWith(`"'`)).toBe(true);
    expect(campoCsv('-5,00')).toBe('"-5,00"');
  });
  it('escapa aspas, aceita vazio e monta com BOM, ";" e CRLF', () => {
    expect(campoCsv('Ana "Aninha"')).toBe('"Ana ""Aninha"""');
    expect(campoCsv(null)).toBe('""');
    expect(montarCsv([['a', 'b;c'], ['=x', undefined]])).toBe('\uFEFF"a";"b;c"\r\n"\'=x";""');
  });
});
