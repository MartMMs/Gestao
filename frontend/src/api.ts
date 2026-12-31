import type { CampoFormulario, CampoPublico, SnapshotFicha, ValorResposta } from '@shared/formularioAnamnese';
import { CODIGO_VERSAO_DESATUALIZADA } from '@shared/statusAgendamento';
import { keepPreviousData, useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Appointment, Bloqueio, Client, Employee, EmployeeUpdate, Service, ServiceEligibilityMode, TurnoSwapRequest, TurnoSwapStatus, ConfiguracaoEmpresa, Habilidade } from './types';
import { getApiUrl } from './config/api';
import { redactSensitiveData } from '@shared/redact';
import { CODIGO_CSRF, CODIGO_TROCAR_SENHA } from '@shared/codigosErro';
import { diaISODe, horaDe } from '@shared/datasBR';

// Disparado quando a API recusa o token (sessão expirada); o AuthContext faz logout
export const SESSAO_EXPIRADA_EVENT = 'auth:sessao-expirada';

export class ApiError extends Error {
  status: number;
  requestId?: string | null;
  code?: string;
  // Corpo da resposta de erro (ex.: lista de agendamentos impactados num 409)
  dados?: Record<string, unknown> | null;

  constructor(message: string, status: number, requestId?: string | null, code?: string, dados?: Record<string, unknown> | null) {
    super(message);
    this.dados = dados;
    this.name = 'ApiError';
    this.status = status;
    this.requestId = requestId;
    this.code = code;
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError;
// Outra pessoa (ou outra aba) salvou o atendimento antes: a tela recarrega e pede para conferir
export const ehVersaoDesatualizada = (error: unknown) => isApiError(error) && error.code === CODIGO_VERSAO_DESATUALIZADA;

const logFrontendApiError = (context: {
  endpoint: string;
  method: string;
  status?: number;
  requestId?: string | null;
  responseBody?: unknown;
  error?: unknown;
}) => {
  console.error('[FRONTEND][API_ERROR]', redactSensitiveData(context));
};

// Sessão do navegador: o token fica num cookie HttpOnly e o app só guarda este marcador de "logado"
export const SESSAO_COOKIE = 'cookie';
// Token anti-CSRF da sessão (vem no login ou em GET /csrf): o servidor exige em escritas autenticadas por cookie.
// Fica só na memória da página; recarregou, busca de novo.
let tokenCsrf: string | null = null;
export const definirTokenCsrf = (valor: unknown) => { tokenCsrf = typeof valor === 'string' && valor ? valor : null; };
export const cabecalhoCsrf = (): Record<string, string> => (tokenCsrf ? { 'X-CSRF-Token': tokenCsrf } : {});
// Quem esta aba mostra como logado: o cookie é do navegador inteiro, e outra conta pode entrar em outra aba
let usuarioDaSessao: string | null = null;
export const definirUsuarioDaSessao = (id: string | null) => { usuarioDaSessao = id; };
export const SESSAO_TROCADA_EVENT = 'auth:sessao-trocada';
// A API recusou porque a senha ainda é a provisória: o AuthContext mostra a tela de troca de senha
export const TROCAR_SENHA_EVENT = 'auth:trocar-senha';

let buscandoCsrf: Promise<string | null> | null = null;
// Busca o token anti-CSRF da sessão do cookie e devolve de quem é essa sessão
export const carregarTokenCsrf = () => {
  buscandoCsrf ??= fetch(`${getApiUrl()}/csrf`, { credentials: 'include' })
    .then(async (res) => {
      if (!res.ok) return null;
      const corpo = await res.json();
      const dono = typeof corpo.usuarioId === 'string' ? corpo.usuarioId : null;
      // Só guarda o token se a sessão for de quem esta aba mostra (senão gravaria em nome de outra pessoa)
      if (!usuarioDaSessao || dono === usuarioDaSessao) definirTokenCsrf(corpo.csrf);
      return dono;
    })
    .catch(() => null)
    .finally(() => { buscandoCsrf = null; });
  return buscandoCsrf;
};
const sessaoDeOutraConta = (dono: string | null) => Boolean(usuarioDaSessao && dono && dono !== usuarioDaSessao);
const MENSAGEM_SESSAO_TROCADA = 'Outra conta entrou neste navegador. Esta tela foi fechada sem gravar nada: entre de novo para continuar.';
const METODOS_ESCRITA = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const cabecalhosDeAutenticacao = (token: string | null): Record<string, string> => (
  token && token !== SESSAO_COOKIE ? { Authorization: `Bearer ${token}` } : {}
);

// Cada login abre uma nova "geração" de sessão. Um 401 de um pedido feito na sessão anterior (resposta atrasada,
// nova tentativa do React Query) não pode derrubar a sessão que acabou de começar.
let geracaoSessao = 0;
export const iniciarNovaSessao = () => { geracaoSessao += 1; };
export const ehDaSessaoAtual = (geracao: unknown) => geracao === geracaoSessao;
// Troca da própria credencial: o servidor derruba as sessões antes de a resposta trazer o cookie novo, então um
// pedido paralelo pode levar 401 com o cookie antigo. Durante a troca esse 401 não encerra a sessão
let trocasDeCredencial = 0;
export const duranteTrocaDeCredencial = async <T>(fn: () => Promise<T>): Promise<T> => {
  trocasDeCredencial += 1;
  try { return await fn(); } finally { trocasDeCredencial -= 1; }
};

// O cookie agora é de outra conta (login em outra aba): fecha esta tela e não grava nada
const recusarSessaoTrocada = (): never => {
  window.dispatchEvent(new CustomEvent(SESSAO_TROCADA_EVENT));
  throw new ApiError(MENSAGEM_SESSAO_TROCADA, 403, null, 'SESSAO_TROCADA');
};

export const fetchApi = async (url: string, token: string | null, options: RequestInit = {}) => {
  const method = options.method || 'GET';
  const geracao = geracaoSessao;
  const escritaPorCookie = token === SESSAO_COOKIE && METODOS_ESCRITA.has(method);
  // Página recarregada: o token anti-CSRF ainda não foi buscado
  if (escritaPorCookie && !tokenCsrf && sessaoDeOutraConta(await carregarTokenCsrf())) {
    recusarSessaoTrocada();
  }
  const enviar = () => fetch(`${getApiUrl()}${url}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...cabecalhoCsrf(), ...cabecalhosDeAutenticacao(token), ...options.headers },
    credentials: 'include',
  });

  let response: Response;
  try {
    response = await enviar();
    // Token anti-CSRF velho: só tenta de novo se o cookie ainda for da mesma pessoa. Se outra conta entrou em
    // outra aba, nada é gravado e a tela é fechada (gravar seria agir em nome da outra pessoa).
    if (escritaPorCookie && response.status === 403 && (await response.clone().json().catch(() => null))?.code === CODIGO_CSRF) {
      if (sessaoDeOutraConta(await carregarTokenCsrf())) {
        recusarSessaoTrocada();
      }
      response = await enviar();
    }
  } catch (error) {
    if (isApiError(error)) throw error; // recusa deliberada (sessão de outra conta), não falha de rede
    logFrontendApiError({
      endpoint: url,
      method,
      error,
    });

    const fallbackMessage = error instanceof Error && error.message
      ? error.message
      : 'Falha de rede ao acessar o servidor';

    const networkMessage = /Failed to fetch|NetworkError|fetch/i.test(fallbackMessage)
    ? 'Servidor indisponível no momento. Verifique a API e tente novamente.'
      : fallbackMessage;

    throw new ApiError(networkMessage, 503, null, 'NETWORK_ERROR');
  }

  if (!response.ok) {
    const requestId = response.headers.get('x-request-id');
    const errorData = await response.json().catch(() => null);
    const message = errorData?.message || errorData?.erro || 'Erro na requisição com o servidor';
    const code = errorData?.code;

    logFrontendApiError({
      endpoint: url,
      method,
      status: response.status,
      requestId,
      responseBody: errorData,
    });

    if (response.status === 403 && code === CODIGO_TROCAR_SENHA) window.dispatchEvent(new CustomEvent(TROCAR_SENHA_EVENT));
    if (response.status === 401 && token && trocasDeCredencial === 0) {
      window.dispatchEvent(new CustomEvent(SESSAO_EXPIRADA_EVENT, { detail: { geracao } }));
    }

    throw new ApiError(message, response.status, requestId, code, errorData);
  }

  return response.json();
};

interface BackendAppointment {
  clienteAvisouAusenciaEm?: string | null;
  id: string | number;
  data?: string;
  date?: string;
  time?: string;
  services?: string[];
  servicos?: Array<string | { nome?: string }>;
  cliente?: { id?: string | number; codigo?: number; nome?: string; telefone?: string; cpf?: string };
  reservaOrigem?: string | null;
  valorTotal?: number | null;
  clientName?: string;
  contact?: string;
  cpf?: string;
  atualizadoEm?: string;
  guests?: number;
  specialNeeds?: string[];
  observation?: string;
  observacoesSaude?: string | null;
  observacoesSaudeOculta?: boolean;
  assignedEmployeeId?: string;
  colaboradorId?: string;
  status?: 'scheduled' | 'completed' | 'no_show' | 'cancelled';
}

interface BackendEmployee {
  id: string | number;
  name?: string;
  nome?: string;
  email?: string;
  usuario?: string | null;
  role?: string;
  papel?: string;
  specialty?: string;
  especialidade?: string;
  avatar?: string;
  diasTrabalho?: string;
  cargo?: string;
  tipoEscala?: string;
  turnoPadrao?: string | null;
  cargaHorariaSemanal?: number;
  folgasDomingoNoMes?: number;
  habilidades?: string[];
  habilidadeIds?: string[];
  bloqueios?: Employee['bloqueios'];
}

interface BackendService {
  id: string | number;
  ativo?: boolean;
  ordem?: number;
  nome?: string;
  preco?: number | string;
  duracao?: number | string | null;
  icone?: string | null;
  descricao?: string | null;
  modoElegibilidade?: string | null;
  cargosPermitidos?: string[] | null;
  habilidadesPermitidas?: string[] | null;
  habilidadeIds?: string[] | null;
  profissionaisPermitidos?: string[] | null;
  categoria?: string | null;
  tempoHigienizacaoMin?: number | string | null;
  comissaoPercentual?: number | string | null;
  visivelNoTotem?: boolean;
  usaSala?: boolean;
  minPessoas?: number;
  maxPessoas?: number;
  profissionalPorPessoa?: boolean;
  precoPorPessoa?: boolean;
  pedirDadosAcompanhantes?: boolean;
}

interface BackendTurnoSwapRequest {
  id: string | number;
  colaboradorId: string;
  dataOriginal: string;
  dataSolicitada: string;
  motivo: string;
  status: TurnoSwapStatus;
  respostaObservacao?: string | null;
  respondidoPorId?: string | null;
  criadoEm: string | Date;
  atualizadoEm: string | Date;
  colaborador?: { nome?: string };
  colaboradorNome?: string;
}

const normalizeAppointment = (appointment: BackendAppointment): Appointment => {
  const dateFromBackend = appointment.data ? new Date(appointment.data) : null;
  const brazilDate = dateFromBackend ? diaISODe(dateFromBackend) : '';
  const brazilTime = dateFromBackend ? horaDe(dateFromBackend) : '';

  const services = Array.isArray(appointment.services)
    ? appointment.services
    : Array.isArray(appointment.servicos)
      ? appointment.servicos.map((service) => typeof service === 'string' ? service : service.nome || '').filter(Boolean)
      : [];

  return {
    id: String(appointment.id),
    clientId: appointment.cliente?.id ? String(appointment.cliente.id) : undefined,
    clientName: appointment.clientName || appointment.cliente?.nome || '',
    contact: appointment.contact || appointment.cliente?.telefone || 'Não informado',
    cpf: appointment.cpf || appointment.cliente?.cpf || undefined,
    services,
    date: typeof appointment.date === 'string'
      ? appointment.date
      : brazilDate,
    time: appointment.time || brazilTime,
    guests: appointment.guests ?? 1,
    specialNeeds: appointment.specialNeeds ?? [],
    // O backend guarda as observações em observacoesSaude (protegidas pela regra da ficha de saúde)
    observation: appointment.observation ?? appointment.observacoesSaude ?? '',
    observacaoOculta: appointment.observacoesSaudeOculta === true,
    assignedEmployeeId: appointment.assignedEmployeeId || appointment.colaboradorId || '',
    status: appointment.status || 'scheduled',
    aguardandoCheckin: appointment.reservaOrigem === 'autoatendimento',
    valorTotal: typeof appointment.valorTotal === 'number' ? appointment.valorTotal : undefined,
    clientCode: typeof appointment.cliente?.codigo === 'number' ? appointment.cliente.codigo : undefined,
    version: appointment.atualizadoEm,
    clienteAvisouAusencia: Boolean(appointment.clienteAvisouAusenciaEm),
  };
};

const normalizeEmployee = (employee: BackendEmployee): Employee => {
  const name = employee.name || employee.nome || 'Usuário';
  const specialty = employee.specialty || employee.especialidade || '';
  const role = employee.role || employee.papel || 'collaborator';

  return {
    id: String(employee.id),
    name,
    email: employee.email || '',
    usuario: employee.usuario || undefined,
    role: role === 'admin' || role === 'supervisor' || role === 'receptionist' ? role : 'collaborator',
    specialty,
    avatar: employee.avatar || `https://api.dicebear.com/7.x/notionists/svg?seed=${encodeURIComponent(name)}`,
    diasTrabalho: employee.diasTrabalho || '1,2,3,4,5,6',
    cargo: employee.cargo || undefined,
    tipoEscala: (employee.tipoEscala as Employee['tipoEscala']) || undefined,
    folgasDomingoNoMes: typeof employee.folgasDomingoNoMes === 'number' ? employee.folgasDomingoNoMes : undefined,
    turnoPadrao: employee.turnoPadrao || null,
    cargaHorariaSemanal: typeof employee.cargaHorariaSemanal === 'number' ? employee.cargaHorariaSemanal : undefined,
    habilidades: Array.isArray(employee.habilidades) ? employee.habilidades : [],
    habilidadeIds: Array.isArray(employee.habilidadeIds) ? employee.habilidadeIds : [],
    bloqueios: Array.isArray(employee.bloqueios) ? employee.bloqueios : [],
  };
};

const normalizeServiceEligibilityMode = (value: unknown): ServiceEligibilityMode => {
  if (value === 'cargo' || value === 'habilidade' || value === 'profissional' || value === 'livre') return value;
  return 'livre';
};

const normalizeService = (service: BackendService): Service => {
  const parsedPrice = Number(service.preco);
  const parsedDuration = Number(service.duracao);
  const parsedHigiene = Number(service.tempoHigienizacaoMin);
  const parsedComissao = service.comissaoPercentual === null || service.comissaoPercentual === undefined || service.comissaoPercentual === ''
    ? undefined
    : Number(service.comissaoPercentual);

  return {
    id: String(service.id),
    ativo: service.ativo !== false,
    ordem: Number.isInteger(service.ordem) ? Number(service.ordem) : 0,
    nome: typeof service.nome === 'string' ? service.nome : 'Serviço',
    preco: Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0,
    duracao: Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : 60,
    icone: typeof service.icone === 'string' && service.icone.trim() ? service.icone : 'design_services',
    descricao: typeof service.descricao === 'string' ? service.descricao : '',
    modoElegibilidade: normalizeServiceEligibilityMode(service.modoElegibilidade),
    cargosPermitidos: Array.isArray(service.cargosPermitidos) ? service.cargosPermitidos.filter((value): value is string => typeof value === 'string') : [],
    habilidadesPermitidas: Array.isArray(service.habilidadesPermitidas) ? service.habilidadesPermitidas.filter((value): value is string => typeof value === 'string') : [],
    habilidadeIds: Array.isArray(service.habilidadeIds) ? service.habilidadeIds.filter((value): value is string => typeof value === 'string') : [],
    profissionaisPermitidos: Array.isArray(service.profissionaisPermitidos) ? service.profissionaisPermitidos.filter((value): value is string => typeof value === 'string') : [],
    categoria: typeof service.categoria === 'string' ? service.categoria : '',
    tempoHigienizacaoMin: Number.isFinite(parsedHigiene) && parsedHigiene >= 0 ? parsedHigiene : 0,
    comissaoPercentual: Number.isFinite(parsedComissao) ? parsedComissao : undefined,
    // Resposta antiga (sem os campos) vale como serviço individual
    visivelNoTotem: service.visivelNoTotem !== false,
    usaSala: service.usaSala === true,
    minPessoas: Number.isInteger(service.minPessoas) ? Number(service.minPessoas) : 1,
    maxPessoas: Number.isInteger(service.maxPessoas) ? Number(service.maxPessoas) : 1,
    profissionalPorPessoa: service.profissionalPorPessoa === true,
    precoPorPessoa: service.precoPorPessoa === true,
    pedirDadosAcompanhantes: service.pedirDadosAcompanhantes !== false,
  };
};

const normalizeTurnoSwapRequest = (request: BackendTurnoSwapRequest): TurnoSwapRequest => ({
  id: String(request.id),
  colaboradorId: request.colaboradorId,
  colaboradorNome: request.colaboradorNome ?? request.colaborador?.nome,
  dataOriginal: request.dataOriginal,
  dataSolicitada: request.dataSolicitada,
  motivo: request.motivo,
  status: request.status,
  respostaObservacao: request.respostaObservacao || undefined,
  respondidoPorId: request.respondidoPorId || undefined,
  criadoEm: typeof request.criadoEm === 'string' ? request.criadoEm : request.criadoEm.toISOString(),
  atualizadoEm: typeof request.atualizadoEm === 'string' ? request.atualizadoEm : request.atualizadoEm.toISOString(),
});

// Tipos para os dados de mutação
type NewAppointmentPayload = Omit<Appointment, 'id' | 'status'>;
type EditAppointmentPayload = Partial<Appointment> & { id: string };
type NewEmployeePayload = Omit<Employee, 'id' | 'bloqueios' | 'avatar'> & { avatar?: string; password: string };
type EditEmployeePayload = EmployeeUpdate & { id: string };
type NewServicePayload = Omit<Service, 'id'>;
type NewBloqueioPayload = Omit<Bloqueio, 'id'> & { datas?: string[] };
type NewTurnoSwapPayload = Omit<TurnoSwapRequest, 'id' | 'criadoEm' | 'atualizadoEm' | 'colaboradorNome'>;
type QueryHookOptions = { enabled?: boolean };

export type ScaleDayType = 'trabalho' | 'folga' | 'fds';

export interface ScaleDaySnapshot {
  tipo: ScaleDayType;
  turno?: string;
  descricao?: string;
}

export interface ScaleOverridePayload {
  colaboradorId: string;
  data: string;
  tipo: ScaleDayType;
  turno?: string;
  descricao?: string;
}

export interface ScaleSwapPayload {
  from: { colaboradorId: string; data: string; snapshot?: ScaleDaySnapshot };
  to: { colaboradorId: string; data: string; snapshot?: ScaleDaySnapshot };
}

export interface ScaleReplicatePayload {
  colaboradorId: string;
  data: string;
  targetDates: string[];
  source?: ScaleDaySnapshot;
}

const normalizeScaleDayType = (value: unknown): ScaleDayType | null => {
  if (value === 'trabalho' || value === 'folga' || value === 'fds') return value;
  return null;
};

const normalizeScaleOverridePayload = (value: unknown): ScaleOverridePayload | null => {
  if (!value || typeof value !== 'object') return null;

  const row = value as Record<string, unknown>;
  const colaboradorId = typeof row.colaboradorId === 'string' ? row.colaboradorId : '';
  const data = typeof row.data === 'string' ? row.data : '';
  const tipo = normalizeScaleDayType(row.tipo);

  if (!colaboradorId || !data || !tipo) return null;

  const turno = tipo === 'trabalho' && typeof row.turno === 'string' ? row.turno : undefined;
  const descricao = typeof row.descricao === 'string' ? row.descricao : undefined;

  return {
    colaboradorId,
    data,
    tipo,
    turno,
    descricao,
  };
};

export const useToggleServiceActive = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ativo }: { id: string; ativo: boolean }) =>
      fetchApi(`/servicos/${id}/ativo`, token, { method: 'PATCH', body: JSON.stringify({ ativo }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['services'] })
  });
};

// =======================
// AGENDAMENTOS
// =======================
export const useAppointments = (token: string | null) => useQuery({
  queryKey: ['appointments'],
  queryFn: async () => {
    // O servidor devolve só o último ano: agendas não precisam do arquivo inteiro
    // (histórico de cliente usa useClientAppointments; relatórios, /relatorios/financeiro)
    const appointments = await fetchApi('/agendamentos', token);
    // O servidor já descarta os cancelados (faltas ficam visíveis para poderem ser reabertas); o filtro é só defesa
    return Array.isArray(appointments)
      ? appointments.map(normalizeAppointment).filter((a) => a.status !== 'cancelled')
      : [];
  },
  enabled: !!token,
});

export const useAddAppointment = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: NewAppointmentPayload) => fetchApi('/agendamentos', token, { method: 'POST', body: JSON.stringify(data) }),
    // Agendar pode criar o cliente ou gravar a ficha: a lista de clientes não depende só do aviso em tempo real
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ['appointments'] }),
      queryClient.invalidateQueries({ queryKey: ['clients'] }),
    ])
  });
};

export const useCompleteAppointment = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    // Com a versão lida pela tela: se outra pessoa mudou o atendimento antes, o servidor recusa (409)
    mutationFn: ({ id, version }: { id: string; version?: string }) =>
      fetchApi(`/agendamentos/${id}/concluir`, token, { method: 'PATCH', body: JSON.stringify({ version }) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['appointments'] })
  });
};

// Desmarca o atendimento mantendo o histórico (colaboradores não podem excluir)
export const useCancelAppointment = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version?: string }) =>
      fetchApi(`/agendamentos/${id}/status`, token, { method: 'PATCH', body: JSON.stringify({ status: 'cancelled', version }) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['appointments'] })
  });
};

// Concluir, marcar falta ou reabrir (status 'scheduled'), sempre com a versão que a tela leu
export const useChangeAppointmentStatus = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, version }: { id: string; status: 'completed' | 'no_show' | 'scheduled'; version?: string }) =>
      fetchApi(`/agendamentos/${id}/status`, token, { method: 'PATCH', body: JSON.stringify({ status, version }) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['appointments'] }),
  });
};

export const useReassignAppointment = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, newEmployeeId, version }: { id: string, newEmployeeId: string, version?: string }) =>
      fetchApi(`/agendamentos/${id}/reassign`, token, { method: 'PATCH', body: JSON.stringify({ newEmployeeId, version }) }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['appointments'] })
  });
};

export interface RelatorioFinanceiro {
  periodo: { de: string; ate: string };
  usarComissao: boolean;
  totais: { concluidos: number; faturamento: number; comissao: number; liquido: number; faltas: number; semBaixa: number; cancelados: number };
  profissionais: Array<{
    colaboradorId: string; nome: string; ativo: boolean; concluidos: number; faturamento: number;
    comissao: number; ticketMedio: number; faltas: number; semBaixa: number; cancelados: number;
  }>;
  servicos: Array<{ nome: string; quantidade: number; faturamento: number }>;
}

export const useRelatorioFinanceiro = (token: string | null, de: string, ate: string) => useQuery<RelatorioFinanceiro>({
  // Sob o prefixo 'appointments': toda mudança de agenda (mutação ou aviso do socket) recarrega o relatório, para o
  // dashboard e o relatório nunca mostrarem números de momentos diferentes (ex.: 12 meses menor que o mês)
  queryKey: ['appointments', 'relatorio-financeiro', de, ate],
  queryFn: () => fetchApi(`/relatorios/financeiro?de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}`, token),
  enabled: Boolean(token && de && ate),
});

export interface AtendimentoDoRelatorio {
  id: string; data: string; horario: string; status: string; cliente: string; clienteCodigo: number;
  servicos: string[]; valor: number; comissao: number;
}

export interface DetalheDoRelatorio { atendimentos: AtendimentoDoRelatorio[]; truncado: boolean; limite: number }

export const useAtendimentosDoRelatorio = (token: string | null, colaboradorId: string | null, de: string, ate: string) =>
  useQuery<DetalheDoRelatorio>({
    queryKey: ['appointments', 'relatorio-atendimentos', colaboradorId, de, ate],
    queryFn: () => fetchApi(`/relatorios/financeiro/atendimentos?colaboradorId=${encodeURIComponent(colaboradorId ?? '')}&de=${de}&ate=${ate}`, token),
    enabled: Boolean(token && colaboradorId),
  });

export interface RegistroAuditoria {
  id: string; acao: string; alvo: string; usuarioNome: string; criadoEm: string;
  antes: Record<string, unknown> | null; depois: Record<string, unknown> | null;
}

export interface AcessoHistorico {
  id: string; criadoEm: string; ip: string | null; registros: number; colaboradorNome: string; clienteNome: string;
}
export interface PaginaAcessosHistorico { total: number; pagina: number; porPagina: number; itens: AcessoHistorico[] }
export interface FiltroAcessosHistorico { de: string; ate: string; colaboradorId: string; cliente: string; pagina: number }

export const useAcessosHistorico = (token: string | null, filtro: FiltroAcessosHistorico) => useQuery<PaginaAcessosHistorico>({
  queryKey: ['auditoria', 'acessos-historico', filtro],
  queryFn: () => fetchApi(`/auditoria/acessos-historico?${new URLSearchParams({ ...filtro, pagina: String(filtro.pagina) })}`, token),
  enabled: Boolean(token),
  placeholderData: keepPreviousData,
});

export const useAuditoria = (token: string | null, habilitado: boolean) => useQuery<RegistroAuditoria[]>({
  queryKey: ['auditoria'],
  queryFn: () => fetchApi('/auditoria', token),
  enabled: Boolean(token && habilitado),
});

// Recepção confirma a chegada de quem reservou pelo totem
export const useCheckinAppointment = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchApi(`/agendamentos/${id}/checkin`, token, { method: 'PATCH' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['appointments'] })
  });
};

export const useEditAppointment = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: EditAppointmentPayload) => fetchApi(`/agendamentos/${data.id}`, token, { method: 'PUT', body: JSON.stringify(data) }),
    // Também no erro: num conflito (409) a agenda passa a mostrar a versão atual, e a próxima tentativa já parte dela
    onSettled: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ['appointments'] }),
      queryClient.invalidateQueries({ queryKey: ['clients'] }),
    ])
  });
};

export const useDeleteAppointment = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    // Com a versão: não apaga um atendimento que alguém acabou de alterar
    mutationFn: ({ id, version }: { id: string; version?: string }) => fetchApi(`/agendamentos/${id}`, token, { method: 'DELETE', body: JSON.stringify({ version }) }),
    // Também no erro: num conflito (409) a agenda recarrega e a próxima tentativa já leva a versão nova
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['appointments'] })
  });
};

// =======================
// COLABORADORES
// =======================
// Histórico completo de um cliente, buscado só quando o histórico é aberto.
// Como a ficha (useFichasCliente): cada busca fica registrada na trilha, então a chave não segue o tempo real da agenda.
export const useClientAppointments = (token: string | null, clientId: string | null) => useQuery({
  queryKey: ['historico-cliente', clientId],
  queryFn: async () => {
    const appointments = await fetchApi(`/agendamentos?clienteId=${encodeURIComponent(clientId || '')}`, token);
    return Array.isArray(appointments) ? appointments.map(normalizeAppointment) : [];
  },
  enabled: !!token && !!clientId,
  staleTime: Infinity,
  gcTime: 0,
});

export const useEmployees = (token: string | null) => useQuery({
  queryKey: ['employees'],
  queryFn: async () => {
    const employees = await fetchApi('/colaboradores', token);
    return Array.isArray(employees) ? employees.map(normalizeEmployee) : [];
  },
  enabled: !!token,
});

export const useAddEmployee = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: NewEmployeePayload) =>
      fetchApi('/colaboradores', token, {
        method: 'POST',
        body: JSON.stringify({
          nome: data.name,
          email: data.email,
          usuario: data.usuario,
          // Vazia não vai: sem ela, o backend usa o cargo
          especialidade: data.specialty || undefined,
          cargo: data.cargo,
          tipoEscala: data.tipoEscala,
          turnoPadrao: data.turnoPadrao,
          folgasDomingoNoMes: data.folgasDomingoNoMes,
          cargaHorariaSemanal: data.cargaHorariaSemanal,
          habilidadeIds: data.habilidadeIds,
          papel: data.role,
          diasTrabalho: data.diasTrabalho,
          senha: data.password,
        }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['employees'] })
  });
};

export const useDeleteEmployee = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reallocateToId }: { id: string, reallocateToId?: string }) => 
      fetchApi(`/colaboradores/${id}`, token, { method: 'DELETE', body: JSON.stringify({ reallocateToId }) }),
    // Remover alguém pode transferir ou cancelar atendimentos futuros
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['appointments'] });
    }
  });
};

export const useEditEmployee = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: EditEmployeePayload) =>
      fetchApi(`/colaboradores/${data.id}`, token, {
        method: 'PUT',
        body: JSON.stringify({
          nome: data.name,
          email: data.email,
          usuario: data.usuario,
          especialidade: data.specialty,
          cargo: data.cargo,
          tipoEscala: data.tipoEscala,
          turnoPadrao: data.turnoPadrao,
          folgasDomingoNoMes: data.folgasDomingoNoMes,
          cargaHorariaSemanal: data.cargaHorariaSemanal,
          habilidadeIds: data.habilidadeIds,
          papel: data.role,
          diasTrabalho: data.diasTrabalho,
          senha: data.password,
          senhaAtual: data.senhaAtual,
        }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['employees'] })
  });
};

// =======================
// TROCAS DE TURNO
// =======================
export const useTurnoSwapRequests = (token: string | null, options?: QueryHookOptions) => useQuery({
  queryKey: ['turno-swaps'],
  queryFn: async () => {
    try {
      const requests = await fetchApi('/trocas-turno', token);
      return Array.isArray(requests) ? requests.map(normalizeTurnoSwapRequest) : [];
    } catch (error) {
      // The swap module is optional in some deployments; 404 should not block app boot.
      if (isApiError(error) && error.status === 404) {
        return [];
      }
      throw error;
    }
  },
  enabled: !!token && (options?.enabled ?? true),
});

export const useAddTurnoSwapRequest = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: NewTurnoSwapPayload) =>
      fetchApi('/trocas-turno', token, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['turno-swaps'] }),
  });
};

export const useUpdateTurnoSwapRequestStatus = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, respostaObservacao }: { id: string; status: Exclude<TurnoSwapStatus, 'pendente'>; respostaObservacao?: string }) =>
      fetchApi(`/trocas-turno/${id}/status`, token, {
        method: 'PATCH',
        body: JSON.stringify({ status, respostaObservacao }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['turno-swaps'] }),
  });
};

// =======================
// PLANEJAMENTO DE ESCALA
// =======================
export const useScaleOverrides = (
  token: string | null,
  params?: { month?: string; colaboradorId?: string },
  options?: QueryHookOptions,
) => useQuery({
  queryKey: ['scale-overrides', params?.month || 'all', params?.colaboradorId || 'all'],
  queryFn: async () => {
    const search = new URLSearchParams();
    if (params?.month) search.set('month', params.month);
    if (params?.colaboradorId) search.set('colaboradorId', params.colaboradorId);
    const suffix = search.toString() ? `?${search.toString()}` : '';
    const result = await fetchApi(`/escala/overrides${suffix}`, token);
    if (!Array.isArray(result)) return [];

    return result
      .map((item) => normalizeScaleOverridePayload(item))
      .filter((item): item is ScaleOverridePayload => Boolean(item));
  },
  enabled: !!token && (options?.enabled ?? true),
});

// Visão operacional somente leitura da escala (Recepção, Supervisão, Admin): apenas trabalho/folga e turno do mês
export const useEscalaOperacional = (
  token: string | null,
  month?: string,
  options?: QueryHookOptions,
) => useQuery({
  queryKey: ['scale-overrides', 'operacional', month || 'current'],
  queryFn: async () => {
    const suffix = month ? `?month=${encodeURIComponent(month)}` : '';
    const result = await fetchApi(`/escala/operacional${suffix}`, token);
    if (!Array.isArray(result)) return [];
    return result
      .map((item) => normalizeScaleOverridePayload(item))
      .filter((item): item is ScaleOverridePayload => Boolean(item));
  },
  enabled: !!token && (options?.enabled ?? true),
});

// Desfaz férias/atestado/afastamento do RH: os dias voltam ao rodízio da escala
export const useRemoverAusencia = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { colaboradorId: string; inicio: string; fim: string; motivo: string }) =>
      fetchApi('/escala/ausencia/remover', token, { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['scale-overrides'] });
    },
  });
};

export const useSaveScaleOverride = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: ScaleOverridePayload) =>
      fetchApi('/escala/override', token, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['scale-overrides'] });
    },
  });
};

// Gera a escala de um mês gravando o turno escolhido em cada dia (não muda outros meses)
export const useGerarEscalaMes = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { colaboradorId: string; mes: string; turno: string; tipoEscala: string; folgasDomingoNoMes: number }) =>
      fetchApi('/escala/gerar-mes', token, { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['scale-overrides'] });
    },
  });
};

export const useSwapScaleDays = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: ScaleSwapPayload) =>
      fetchApi('/escala/swap', token, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['scale-overrides'] });
    },
  });
};

export const useReplicateScaleDays = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: ScaleReplicatePayload) =>
      fetchApi('/escala/replicate', token, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      queryClient.invalidateQueries({ queryKey: ['scale-overrides'] });
    },
  });
};

// =======================
// SERVIÇOS
// =======================
// =======================
// TURNOS PADRÃO DA ESCALA
// =======================
export interface Turno { id: string; nome: string; inicio: string; fim: string }

export const useTurnos = (token: string | null) => useQuery({
  queryKey: ['turnos'],
  queryFn: async () => {
    const turnos = await fetchApi('/turnos', token);
    return Array.isArray(turnos) ? (turnos as Turno[]) : [];
  },
  enabled: !!token,
});

export const useAddTurno = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Omit<Turno, 'id'>) => fetchApi('/turnos', token, { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['turnos'] }),
  });
};

export const useDeleteTurno = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchApi(`/turnos/${id}`, token, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['turnos'] }),
  });
};

// =======================
// HABILIDADES (só supervisão e admin)
// =======================
export const useHabilidades = (token: string | null, incluirArquivadas = false) => useQuery({
  queryKey: ['habilidades', incluirArquivadas],
  queryFn: async () => {
    const lista = await fetchApi(`/habilidades${incluirArquivadas ? '?incluirArquivadas=true' : ''}`, token);
    return Array.isArray(lista) ? (lista as Habilidade[]) : [];
  },
  enabled: !!token,
});

// Habilidade muda quem pode atender: serviços e equipe trazem os nomes delas
const invalidarHabilidades = (queryClient: ReturnType<typeof useQueryClient>) => {
  for (const queryKey of [['habilidades'], ['services'], ['employees']]) queryClient.invalidateQueries({ queryKey });
};

export const useSalvarHabilidade = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, nome, ativa }: { id?: string; nome?: string; ativa?: true }) => fetchApi(id ? `/habilidades/${id}` : '/habilidades', token, {
      method: id ? 'PUT' : 'POST', body: JSON.stringify({ nome, ativa }),
    }) as Promise<Habilidade>,
    onSuccess: () => invalidarHabilidades(queryClient),
  });
};

export const useArquivarHabilidade = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchApi(`/habilidades/${id}/arquivar`, token, { method: 'PATCH' }) as Promise<{ totalServicosAfetados: number }>,
    onSuccess: () => invalidarHabilidades(queryClient),
  });
};

export const useServices = (token: string | null) => useQuery({
  queryKey: ['services'],
  queryFn: async () => {
    const services = await fetchApi('/servicos', token);
    return Array.isArray(services) ? services.map(normalizeService) : [];
  },
  enabled: !!token,
});

export const useAddService = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: NewServicePayload) => fetchApi('/servicos', token, { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['services'] })
  });
};

export const useEditService = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Service) => fetchApi(`/servicos/${data.id}`, token, { method: 'PUT', body: JSON.stringify(data) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['services'] })
  });
};

export const useDeleteService = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchApi(`/servicos/${id}`, token, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['services'] })
  });
};

// =======================
// CLIENTES E BLOQUEIOS
// =======================
export const useClients = (token: string | null) => useQuery<Client[]>({
  queryKey: ['clients'],
  queryFn: () => fetchApi('/clientes', token),
  enabled: !!token,
});

export type NovoCliente = { nome: string; telefone?: string; cpf?: string; email?: string; observacao?: string; naoReceberWhatsapp?: boolean; dataNascimento?: string; respostasFicha?: Record<string, ValorResposta> };
export type PreviaImportacao = { total: number; validos: number; erros: { linha: number; mensagem: string }[]; ignoradas?: number; importados?: number };

export const useCreateClient = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: NovoCliente) => fetchApi('/clientes', token, { method: 'POST', body: JSON.stringify(data) }) as Promise<Client>,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['clients'] }),
  });
};

// confirmar=false só valida (prévia); confirmar=true grava tudo ou nada
export const useImportClients = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ linhas, confirmar }: { linhas: NovoCliente[] | Record<string, string>[]; confirmar: boolean }) =>
      fetchApi('/clientes/importar', token, { method: 'POST', body: JSON.stringify({ linhas, confirmar }) }) as Promise<PreviaImportacao>,
    onSuccess: (_resultado, { confirmar }) => { if (confirmar) queryClient.invalidateQueries({ queryKey: ['clients'] }); },
  });
};

export const useEditClient = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<Client> & { id: string }) => fetchApi(`/clientes/${data.id}`, token, { method: 'PUT', body: JSON.stringify(data) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['clients'] })
  });
};

// Bloqueio silencioso do agendamento online (admin e supervisão)
export const useBloqueioAutoatendimento = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, bloqueado }: { id: string; bloqueado: boolean }) =>
      fetchApi(`/clientes/${id}/bloqueio-autoatendimento`, token, { method: 'PATCH', body: JSON.stringify({ bloqueado }) }) as Promise<Client>,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['clients'] }),
  });
};

export const useDeleteClient = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchApi(`/clientes/${id}`, token, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['clients'] })
  });
};

// =======================
// FORMULÁRIO DE ANAMNESE (configurável) E FICHAS PREENCHIDAS
// =======================
export type FormularioAnamnese = { campos: CampoFormulario[]; versao: number; segmento?: string; formularioVazio?: boolean };
export type FichaDoCliente = { id: string; canal: 'totem' | 'profissional' | 'recepcao'; preenchidoEm: string; alertas: string[]; snapshot: SnapshotFicha | null };

// Gestão (admin e supervisão): ativos e arquivados
export const useFormularioAnamnese = (token: string | null, ativo = true) => useQuery<FormularioAnamnese>({
  queryKey: ['formulario-anamnese', 'gestao'],
  queryFn: () => fetchApi('/formulario-anamnese', token),
  enabled: !!token && ativo,
});

// Ficha da equipe: campos "ambos" e "apenas_profissional"
export const useFormularioEquipe = (token: string | null, ativo = true) => useQuery<FormularioAnamnese>({
  queryKey: ['formulario-anamnese', 'equipe'],
  queryFn: () => fetchApi('/formulario-anamnese/equipe', token),
  enabled: !!token && ativo,
});

export const useSalvarFormulario = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dados: { campos: Array<Omit<CampoFormulario, 'id' | 'versao'> & { id: string | null }>; versao: number }) =>
      fetchApi('/formulario-anamnese', token, { method: 'PUT', body: JSON.stringify(dados) }) as Promise<FormularioAnamnese>,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['formulario-anamnese'] }),
  });
};

export const useAplicarPreset = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (versao: number) => fetchApi('/formulario-anamnese/preset', token, { method: 'POST', body: JSON.stringify({ aplicar: true, versao }) }) as Promise<FormularioAnamnese>,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['formulario-anamnese'] }),
  });
};

// Debaixo de ['clients']: o aviso em tempo real de clientes também recarrega as fichas
// Recepção: perguntas do totem/ambos (sem regras de alerta) e gravação às cegas, sem ler a ficha de volta
export const useFormularioRecepcao = (token: string | null) => useQuery<{ campos: CampoPublico[]; formularioVazio?: boolean }>({
  queryKey: ['formulario-anamnese', 'recepcao'],
  queryFn: () => fetchApi('/formulario-anamnese/recepcao', token),
  enabled: !!token,
});

export const useSalvarFichaRecepcao = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clienteId, respostas }: { clienteId: string; respostas: Record<string, ValorResposta> }) =>
      fetchApi(`/clientes/${clienteId}/fichas/recepcao`, token, { method: 'POST', body: JSON.stringify({ respostas }) }) as Promise<{ id: string; preenchidoEm: string }>,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['clients'] }),
  });
};

// Cada busca fica registrada na trilha de acesso (dado de saúde): uma por abertura da ficha. Por isso a chave fica fora
// de 'clients' (o tempo real rebuscaria a cada mudança na agenda) e nada fica guardado depois de fechar
export const useFichasCliente = (token: string | null, clienteId: string | null) => useQuery<FichaDoCliente[]>({
  queryKey: ['fichas-cliente', clienteId],
  queryFn: () => fetchApi(`/clientes/${clienteId}/fichas`, token),
  enabled: !!token && !!clienteId,
  staleTime: Infinity,
  gcTime: 0,
});

export const useSalvarFichaCliente = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ clienteId, respostas }: { clienteId: string; respostas: Record<string, ValorResposta> }) =>
      fetchApi(`/clientes/${clienteId}/fichas`, token, { method: 'POST', body: JSON.stringify({ respostas }) }) as Promise<FichaDoCliente>,
    onSuccess: (nova, { clienteId }) => {
      queryClient.setQueryData<FichaDoCliente[]>(['fichas-cliente', clienteId], (atuais) => atuais && [nova, ...atuais]);
      return queryClient.invalidateQueries({ queryKey: ['clients'] });
    },
  });
};

export const useAddBloqueio = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: NewBloqueioPayload) => fetchApi('/bloqueios', token, { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['employees'] }) // O bloqueio afeta o usuário, então atualizamos employees
  });
};

export const useDeleteBloqueio = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchApi(`/bloqueios/${id}`, token, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['employees'] })
  });
};

export const useCompanyConfig = (token?: string | null) => useQuery<ConfiguracaoEmpresa>({
  // Por sessão: a config pública (empresa padrão, tela de login) não pode ser reaproveitada depois do login em outra empresa
  queryKey: ['company-config', usuarioDaSessao ?? 'publico'],
  queryFn: () => fetchApi('/empresa/config', token || null),
  staleTime: 1000 * 60 * 5,
});

// Meu Plano & Uso (supervisão/admin): plano, valor em centavos, profissionais e módulos. Só leitura
export type ResumoPlano = {
  plano: { codigo: string; nome: string };
  profissionais: { ativos: number; inclusos: number; limite: number | null };
  valorBaseCentavos: number; valorPorProfissionalExtraCentavos: number; descontoPercentual: number; valorCustom: boolean;
  extras: number; valorExtrasCentavos: number; modulos: { nome: string; ativo: boolean; valorCentavos: number }[];
  brutoCentavos: number; descontoCentavos: number; totalCentavos: number;
  simulacaoMaisUm: { permitido: boolean; totalCentavos: number; diferencaCentavos: number };
  modulosAtivos: { autoatendimento: boolean; whatsapp: boolean; anamnese: boolean; rh: boolean };
  status: string; trialAte: string | null; whatsappSuporte: string | null;
};
export const usePlano = (ativo = true) => useQuery<ResumoPlano>({
  queryKey: ['plano'],
  queryFn: () => fetchApi('/plano', null),
  staleTime: 1000 * 60,
  enabled: ativo,
});
/** Módulos do plano (vêm com a config da empresa da sessão). Enquanto carrega, as abas opcionais ficam escondidas */
export const useModulos = () => {
  const { data } = useCompanyConfig();
  return data?.modulos ?? { autoatendimento: false, whatsapp: false, anamnese: false, rh: false };
};

// Tudo que depende da config da empresa: ela mesma e os relatórios (calculados com a comissão ligada ou não).
// Usado por quem salva e pelo aviso do socket aos outros aparelhos
export const invalidarConfigEmpresa = (queryClient: QueryClient) => Promise.all([
  queryClient.invalidateQueries({ queryKey: ['company-config'] }),
  queryClient.invalidateQueries({ queryKey: ['appointments', 'relatorio-financeiro'] }),
  queryClient.invalidateQueries({ queryKey: ['appointments', 'relatorio-atendimentos'] }),
]);

// Agendamento que cai num dia fechado ou no almoço (vem no 409 para avisar o cliente; nada é cancelado)
export type AgendamentoImpactado = { id: string; data: string; horario: string; cliente: string; telefone: string | null };
export const impactadosDoErro = (err: unknown): AgendamentoImpactado[] | null =>
  isApiError(err) && err.status === 409 && Array.isArray(err.dados?.impactados) ? err.dados.impactados as AgendamentoImpactado[] : null;

// Atalhos da agenda (Fechar dias, Almoço do dia): o servidor monta a mudança e grava como o PUT da config
export const useAgendaAtalhos = (token: string | null) => {
  const queryClient = useQueryClient();
  const depois = { onSuccess: () => { void invalidarConfigEmpresa(queryClient); } };
  return {
    fecharDias: useMutation({
      mutationFn: (d: { dataInicio: string; dataFim: string; motivoPublico?: string; confirmarComImpactados?: boolean }) =>
        fetchApi('/empresa/dias-fechados', token, { method: 'POST', body: JSON.stringify(d) }),
      ...depois,
    }),
    reabrir: useMutation({
      mutationFn: (d: { dataInicio: string; dataFim: string }) =>
        fetchApi(`/empresa/dias-fechados?dataInicio=${d.dataInicio}&dataFim=${d.dataFim}`, token, { method: 'DELETE' }),
      ...depois,
    }),
    almoco: useMutation({
      mutationFn: (d: { data: string; inicio?: string | null; fim?: string | null; voltarAoPadrao?: boolean; confirmarComImpactados?: boolean }) =>
        fetchApi('/empresa/almoco-do-dia', token, { method: 'PUT', body: JSON.stringify(d) }),
      ...depois,
    }),
  };
};

export const useUpdateCompanyConfig = (token: string | null) => {
  const queryClient = useQueryClient();
  return useMutation({
    // confirmarForaDoHorario: grava o horário mesmo com atendimentos marcados fora dele (o servidor avisou antes)
    mutationFn: (data: Partial<ConfiguracaoEmpresa> & { confirmarForaDoHorario?: boolean; confirmarComImpactados?: boolean; versao?: string }) =>
      fetchApi('/empresa/config', token, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    onSuccess: () => { void invalidarConfigEmpresa(queryClient); },
  });
};
export type TipoMeuDia = 'trabalho' | 'folga' | 'feriado' | 'ferias' | 'afastamento';
export type MeuDia = { data: string; tipo: TipoMeuDia; turno: string | null; turnoNome: string | null; descricao: string | null };
export type MinhaEscala = {
  mes: string;
  resumo: { hoje: MeuDia | null; amanha: MeuDia | null; proximaFolga: string | null; atualizadaEm: string | null };
  dias: MeuDia[];
};

// Escala da pessoa logada (o servidor usa só a sessão). Fica sob 'scale-overrides' para o tempo real atualizar
export const useMinhaEscala = (token: string | null, mes: string, ativo: boolean) => useQuery({
  queryKey: ['scale-overrides', 'minha-escala', mes],
  queryFn: async () => (await fetchApi(`/minha-escala?month=${encodeURIComponent(mes)}`, token)) as MinhaEscala,
  enabled: !!token && ativo,
});
