import type { AlmocoDoDia, AvisoFechado, DiaEspecial, HorarioDoDia } from '@shared/agenda';
export type ExigenciaHabilidades = 'sempre' | 'apenas_totem' | 'desligado';
export interface Habilidade { id: string; nome: string; ativa: boolean; servicosAtivos?: number; colaboradores?: number }
export type Role = 'collaborator' | 'supervisor' | 'admin' | 'receptionist';
export type TipoEscala = '6x1' | '5x1' | '5x2' | '12x36' | 'rotativo' | 'personalizado';
export type TurnoSwapStatus = 'pendente' | 'aprovada' | 'rejeitada';
export type ServiceEligibilityMode = 'livre' | 'cargo' | 'habilidade' | 'profissional';

export interface ConfiguracaoEmpresa {
  id: string;
  nomeEmpresa: string;
  segmento: 'geral' | 'beleza_barbearia' | 'clinica_saude' | 'spa_bemestar' | 'estudio_fitness' | string;
  slogan?: string;
  icone?: string;
  termoAtendimento?: string;
  termoProfissional?: string;
  termoEspaco?: string;
  termoServico?: string;
  telefoneContato?: string;
  emailContato?: string;
  endereco?: string;
  corTemaPrimaria?: string;
  // Desligado: a empresa não trabalha com comissão (campo some dos serviços)
  usarComissao?: boolean;
  // Ligado: agendar e cadastrar cliente exigem ficha de anamnese
  exigirAnamnese?: boolean;
  // Serviço "por habilidade": 'sempre' barra no totem e na agenda; 'apenas_totem' só avisa na agenda; 'desligado' ignora
  exigenciaHabilidades?: ExigenciaHabilidades;
  // Horário de funcionamento (HH:MM) e dias abertos (0 = domingo); limite = último início aceito
  horaAbertura?: string;
  horaFechamento?: string;
  horaLimiteAgendamento?: string | null;
  diasFuncionamento?: number[];
  diasEspeciais?: DiaEspecial[];
  // Modo Solo: uma pessoa atende; a agenda segue o Meu Horário (domingo a sábado) e o almoço trocado por data
  modoSolo?: boolean;
  meuHorario?: HorarioDoDia[];
  almocosDoDia?: AlmocoDoDia[];
  // Agendamento online: antecedência mínima (min) e se o último encaixe pode terminar depois do fechamento
  antecedenciaMinimaMinutos?: number;
  permitirPassarFechamento?: boolean;
  // Tela de login da empresa (públicos)
  loginCapaModo?: 'padrao_kore' | 'preset' | 'imagem_custom' | 'sem_imagem';
  loginCapaUrl?: string | null;
  loginTitulo?: string | null;
  loginSubtitulo?: string | null;
  logoUrl?: string | null;
  // Só com sessão: módulos do plano da empresa
  modulos?: { autoatendimento: boolean; whatsapp: boolean; anamnese: boolean; rh: boolean };
  atualizadoEm?: string;
  // Só na config pública: a API tem provedor de WhatsApp para a confirmação da reserva
  whatsappAtivo?: boolean;
}

export interface Bloqueio {
  id: string;
  data: string;
  horaInicio: string;
  horaFim: string;
  motivo: string;
  colaboradorId: string;
}

export interface Employee {
  id: string;
  // Empresa da sessão (link de agendamento /<slug>); só na conta logada
  empresaSlug?: string;
  name: string;
  email: string;
  // Login sem e-mail; contas antigas podem não ter
  usuario?: string;
  role: Role;
  specialty: string;
  cargo?: string;
  tipoEscala?: TipoEscala;
  // Horário padrão dos dias de trabalho ("HH:MM-HH:MM"); sem ele, horário da casa
  turnoPadrao?: string | null;
  folgasDomingoNoMes?: number;
  cargaHorariaSemanal?: number;
  // Nomes das habilidades ativas (exibição) e os ids (para gravar)
  habilidades?: string[];
  habilidadeIds?: string[];
  avatar: string;
  rating: number;
  completedServices: number;
  diasTrabalho?: string;
  bloqueios?: Bloqueio[];
  // Senha provisória (criada ou redefinida por outra pessoa): o portal só abre depois da troca
  trocarSenha?: boolean;
}

// Alteração de um profissional; `password` redefine a senha de acesso
// senhaAtual: exigida pela API ao trocar usuário ou e-mail da própria conta
export type EmployeeUpdate = Partial<Employee> & { password?: string; senhaAtual?: string };

export interface Appointment {
  id: string;
  clientId?: string;
  clientName: string;
  contact: string;
  cpf?: string;
  services: string[];
  date: string;
  time: string;
  guests: number;
  specialNeeds: string[];
  observation?: string;
  // Observações escondidas de quem não tem acesso à ficha de saúde do cliente (o campo fica travado)
  observacaoOculta?: boolean;
  assignedEmployeeId: string;
  status: 'scheduled' | 'completed' | 'cancelled' | 'no_show';
  // Reserva feita no totem que ainda aguarda o check-in da recepção (só então libera a ficha de saúde)
  aguardandoCheckin?: boolean;
  // Valor gravado no dia do atendimento (o preço do serviço pode mudar depois)
  valorTotal?: number;
  clientCode?: number;
  // Versão do registro no servidor (detecta edição simultânea)
  version?: string;
  // Cliente respondeu "Não poderei ir" ao lembrete do WhatsApp
  clienteAvisouAusencia?: boolean;
}

export interface Service {
  id: string;
  // false = fora de linha: não aparece para novos agendamentos nem no totem
  ativo?: boolean;
  ordem?: number;
  nome: string;
  preco: number;
  duracao: number;
  icone?: string;
  descricao?: string;
  modoElegibilidade?: ServiceEligibilityMode;
  cargosPermitidos?: string[];
  habilidadesPermitidas?: string[];
  habilidadeIds?: string[];
  profissionaisPermitidos?: string[];
  categoria?: string;
  tempoHigienizacaoMin?: number;
  comissaoPercentual?: number;
  visivelNoTotem?: boolean;
  usaSala?: boolean;
  minPessoas?: number;
  maxPessoas?: number;
  profissionalPorPessoa?: boolean;
  precoPorPessoa?: boolean;
  pedirDadosAcompanhantes?: boolean;
}

// Participação e sala do serviço (Individual | Casal | Grupo); os padrões são os de um serviço individual sem sala
export type OpcoesServico = Required<Pick<Service, 'visivelNoTotem' | 'usaSala' | 'minPessoas' | 'maxPessoas' | 'profissionalPorPessoa' | 'precoPorPessoa' | 'pedirDadosAcompanhantes'>>;
export const OPCOES_SERVICO_PADRAO: OpcoesServico = {
  visivelNoTotem: true, usaSala: false, minPessoas: 1, maxPessoas: 1, profissionalPorPessoa: false, precoPorPessoa: false, pedirDadosAcompanhantes: true,
};
export const opcoesDoServico = (s: Partial<OpcoesServico>): OpcoesServico => ({
  visivelNoTotem: s.visivelNoTotem ?? OPCOES_SERVICO_PADRAO.visivelNoTotem,
  usaSala: s.usaSala ?? OPCOES_SERVICO_PADRAO.usaSala,
  minPessoas: s.minPessoas ?? OPCOES_SERVICO_PADRAO.minPessoas,
  maxPessoas: s.maxPessoas ?? OPCOES_SERVICO_PADRAO.maxPessoas,
  profissionalPorPessoa: s.profissionalPorPessoa ?? OPCOES_SERVICO_PADRAO.profissionalPorPessoa,
  precoPorPessoa: s.precoPorPessoa ?? OPCOES_SERVICO_PADRAO.precoPorPessoa,
  pedirDadosAcompanhantes: s.pedirDadosAcompanhantes ?? OPCOES_SERVICO_PADRAO.pedirDadosAcompanhantes,
});

export interface Client {
  id: string;
  // Código curto de identificação (#123), distingue clientes na tela
  codigo?: number;
  nome: string;
  telefone: string;
  cpf?: string;
  // Só a supervisão recebe (para os demais a API manda null)
  email?: string | null;
  // Calculado pela API: há ficha de anamnese (vem até para quem não pode ver o conteúdo)
  temAnamnese?: boolean;
  // Calculado pela API: quem está logado vê e grava a ficha de saúde deste cliente
  acessoSaude?: boolean;
  // Rótulos marcados como alerta na última ficha do formulário (vazio para quem não vê a saúde do cliente)
  alertasClinicos?: string[];
  observacao?: string;
  // LGPD: pediu para não receber lembretes no WhatsApp
  naoReceberWhatsapp?: boolean;
  // ISO vindo da API (só dia/mês importam); null para quem não cadastra clientes
  dataNascimento?: string | null;
  /** Só para admin/supervisão: totem recusa (sem dizer o motivo) reservas com o telefone deste cadastro */
  bloqueadoAutoatendimento?: boolean;
  alergias?: string[];
  preferencias?: string[];
}

export interface TurnoSwapRequest {
  id: string;
  colaboradorId: string;
  colaboradorNome?: string;
  dataOriginal: string;
  dataSolicitada: string;
  motivo: string;
  status: TurnoSwapStatus;
  respostaObservacao?: string;
  respondidoPorId?: string;
  criadoEm: string;
  atualizadoEm: string;
}


export interface AutoatendimentoSlot {
  horario: string;
  disponivel: boolean;
  terapeuta?: { id: string; nome: string; especialidade: string };
  // Um por pessoa quando o serviço pede (o primeiro é o "terapeuta")
  terapeutas?: Array<{ id: string; nome: string }>;
  // Ausente quando o serviço não usa sala
  sala?: { id: string; nome: string; numero: number | null };
  motivoIndisponibilidade?: string;
}

export interface AutoatendimentoDisponibilidadeResponse {
  data: string;
  // Só sem horários: por que (dia fechado ou sem vaga)
  mensagem?: string;
  servico: {
    id: string;
    nome: string;
    preco: number;
    duracao: number;
    tempoHigienizacaoMin: number;
  };
  servicos?: Array<{
    id: string;
    nome: string;
    preco: number;
    duracao: number;
    tempoHigienizacaoMin?: number;
  }>;
  duracaoTotalProdutos?: number;
  bufferHigienizacao?: number;
  duracaoTotalSlot?: number;
  valorTotal?: number;
  pessoas?: number;
  slots: AutoatendimentoSlot[];
}

export interface AutoatendimentoConfig {
  id: string;
  ativo: boolean;
  exigirPagamento: boolean;
  percentualSinal: number;
  tempoLockMinutos: number;
  permitirCancelamento: boolean;
  tempoMinimoCancelamentoHoras: number;
  instrucoesCheckin?: string;
  mensagemBoasVindas?: string;
  atualizadoEm?: string;
  /** Há gateway de pagamento conectado no servidor. Sem ele, exigirPagamento fica guardado mas não cobra online. */
  pagamentoOnlineDisponivel?: boolean;
  /** Agendamentos futuros ativos por telefone aceitos pelo totem (0 = sem limite) */
  limiteAgendamentosFuturos?: number;
  /** Presente quando o servidor exige o Cloudflare Turnstile na confirmação */
  turnstileSiteKey?: string;
  /** Modo solo: o totem pula a escolha de profissional */
  modoSolo?: boolean;
  profissionalUnico?: { id: string; nome: string } | null;
  /** Dias fechados de hoje a +14 dias (só datas e o aviso público) */
  avisosFechados?: AvisoFechado[];
}

export interface AutoatendimentoReservaSession {
  sessionToken: string;
  servicoId: string;
  servicoIds?: string[];
  servicosNomes?: string[];
  data: string;
  horario: string;
  terapeutaId: string;
  terapeutaIds?: string[];
  // Sem sala (null e nome vazio) quando o serviço não usa
  salaId: string | null;
  terapeutaNome: string;
  salaNome: string;
  pessoas?: number;
  // Quantos nomes de acompanhantes a identificação pede (0 = nenhum)
  acompanhantesPedidos?: number;
  servicoNome: string;
  duracao: number;
  bufferHigienizacao?: number;
  duracaoTotalSlot?: number;
  valorTotal: number;
  valorSinal: number;
  exigirPagamento?: boolean;
  percentualSinal?: number;
  instrucoesCheckin?: string;
  tempoLockMinutos?: number;
  lockExpiresAt: number;
  /** Código Pix "copia e cola" emitido pelo gateway do banco (ausente enquanto não houver integração) */
  pixCopiaECola?: string;
  /** Código Pix do valor integral (quando o cliente escolhe pagar tudo agora) */
  pixCopiaEColaIntegral?: string;
  /** O gateway aceita cartão (os dados vão direto para ele, nunca para este servidor) */
  cartaoOnlineDisponivel?: boolean;
}

export interface Voucher {
  reservaId: string;
  codigoConfirmacao: string;
  clienteNome: string;
  clienteTelefone: string;
  terapiaNome: string;
  duracaoMin: number;
  data: string;
  horario: string;
  terapeutaNome: string;
  salaNome: string;
  valorTotal: number;
  valorSinal: number;
  statusPagamento: string;
  politicaCancelamento: string;
  orientacoesCheckIn: string[];
  pessoas?: number;
  acompanhantes?: string[];
  fichaPendente?: boolean;
}


