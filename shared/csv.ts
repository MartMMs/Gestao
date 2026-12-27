// CSV para o Excel pt-BR (separador ;, BOM para acentos). Usado pela exportação de clientes e pelo relatório financeiro.

// Campo que começa (mesmo depois de espaços) com = + - @ tab ou quebra de linha vira fórmula no Excel/LibreOffice:
// o apóstrofo força texto (CSV injection)
export const campoCsv = (valor: string | null | undefined = '') => {
  const v = valor ?? '';
  // Número puro ("-5,00", estorno) não é fórmula: segue como número
  const formula = /^[\s]*[=+\-@\t\r\n]/.test(v) && !/^-\d+([.,]\d+)?$/.test(v);
  return `"${(formula ? `'${v}` : v).replace(/"/g, '""')}"`;
};

/** Linhas já em texto (números formatados pelo chamador) -> conteúdo do arquivo */
export const montarCsv = (linhas: Array<Array<string | null | undefined>>) =>
  `﻿${linhas.map((l) => l.map(campoCsv).join(';')).join('\r\n')}`;
