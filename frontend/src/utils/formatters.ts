
export const formatPhone = (value: string) => {
  // Valores mascarados pela API ("(11) *****-**21") são exibidos como vieram
  if (!value || value.includes('*')) return value;
  let digits = value.replace(/[^\d]/g, '');
  // Remove o DDI do Brasil (+55) quando o número vem completo
  if (digits.length > 11 && digits.startsWith('55')) digits = digits.slice(2);
  const phoneNumber = digits.slice(0, 11);
  const phoneNumberLength = phoneNumber.length;

  if (phoneNumberLength <= 2) return phoneNumber;
  if (phoneNumberLength <= 6) return `(${phoneNumber.slice(0, 2)}) ${phoneNumber.slice(2)}`;
  if (phoneNumberLength <= 10) return `(${phoneNumber.slice(0, 2)}) ${phoneNumber.slice(2, 6)}-${phoneNumber.slice(6)}`;
  return `(${phoneNumber.slice(0, 2)}) ${phoneNumber.slice(2, 7)}-${phoneNumber.slice(7)}`;
};

export const formatCpf = (value: string) => {
  if (!value || value.includes('*')) return value;
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
};

export const formatDuration = (minutes: number) => {
  if (!minutes) return '0m';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
};

// Quem tem coluna na AGENDA de atendimento: só quem atende clientes (diferente da escala de trabalho, abaixo)
export const atendeNaAgenda = (employee: { role: string }) => employee.role === 'collaborator';
// Quem entra na escala: atendentes e supervisores. Admin (gestão) e recepção ficam fora da grade.
export const participaDaEscala = (employee: { role: string }) => employee.role === 'collaborator' || employee.role === 'supervisor';

// Senha provisória forte para novos colaboradores (mostrada uma única vez ao supervisor)
export const gerarSenhaProvisoria = () => {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => alfabeto[b % alfabeto.length]).join('');
};

export const formatarReais = (valor: number) =>
  (Number.isFinite(valor) ? valor : 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "1.200", "1.200,50", "99,90" ou "99.90" em centavos. Outro formato: NaN (nunca adivinha: "1.200" já virou R$ 1,20) */
export const lerCentavos = (texto: string) => {
  const limpo = texto.replace(/R\$|\s/g, '');
  const comMilhar = /^[1-9]\d{0,2}(\.\d{3})+(,\d{1,2})?$/.test(limpo);
  if (!comMilhar && !/^\d+([.,]\d{1,2})?$/.test(limpo)) return NaN;
  return Math.round(Number((comMilhar ? limpo.replace(/\./g, '') : limpo).replace(',', '.')) * 100);
};
