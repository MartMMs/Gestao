/** Baixa um conteúdo gerado no navegador como arquivo (sem passar pelo servidor) */
export const baixarArquivo = (nome: string, conteudo: string, tipo = 'text/csv;charset=utf-8') => {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.appendChild(link); // Firefox antigo só baixa link que está na página
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};
