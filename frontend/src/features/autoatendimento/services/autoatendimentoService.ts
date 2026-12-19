import type { CampoPublico, ValorResposta } from '@shared/formularioAnamnese';
import { getApiUrl } from '../../../config/api';
import { isAutoatendimentoHost, noCaminho, slugDaUrl } from '../../../config/hosts';
import { cabecalhoCsrf, carregarTokenCsrf } from '../../../api';
import {
  Service,
  AutoatendimentoDisponibilidadeResponse,
  AutoatendimentoReservaSession,
  AutoatendimentoConfig,
  ConfiguracaoEmpresa,
  Voucher,
} from '../../../types';

// Empresa do totem: a do link (/<slug>) ou, aberto dentro do portal, a de quem está logado (definirEmpresaDoTotem)
let slugTotem: string | null = isAutoatendimentoHost() || noCaminho('/totem') ? slugDaUrl() : null;
export const definirEmpresaDoTotem = (slug: string | null) => { slugTotem = slug; };
export const empresaDoTotem = () => slugTotem;
const getBaseUrl = () => `${getApiUrl()}/autoatendimento${slugTotem ? `/${slugTotem}` : ''}`;
export const MENSAGEM_NAO_ENCONTRADA = 'Página não encontrada. Confira o link de agendamento.';

const MENSAGEM_SEM_CONEXAO = 'Sem conexão com o servidor no momento. Verifique a internet do totem ou peça ajuda na recepção.';

// fetch do totem: falha de rede vira mensagem em português (nunca "Failed to fetch" na tela do cliente)
const fetchTotem = async (url: string, init?: RequestInit, mensagemSemConexao = MENSAGEM_SEM_CONEXAO) => {
  try {
    return await fetch(url, init);
  } catch {
    throw new Error(mensagemSemConexao);
  }
};

export async function fetchFormularioTotem(): Promise<{ campos: CampoPublico[]; exigeConsentimentoLgpd: boolean }> {
  const res = await fetchTotem(`${getBaseUrl()}/formulario`);
  if (!res.ok) throw new Error('Falha ao carregar as perguntas do atendimento.');
  return res.json();
}

export async function fetchAutoatendimentoEmpresa(): Promise<ConfiguracaoEmpresa> {
  const res = await fetchTotem(`${getBaseUrl()}/empresa`);
  if (res.status === 404) throw new Error(MENSAGEM_NAO_ENCONTRADA);
  if (!res.ok) {
    throw new Error('Falha ao carregar dados da empresa.');
  }
  return res.json();
}

const MUITOS_ACESSOS = 'Muitos acessos agora. Aguarde um minuto e toque em Tentar novamente.';

export async function fetchAutoatendimentoConfig(): Promise<AutoatendimentoConfig> {
  const res = await fetchTotem(`${getBaseUrl()}/config`);
  if (!res.ok) {
    throw new Error(res.status === 429 ? MUITOS_ACESSOS : res.status === 404 ? MENSAGEM_NAO_ENCONTRADA : 'Falha ao carregar configurações de autoatendimento.');
  }
  return res.json();
}

export async function updateAutoatendimentoConfig(
  config: Partial<AutoatendimentoConfig>
): Promise<AutoatendimentoConfig> {
  // Autenticado pelo cookie de sessão da equipe (o totem público nunca envia credenciais)
  if (!Object.keys(cabecalhoCsrf()).length) await carregarTokenCsrf();
  const res = await fetchTotem(`${getBaseUrl()}/config`, {
    method: 'PUT',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...cabecalhoCsrf(),
    },
    body: JSON.stringify(config),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.erro || 'Falha ao salvar configurações de autoatendimento.');
  }
  return data;
}

export async function fetchAutoatendimentoServicos(): Promise<Service[]> {
  const res = await fetchTotem(`${getBaseUrl()}/servicos`);
  if (!res.ok) {
    throw new Error(res.status === 429 ? MUITOS_ACESSOS : res.status === 404 ? MENSAGEM_NAO_ENCONTRADA : 'Falha ao carregar catálogo de serviços.');
  }
  return res.json();
}

export async function fetchAutoatendimentoDisponibilidade(
  servicoIdsOrId: string | string[],
  data: string,
  pessoas = 1,
): Promise<AutoatendimentoDisponibilidadeResponse> {
  const queryParam = Array.isArray(servicoIdsOrId)
    ? `servicoIds=${encodeURIComponent(servicoIdsOrId.join(','))}`
    : `servicoId=${encodeURIComponent(servicoIdsOrId)}`;

  const res = await fetchTotem(`${getBaseUrl()}/disponibilidade?${queryParam}&data=${encodeURIComponent(data)}&pessoas=${pessoas}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.erro || 'Falha ao buscar horários disponíveis.');
  }
  return res.json();
}

export async function reservarSlotAutoatendimento(params: {
  servicoId?: string;
  servicoIds?: string[];
  data: string;
  horario: string;
  terapeutaId?: string;
  terapeutaIds?: string[];
  salaId?: string;
  pessoas?: number;
}): Promise<{
  sucesso: boolean;
  sessionToken: string;
  lockExpiresAt: number;
  tempoRestanteSegundos: number;
  detalhes: AutoatendimentoReservaSession;
}> {
  const payload = {
    ...params,
    servicoId: params.servicoId || (params.servicoIds && params.servicoIds[0]) || '',
    servicoIds: params.servicoIds || (params.servicoId ? [params.servicoId] : []),
  };

  const res = await fetchTotem(`${getBaseUrl()}/reservar-slot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    // status junto: a tela só manda "escolher outro" quando o horário foi ocupado (409), não num 429 ou 400
    throw Object.assign(new Error(data.erro || 'Não foi possível reservar este horário.'), { status: res.status });
  }

  return data;
}

export async function consultarSessaoAutoatendimento(
  sessionToken: string
): Promise<AutoatendimentoReservaSession & { tempoRestanteSegundos: number; expirado: boolean }> {
  const res = await fetchTotem(`${getBaseUrl()}/sessao/${sessionToken}`);
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.erro || 'Sessão expirada ou não encontrada.');
  }

  return data;
}

// Identificação rápida: só diz se há cadastro com este CPF ou telefone (a API nunca devolve dados dele)
// limite: o dispositivo passou do limite de consultas (429); a tela segue com o formulário completo
export async function identificarClienteTotem(documento: string): Promise<{ encontrado: boolean; limite?: boolean }> {
  const res = await fetchTotem(`${getBaseUrl()}/identificar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ documento }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 429) return { encontrado: false, limite: true };
  if (!res.ok) throw new Error(data.erro || 'Não foi possível consultar o cadastro agora. Preencha seus dados para continuar.');
  return data;
}

// Dados que o cliente digita na identificação e seguem até a confirmação
export type DadosClienteTotem = {
  nome: string;
  telefone: string;
  cpf: string;
  observacoesSaude: string;
  // Autorização LGPD marcada na identificação: o servidor recusa a reserva sem ela
  consentimento: true;
  // Versão do texto aceito (shared/consentimento.ts), gravada como prova
  consentimentoVersao: string;
  // Respostas do formulário configurável ({ campoId: valor }); a API valida e grava a ficha
  respostas?: Record<string, ValorResposta>;
  // Identificação rápida com cadastro encontrado: só o CPF/telefone digitado (nome, telefone e cpf vão vazios)
  documento?: string;
  // Quem vem junto (serviço de casal/grupo que pede): nome e CPF de cada um
  acompanhantes?: Array<{ nome: string; cpf: string }>;
};

export async function confirmarPagamentoAutoatendimento(params: {
  sessionToken: string;
  cliente: DadosClienteTotem;
  metodoPagamento: 'pix' | 'cartao' | 'presencial_no_local';
  tipoPagamento: 'sinal' | 'integral' | 'local';
  turnstileToken?: string;
}): Promise<{ sucesso: boolean; agendamentoId: string; voucher: Voucher }> {
  const res = await fetchTotem(`${getBaseUrl()}/confirmar-pagamento`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  }, 'A conexão caiu antes da confirmação chegar. Toque em confirmar de novo: se a reserva já tiver sido registrada, o comprovante aparece sem cobrar duas vezes.');

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.erro || 'Erro ao processar agendamento.');
  }

  return data;
}

export async function cancelarReservaAutoatendimento(sessionToken: string): Promise<void> {
  // keepalive: a requisição continua mesmo se a página estiver sendo fechada/recarregada
  await fetchTotem(`${getBaseUrl()}/cancelar-reserva`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionToken }),
    keepalive: true,
  }).catch(() => {});
}

