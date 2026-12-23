import React, { Suspense, lazy, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { horarioParaMinutos } from '@shared/agenda';
import { flushSync } from 'react-dom';
import { Layout } from './components/Layout';
import { useQueryClient } from '@tanstack/react-query';
import { getBrazilCurrentMinuteOfDay, getLocalTodayString } from './features/appointments/utils/appointmentCore';
import { useAuth } from './AuthContext';
import { LoginView } from './components/LoginView';
import { TrocarSenhaView } from './components/TrocarSenhaView';
import io from 'socket.io-client';
import { getSocketUrl } from './config/api';
import { Appointment, Service, Client, Role, TurnoSwapRequest, TurnoSwapStatus, ServiceEligibilityMode, EmployeeUpdate, OpcoesServico, opcoesDoServico } from './types'; // Tipos mais fortes
import {
  useAppointments, useAddAppointment, useCompleteAppointment, useChangeAppointmentStatus,
  useCancelAppointment, useReassignAppointment, useEditAppointment,
  useEmployees, useAddEmployee, useDeleteEmployee, useEditEmployee,
  useServices, useAddService, useEditService, useDeleteService,
  useClients, useEditClient, useDeleteClient, invalidarConfigEmpresa,
  useAddBloqueio, useDeleteBloqueio,
  useScaleOverrides,
  useTurnoSwapRequests, useAddTurnoSwapRequest, useUpdateTurnoSwapRequestStatus,
  useSaveScaleOverride, useSwapScaleDays, useReplicateScaleDays,
  useCompanyConfig,
  isApiError, duranteTrocaDeCredencial,
  type ScaleOverridePayload, type ScaleSwapPayload, type ScaleReplicatePayload,
} from './api'; // Importando os novos hooks

import { atendeNaAgenda } from './utils/formatters';
import { getAutoatendimentoUrl, isTvHost, linkDeAgendamento, lerSlug, noCaminho } from './config/hosts';
import { EMPRESA_PADRAO_SLUG } from '@shared/loginAparencia';
import { definirEmpresaDoTotem } from './features/autoatendimento/services/autoatendimentoService';
import { CODIGO_EMPRESA_SUSPENSA } from '@shared/codigosErro';
import { useTelaLogin } from './features/company/loginAparenciaApi';
import { DEPENDENCIAS_ESCOPO, ESCOPOS_MUDANCA, ehEscopoMudanca } from '@shared/escopos';
import { AvisosAusencia } from './components/AvisosAusencia';
import { EVENTO_CLIENTE_AUSENTE, type AvisoAusencia } from '@shared/eventosSocket';

// Aparelho da TV (subdomínio tv. ou /painel no desenvolvimento): o endereço não muda depois de carregar
const ABRIR_NA_TV = isTvHost() || noCaminho('/painel');
const ContaProprietarioLazy = lazy(() => import('./features/kore/components/ContaProprietario').then((module) => ({ default: module.ContaProprietario })));
const SupervisorViewLazy = lazy(() => import('./components/SupervisorView').then((module) => ({ default: module.SupervisorView })));
const CollaboratorViewLazy = lazy(() => import('./components/CollaboratorView').then((module) => ({ default: module.CollaboratorView })));
const TVPanelViewLazy = lazy(() => import('./components/TVPanelView').then((module) => ({ default: module.TVPanelView })));
const UpcomingAppointmentsModalLazy = lazy(() => import('./components/UpcomingAppointmentsModal').then((module) => ({ default: module.UpcomingAppointmentsModal })));
const AutoatendimentoViewLazy = lazy(() => import('./features/autoatendimento/components/AutoatendimentoView').then((module) => ({ default: module.AutoatendimentoView })));

const ModuleLoading = ({ label = 'Carregando módulo...' }: { label?: string }) => (
  <div className="min-h-60 w-full max-w-3xl mx-auto flex flex-col justify-center gap-3 text-on-surface-variant">
    <div className="skeleton h-8 w-1/2" /><div className="skeleton h-28" /><div className="skeleton h-28" />
    <p className="text-xs text-center">{label}</p>
  </div>
);

type ServicePayload = {
  nome: string;
  preco: number | string;
  duracao: number | string;
  icone?: string;
  descricao?: string;
  modoElegibilidade?: ServiceEligibilityMode;
  cargosPermitidos?: string[];
  habilidadeIds?: string[];
  profissionaisPermitidos?: string[];
  categoria?: string;
  tempoHigienizacaoMin?: number | string;
  comissaoPercentual?: number | string;
} & Partial<OpcoesServico>;

const normalizeEligibilityMode = (value: unknown): ServiceEligibilityMode => {
  if (value === 'cargo' || value === 'habilidade' || value === 'profissional' || value === 'livre') return value;
  return 'livre';
};

const normalizeStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value
    .map((entry) => typeof entry === 'string' ? entry.trim() : '')
    .filter(Boolean)));
};

const normalizeServicePayload = (service: ServicePayload): { data?: Omit<Service, 'id'>; error?: string } => {
  const nome = service.nome?.trim();
  const preco = Number(service.preco);
  const duracao = Number(service.duracao);
  const icone = typeof service.icone === 'string' ? service.icone.trim() : undefined;
  const descricao = typeof service.descricao === 'string' ? service.descricao.trim() : undefined;
  const categoria = typeof service.categoria === 'string' ? service.categoria.trim() : undefined;
  const tempoHigienizacaoMin = Number(service.tempoHigienizacaoMin) || 0;
  const comissaoPercentual = service.comissaoPercentual !== undefined && service.comissaoPercentual !== '' && service.comissaoPercentual !== null ? Number(service.comissaoPercentual) : undefined;
  const modoElegibilidade = normalizeEligibilityMode(service.modoElegibilidade);
  const cargosPermitidos = modoElegibilidade === 'cargo'
    ? normalizeStringArray(service.cargosPermitidos)
    : [];
  const habilidadeIds = modoElegibilidade === 'habilidade'
    ? normalizeStringArray(service.habilidadeIds)
    : [];
  const profissionaisPermitidos = modoElegibilidade === 'profissional'
    ? normalizeStringArray(service.profissionaisPermitidos)
    : [];

  if (!nome || nome.length < 3) {
    return { error: 'O nome do serviço deve ter ao menos 3 caracteres.' };
  }

  if (nome.length > 80) {
    return { error: 'O nome do serviço deve ter no máximo 80 caracteres.' };
  }

  if (!Number.isFinite(preco) || preco < 0) {
    return { error: 'Informe um preço válido (maior ou igual a zero).' };
  }

  if (!Number.isInteger(duracao) || duracao < 5 || duracao > 480 || duracao % 5 !== 0) {
    return { error: 'A duração deve ser um número inteiro entre 5 e 480 minutos (múltiplos de 5).' };
  }

  if (icone && icone.length > 64) {
    return { error: 'O ícone informado é inválido.' };
  }

  if (descricao && descricao.length > 500) {
    return { error: 'A descrição deve ter no máximo 500 caracteres.' };
  }

  if (tempoHigienizacaoMin < 0 || !Number.isInteger(tempoHigienizacaoMin)) {
    return { error: 'O tempo de higienização deve ser um número inteiro (maior ou igual a zero).' };
  }

  if (comissaoPercentual !== undefined && (Number.isNaN(comissaoPercentual) || comissaoPercentual < 0 || comissaoPercentual > 100)) {
    return { error: 'A comissão deve ser um valor entre 0 e 100%.' };
  }

  if (modoElegibilidade === 'cargo' && cargosPermitidos.length === 0) {
    return { error: 'Selecione ao menos um cargo para serviços com restrição por cargo.' };
  }

  if (modoElegibilidade === 'habilidade' && habilidadeIds.length === 0) {
    return { error: 'Selecione ao menos uma habilidade para serviços com restrição por habilidade.' };
  }

  if (modoElegibilidade === 'profissional' && profissionaisPermitidos.length === 0) {
    return { error: 'Selecione ao menos um profissional para serviços com restrição por profissional específico.' };
  }

  return {
    data: {
      nome,
      preco,
      duracao,
      icone: icone || 'design_services',
      descricao: descricao || '',
      modoElegibilidade,
      cargosPermitidos,
      habilidadeIds,
      profissionaisPermitidos,
      categoria: categoria || '',
      tempoHigienizacaoMin,
      comissaoPercentual,
      ...opcoesDoServico(service),
    },
  };
};


const CHAVE_ULTIMO_SLUG = 'kore:ultimo-slug';
// /login/<slug> manda; sem ele, o último slug que entrou neste aparelho
const slugInicialDoLogin = () => {
  const doLink = window.location.pathname.match(/^\/login\/([^/]+)\/?$/)?.[1];
  if (doLink) return lerSlug(doLink);
  try { return localStorage.getItem(CHAVE_ULTIMO_SLUG); } catch { return null; }
};

export default function App() {
  const { currentUser, token, loginError, handleLogin, handleLogout, concluirTrocaDeSenha } = useAuth();
  // Totem aberto dentro do portal: o da empresa de quem está logado (sem login, a empresa padrão)
  useEffect(() => { definirEmpresaDoTotem(currentUser?.empresaSlug ?? null); }, [currentUser?.empresaSlug]);
  const queryClient = useQueryClient();
  const { data: companyConfig } = useCompanyConfig(token);
  // Marca da tela de login: /login/<slug>, ou o último slug usado neste aparelho, ou a empresa única da instalação.
  // Slug salvo que não vale mais (empresa suspensa ou removida) é esquecido e cai no login da Kore
  const [semConexao, setSemConexao] = useState(false);
  const [slugDoLogin, setSlugDoLogin] = useState<string | null>(slugInicialDoLogin);
  // Logado: a mesma consulta dá a logo da empresa para o cabeçalho
  const telaLogin = useTelaLogin(slugDoLogin, !currentUser || Boolean(slugDoLogin));
  useEffect(() => {
    // Só quando a API diz que a empresa não existe mais: uma queda de rede não apaga a marca salva no aparelho
    if (isApiError(telaLogin.error) && telaLogin.error.status === 404 && slugDoLogin) {
      try { localStorage.removeItem(CHAVE_ULTIMO_SLUG); } catch { /* sem localStorage */ }
      setSlugDoLogin(null);
    }
  }, [telaLogin.error, slugDoLogin]);
  useEffect(() => {
    if (!currentUser?.empresaSlug) return;
    try { localStorage.setItem(CHAVE_ULTIMO_SLUG, currentUser.empresaSlug); } catch { /* sem localStorage */ }
    setSlugDoLogin(currentUser.empresaSlug);
  }, [currentUser?.empresaSlug]);
  const empresaDoLogin = telaLogin.data?.empresa ?? null;
  // Título da aba do navegador com o nome da empresa (perfil da empresa, a supervisão altera)
  useEffect(() => { document.title = companyConfig?.nomeEmpresa || 'Kore Gestão'; }, [companyConfig?.nomeEmpresa]);
  const [activeRoleView, setActiveRoleView] = useState<Role | 'tv' | 'autoatendimento'>(() => (ABRIR_NA_TV ? 'tv' : currentUser?.role ?? 'collaborator'));
  const [isPublicTVMode, setIsPublicTVMode] = useState(ABRIR_NA_TV);
  const [avisosAusencia, setAvisosAusencia] = useState<AvisoAusencia[]>([]);
  const [isPublicAutoatendimentoMode, setIsPublicAutoatendimentoMode] = useState(false);
  const shouldLoadSupervisorDatasets = Boolean(token) && currentUser?.role === 'supervisor' && activeRoleView === 'supervisor';

  // 1. SUBSTITUIÇÃO DOS ESTADOS MANUAIS PELOS HOOKS DO REACT QUERY
  // Os dados, loading e erros agora são gerenciados automaticamente.
  const { data: employeesData, isLoading: loadingEmployees, isError: errorEmployees, error: employeesError } = useEmployees(token);
  const { data: appointmentsData, isLoading: loadingAppointments, isError: errorAppointments, error: appointmentsError, dataUpdatedAt: appointmentsAtualizadoEm } = useAppointments(token);
  const { data: services, isLoading: loadingServices, isError: errorServices, error: servicesError } = useServices(token);
  const { data: clients, isLoading: loadingClients, isError: errorClients, error: clientsError } = useClients(token);
  const { data: scaleOverridesData, isLoading: loadingScaleOverrides } = useScaleOverrides(token, undefined, { enabled: shouldLoadSupervisorDatasets });
  const { data: turnoSwapRequestsData, isLoading: loadingTurnoSwaps } = useTurnoSwapRequests(token, { enabled: shouldLoadSupervisorDatasets });

  const employees = useMemo(() => employeesData || [], [employeesData]);
  const appointments = useMemo(() => appointmentsData || [], [appointmentsData]);
  const scaleOverrides = useMemo(() => scaleOverridesData || [], [scaleOverridesData]);
  const turnoSwapRequests = useMemo(() => turnoSwapRequestsData || [], [turnoSwapRequestsData]);
  const upcomingAppointmentsCount = useMemo(() => {
    const today = getLocalTodayString();
    const currentMinuteOfDay = getBrazilCurrentMinuteOfDay();
    return appointments.filter((appointment) => {
      if (appointment.status !== 'scheduled' || appointment.date !== today) return false;
      const inicio = horarioParaMinutos(appointment.time);
      return !Number.isNaN(inicio) && inicio >= currentMinuteOfDay;
    }).length;
  }, [appointments]);

  const [showUpcomingAppointments, setShowUpcomingAppointments] = useState(false);

  const hasUnauthorizedBootstrapError = useMemo(() => {
    const bootstrapErrors = [employeesError, appointmentsError, servicesError, clientsError];
    return bootstrapErrors.some((error) => isApiError(error) && error.status === 401);
  }, [employeesError, appointmentsError, servicesError, clientsError]);

  // Atualiza a View de segurança baseada no cargo toda vez que o currentUser mudar
  useEffect(() => { if (currentUser) setActiveRoleView(ABRIR_NA_TV ? 'tv' : currentUser.role); }, [currentUser]);

  // Estado do Tema (Modo Escuro/Claro) com persistência no navegador
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const savedTheme = localStorage.getItem('spa_theme');
    if (savedTheme) {
      return savedTheme === 'dark';
    }
    // Sem escolha salva começa claro, igual ao login: o escuro só entra quando a pessoa liga
    return false;
  });

  // Efeito apenas para a carga inicial (quando o site abre)
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, []); // Executa apenas uma vez no carregamento

  const toggleTheme = () => {
    const newTheme = !isDarkMode;
    
    const updateDOM = () => {
      // Atualiza o estado do React (muda o ícone de Sol/Lua)
      flushSync(() => setIsDarkMode(newTheme));
      
      // Atualiza o HTML e o Cache IMEDIATAMENTE para a animação capturar certo
      if (newTheme) {
        document.documentElement.classList.add('dark');
        localStorage.setItem('spa_theme', 'dark');
      } else {
        document.documentElement.classList.remove('dark');
        localStorage.setItem('spa_theme', 'light');
      }
    };

    if (!document.startViewTransition) {
      updateDOM();
    } else {
      document.startViewTransition(() => {
        updateDOM();
      });
    }
  };

  useEffect(() => {
    const handleWindowError = (event: ErrorEvent) => {
      console.error('[FRONTEND][UNCAUGHT_ERROR]', {
        message: event.message,
        file: event.filename,
        line: event.lineno,
        column: event.colno,
        stack: event.error instanceof Error ? event.error.stack : undefined,
      });
    };

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      console.error('[FRONTEND][UNHANDLED_REJECTION]', {
        reason: event.reason,
      });
    };

    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, []);

  // Outra conta (ou ninguém) depois do Sair: nada do que a anterior carregou fica na memória (a carteira da supervisão
  // traz telefone, CPF e observações; quem entra em seguida no mesmo computador não pode vê-la nem por um instante)
  // Só ao sair (havia alguém e não há mais): limpar na entrada cancelaria as buscas iniciais e a tela não sairia do
  // "Carregando". Troca de conta em outra aba passa pelo Sair (encerrarPorTrocaDeConta)
  const usuarioDosDadosRef = useRef(currentUser?.id);
  const papelAtual = useRef(currentUser?.role);
  papelAtual.current = currentUser?.role;
  useEffect(() => {
    const anterior = usuarioDosDadosRef.current;
    usuarioDosDadosRef.current = currentUser?.id;
    if (anterior && anterior !== currentUser?.id) queryClient.clear();
  }, [currentUser?.id, queryClient]);

  useEffect(() => {
    if (!token || !hasUnauthorizedBootstrapError) return;

    console.warn('[FRONTEND][AUTH] Sessão expirada ou token invalido. Redirecionando para login.');
    queryClient.clear();
    handleLogout();
  }, [token, hasUnauthorizedBootstrapError, queryClient, handleLogout]);

  // ATIVA AS BUSCAS INICIAIS E O WEBSOCKET
  useEffect(() => {
    // Só conecta o socket e busca dados caso o usuário tenha um token (esteja logado)
    if (!token) return;

    // O cookie HttpOnly da sessão autentica o socket (o token não fica acessível ao JavaScript)
    const socket = io(getSocketUrl(), { withCredentials: true });
    let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
    // Evita tempestade de refetch: agrupa os avisos e recarrega só as listas que o servidor disse que mudaram.
    const pendentes = new Set<string>();
    // Config da empresa mudou (ficha obrigatória, comissão...): recarrega só a config e os relatórios (usam a comissão)
    // Servidor derrubou o socket (credencial da própria conta trocada): reconecta com o cookie atual. Se a sessão
    // desta aba também foi revogada, a reconexão é recusada e o próximo pedido à API leva ao login
    socket.on('disconnect', (motivo) => { if (motivo === 'io server disconnect') socket.connect(); });
    // Aviso visível de queda: sem ele, o usuário pode achar que salvou algo que não chegou ao servidor
    // Espera 3 s: queda breve (4G, aba voltando, troca de credencial) reconecta sem a faixa piscar
    let avisoQueda: ReturnType<typeof setTimeout> | null = null;
    const caiu = () => { avisoQueda ??= setTimeout(() => setSemConexao(true), 3000); };
    socket.on('connect_error', caiu);
    socket.on('disconnect', caiu);
    socket.on('connect', () => { if (avisoQueda) clearTimeout(avisoQueda); avisoQueda = null; setSemConexao(false); });
    socket.on('empresa:config_atualizada', () => { void invalidarConfigEmpresa(queryClient); });
    // Rede caiu (4G oscilando, aba em segundo plano): os avisos enviados nesse meio tempo se perderam. Ao reconectar,
    // recarrega as listas abertas para a agenda não ficar parada no que era antes da queda
    socket.io.on('reconnect', () => { queryClient.invalidateQueries({ refetchType: 'active' }); });
    socket.on('db_updated', (payload?: { escopos?: unknown[] }) => {
      // Sem escopo (ou só escopos desconhecidos) = recarrega tudo: na dúvida, nunca deixa a tela desatualizada
      const conhecidos = Array.isArray(payload?.escopos) ? payload.escopos.filter(ehEscopoMudanca) : [];
      (conhecidos.length > 0 ? conhecidos : ESCOPOS_MUDANCA).forEach((escopo) => {
        pendentes.add(escopo);
        DEPENDENCIAS_ESCOPO[escopo]?.forEach((dependente) => pendentes.add(dependente));
      });
      if (invalidateTimer) clearTimeout(invalidateTimer);
      invalidateTimer = setTimeout(() => {
        pendentes.forEach((escopo) => queryClient.invalidateQueries({ queryKey: [escopo], refetchType: 'active' }));
        pendentes.clear();
      }, 250);
    });

    // Admin não recebe aviso de ausência (o servidor já filtra; aqui é a segunda trava)
    socket.on(EVENTO_CLIENTE_AUSENTE, (aviso: AvisoAusencia) => {
      if (papelAtual.current === 'admin') return;
      setAvisosAusencia((lista) => [aviso, ...lista.filter((a) => a.agendamentoId !== aviso.agendamentoId)].slice(0, 5));
    });

    return () => {
      if (invalidateTimer) clearTimeout(invalidateTimer);
      socket.disconnect();
      if (avisoQueda) clearTimeout(avisoQueda); // depois do disconnect: ele dispara 'disconnect' e agendaria o aviso
      setSemConexao(false);
    };
  }, [token, queryClient]);

  const staff = useMemo(() => {
    // Otimização de Performance O(N): Agrupa serviços concluídos primeiro
    const completedCounts = new Map<string, number>();
    for (const app of appointments) {
      if (app.status === 'completed') {
        completedCounts.set(app.assignedEmployeeId, (completedCounts.get(app.assignedEmployeeId) || 0) + 1);
      }
    }
    return employees.filter(e => atendeNaAgenda(e)).map(emp => ({
      ...emp,
      completedServices: completedCounts.get(emp.id) || 0
    }));
  }, [employees, appointments]);

  // 2. SUBSTITUIÇÃO DAS FUNÇÕES DE CALLBACK PELAS MUTAÇÕES DO REACT QUERY
  // A lógica de 'fetch', 'try/catch', e 'setEstado' é abstraída para dentro dos hooks.
  // O componente apenas chama a função 'mutateAsync'. O 'onSuccess' nos hooks cuida da atualização da UI.
  const { mutateAsync: addAppointment, isPending: isAddingAppointment } = useAddAppointment(token);
  const { mutateAsync: completeAppointment } = useCompleteAppointment(token);
  const { mutateAsync: cancelAppointment } = useCancelAppointment(token);
  const { mutateAsync: reassignAppointment } = useReassignAppointment(token);
  const { mutateAsync: changeAppointmentStatus } = useChangeAppointmentStatus(token);
  const { mutateAsync: editAppointment } = useEditAppointment(token);
  const { mutateAsync: addEmployee } = useAddEmployee(token);
  const { mutateAsync: deleteEmployee } = useDeleteEmployee(token);
  const { mutateAsync: editEmployee } = useEditEmployee(token);
  const { mutateAsync: addService } = useAddService(token);
  const { mutateAsync: editService } = useEditService(token);
  const { mutateAsync: deleteService } = useDeleteService(token);
  const { mutateAsync: editClient } = useEditClient(token);
  const { mutateAsync: deleteClient } = useDeleteClient(token);
  const { mutateAsync: addBloqueio } = useAddBloqueio(token);
  const { mutateAsync: deleteBloqueio } = useDeleteBloqueio(token);
  const { mutateAsync: addTurnoSwapRequest } = useAddTurnoSwapRequest(token);
  const { mutateAsync: updateTurnoSwapRequestStatus } = useUpdateTurnoSwapRequestStatus(token);
  const { mutateAsync: saveScaleOverride } = useSaveScaleOverride(token);
  const { mutateAsync: swapScaleDays } = useSwapScaleDays(token);
  const { mutateAsync: replicateScaleDays } = useReplicateScaleDays(token);

  // Concluir e cancelar levam a versão que a tela mostra (as telas passam só o id)
  const appointmentsRef = useRef(appointments);
  appointmentsRef.current = appointments;
  const versaoDe = (id: string) => appointmentsRef.current.find((a) => a.id === id)?.version;
  const handleComplete = useCallback((id: string) => completeAppointment({ id, version: versaoDe(id) }), [completeAppointment]);
  // Exclusão e cancelamento pelo diálogo: a versão é a de quando ele abriu (ver DeleteAppointmentModal)
  const handleCancel = useCallback((id: string, version?: string) => cancelAppointment({ id, version: version ?? versaoDe(id) }), [cancelAppointment]);
  const handleAlterarStatus = useCallback(
    (app: Appointment, status: 'completed' | 'no_show' | 'scheduled') => changeAppointmentStatus({ id: app.id, status, version: app.version }),
    [changeAppointmentStatus],
  );

  // Estável entre renders: a agenda repassa este callback às colunas memoizadas
  const handleReassign = useCallback((appointmentId: string, newEmployeeId: string, version?: string) => {
    return reassignAppointment({ id: appointmentId, newEmployeeId, version });
  }, [reassignAppointment]);

  const handleDeleteEmployee = (id: string, reallocateToId?: string) => {
    return deleteEmployee({ id, reallocateToId });
  };

  const handleEditEmployee = async (id: string, employee: EmployeeUpdate) => {
    const editar = async () => {
      const resposta = await editEmployee({ id, ...employee });
      // Trocou o próprio usuário/e-mail: a API mandou uma sessão nova (cookie já gravado); esta aba passa a usá-la
      if (resposta?.sessao) concluirTrocaDeSenha(resposta.sessao);
      return resposta;
    };
    return employee.senhaAtual ? duranteTrocaDeCredencial(editar) : editar();
  };

  const handleAddService = async (service: ServicePayload): Promise<boolean | string> => {
    const normalized = normalizeServicePayload(service);
    if (!normalized.data) {
      return normalized.error || 'Dados do serviço inválidos.';
    }

    try {
      await addService(normalized.data);
      return true;
    } catch (error) {
      return error instanceof Error ? error.message : 'Erro ao adicionar serviço.';
    }
  };

  const handleEditService = async (id: string, service: ServicePayload): Promise<boolean | string> => {
    const normalized = normalizeServicePayload(service);
    if (!normalized.data) {
      return normalized.error || 'Dados do serviço inválidos.';
    }

    try {
      await editService({
        id,
        ...normalized.data,
      });
      return true;
    } catch (error) {
      return error instanceof Error ? error.message : 'Erro ao atualizar serviço.';
    }
  };

  const handleEditAppointment = (id: string, appointment: Partial<Appointment>) => {
    return editAppointment({ id, ...appointment });
  };

  const handleEditClient = (id: string, clientData: Partial<Client>) => {
    return editClient({ id, ...clientData });
  };

  const handleAddTurnoSwapRequest = (payload: Omit<TurnoSwapRequest, 'id' | 'criadoEm' | 'atualizadoEm' | 'colaboradorNome'>) => {
    return addTurnoSwapRequest(payload);
  };

  const handleUpdateTurnoSwapRequestStatus = (id: string, status: Exclude<TurnoSwapStatus, 'pendente'>, respostaObservacao?: string) => {
    return updateTurnoSwapRequestStatus({ id, status, respostaObservacao });
  };

  const handleSaveScaleOverride = (payload: ScaleOverridePayload) => {
    return saveScaleOverride(payload);
  };

  const handleSwapScaleDays = (payload: ScaleSwapPayload) => {
    return swapScaleDays(payload);
  };

  const handleReplicateScaleDays = (payload: ScaleReplicatePayload) => {
    return replicateScaleDays(payload);
  };

  if (!currentUser && isPublicTVMode) {
    return (
      <Suspense fallback={<ModuleLoading label="Carregando painel TV..." />}>
        <TVPanelViewLazy empresa={empresaDoLogin} appointments={appointments} employees={staff} onExit={() => setIsPublicTVMode(false)} semSessao atualizadoEm={appointmentsAtualizadoEm} />
      </Suspense>
    );
  }

  if (isPublicAutoatendimentoMode) {
    return (
      <Suspense fallback={<ModuleLoading label="Carregando Totem de Autoatendimento..." />}>
        <AutoatendimentoViewLazy onExitToPortal={() => setIsPublicAutoatendimentoMode(false)} />
      </Suspense>
    );
  }

  // Senha provisória: só a tela de troca, antes de qualquer parte do portal
  if (currentUser?.trocarSenha) return <TrocarSenhaView />;

  if (!currentUser) {
    // Sem tela de espera: o clear() do cache na troca de usuário deixaria a consulta presa em 'carregando'
    const empresaLogin = empresaDoLogin;
    // O Painel TV sem login mostra a agenda da empresa padrão da instalação: só no login dela
    const tvDaEmpresa = empresaLogin?.slug === EMPRESA_PADRAO_SLUG;
    return (
      <LoginView
        onLogin={handleLogin}
        empresa={empresaLogin}
        isDarkMode={isDarkMode}
        onToggleTheme={toggleTheme}
        suporte={telaLogin.data?.suporte}
        onOpenTVPanel={tvDaEmpresa ? () => setIsPublicTVMode(true) : undefined}
        onOpenAutoatendimento={!empresaLogin?.totem ? undefined : () => {
          const padrao = empresaLogin.slug === EMPRESA_PADRAO_SLUG;
          // Em produção o totem vive no próprio subdomínio (/<slug> para as outras empresas); sem URL abre aqui mesmo
          const url = getAutoatendimentoUrl();
          if (url) window.location.assign(linkDeAgendamento(empresaLogin.slug));
          else {
            definirEmpresaDoTotem(padrao ? null : empresaLogin.slug);
            setIsPublicAutoatendimentoMode(true);
          }
        }}
        error={loginError}
      />
    );
  }

  // 3. ESTADOS GLOBAIS DE CARREGAMENTO E ERRO
  // Combina os status para garantir que a interface só renderize com tudo pronto
  const isGlobalLoading = loadingEmployees || loadingAppointments || loadingServices || loadingClients || (shouldLoadSupervisorDatasets && (loadingTurnoSwaps || loadingScaleOverrides));
  const criticalErrors = [errorEmployees, errorAppointments, errorServices, errorClients];
  const shouldBlockAppOnError = criticalErrors.every(Boolean);

  if (isGlobalLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-surface">
        <span className="material-symbols-outlined text-6xl text-primary animate-spin mb-4">
          progress_activity
        </span>
        <p className="text-xl font-serif text-on-surface animate-pulse">
          Carregando dados do sistema...
        </p>
      </div>
    );
  }

  if (hasUnauthorizedBootstrapError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-surface p-4">
        <div className="bg-surface-container p-8 rounded-3xl max-w-md text-center shadow-lg border border-outline-variant">
          <span className="material-symbols-outlined text-5xl text-primary mb-4">lock_clock</span>
          <h2 className="text-2xl font-bold text-on-surface mb-2">Sessão expirada</h2>
          <p className="text-on-surface-variant opacity-80">Estamos redirecionando para o login...</p>
        </div>
      </div>
    );
  }

  // Suspensa ou com o teste vencido: não é queda de internet. Diz o motivo e deixa sair para entrar com outra conta
  if (isApiError(appointmentsError) && appointmentsError.code === CODIGO_EMPRESA_SUSPENSA) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-surface p-4">
        <div role="alert" className="bg-surface-container-lowest p-8 rounded-3xl max-w-md text-center shadow-lg border border-outline-variant/30">
          <span className="material-symbols-outlined text-5xl text-primary mb-4" aria-hidden="true">lock_clock</span>
          <h2 className="text-2xl font-bold text-on-surface mb-2">Acesso pausado</h2>
          <p className="text-on-surface-variant mb-6">{appointmentsError.message}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <button onClick={() => window.location.reload()} className="min-h-11 px-6 rounded-xl border border-outline-variant/40 font-bold text-on-surface">Tentar de novo</button>
            <button onClick={() => void handleLogout()} className="min-h-11 px-6 rounded-xl bg-primary text-on-primary font-bold">Sair</button>
          </div>
        </div>
      </div>
    );
  }

  // Modo TV em tela cheia (sem Layout). Antes do bloqueio de erro global: com a API fora a TV mostra o próprio
  // aviso ("Sem conexão: chame a recepção" + hora da última atualização), não o cartão técnico com "Tentar novamente"
  if (activeRoleView === 'tv') {
    return (
      <Suspense fallback={<ModuleLoading label="Carregando painel TV..." />}>
        <TVPanelViewLazy empresa={empresaDoLogin} appointments={appointments} employees={staff} onExit={() => setActiveRoleView(currentUser.role)} semConexao={errorAppointments || errorEmployees} atualizadoEm={appointmentsAtualizadoEm} />
      </Suspense>
    );
  }

  if (shouldBlockAppOnError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-surface p-4">
        <div className="bg-error-container p-8 rounded-3xl max-w-md text-center shadow-lg border border-error">
          <span className="material-symbols-outlined text-5xl text-on-error-container mb-4">cloud_off</span>
          <h2 className="text-2xl font-bold text-on-error-container mb-2">Falha na Conexão</h2>
          <p className="text-on-error-container opacity-80 mb-6">Não foi possível carregar as informações essenciais. Verifique sua conexão com o servidor.</p>
          <button onClick={() => window.location.reload()} className="bg-error text-on-error px-6 py-2 rounded-xl font-bold uppercase tracking-wider transition-colors hover:bg-error-dim">Tentar Novamente</button>
        </div>
      </div>
    );
  }


  // Se a aba de Autoatendimento estiver ativa pelo Supervisor/Recepção
  if (activeRoleView === 'autoatendimento') {
    return (
      <Suspense fallback={<ModuleLoading label="Carregando Totem de Autoatendimento..." />}>
        <AutoatendimentoViewLazy onExitToPortal={() => setActiveRoleView(currentUser.role)} />
      </Suspense>
    );
  }

  return (
    <>
    {semConexao && (
      <div role="status" aria-live="polite" className="sticky top-0 z-[100] bg-amber-500 text-black text-center text-sm font-bold py-1.5 shadow">
        Sem conexão com o servidor. Reconectando… Alterações feitas agora podem não ser salvas.
      </div>
    )}
    {currentUser.role !== 'admin' && (
      <AvisosAusencia avisos={avisosAusencia} onFechar={(id) => setAvisosAusencia((lista) => lista.filter((a) => a.agendamentoId !== id))} />
    )}
    <Layout 
      userName={currentUser.name} 
      userRole={currentUser.role} 
      activeView={activeRoleView} 
      companyName={companyConfig?.nomeEmpresa}
      companyLogo={empresaDoLogin?.logoUrl}
      onViewChange={(view) => {
        if (currentUser.role === 'supervisor') setActiveRoleView(view);
      }} 
      onLogout={handleLogout}
      isDarkMode={isDarkMode}
      toggleTheme={toggleTheme}
      onOpenUpcomingAppointments={currentUser.role === 'supervisor' && activeRoleView === 'supervisor' ? () => setShowUpcomingAppointments(true) : undefined}
      upcomingAppointmentsCount={currentUser.role === 'supervisor' && activeRoleView === 'supervisor' ? upcomingAppointmentsCount : 0}
    >
      {/* Proprietário: aceite dos Termos (se faltar) e "Primeiros passos" da conta de teste */}
      {currentUser.role === 'supervisor' && (
        <Suspense fallback={null}>
          <ContaProprietarioLazy token={token} />
        </Suspense>
      )}
      <Suspense fallback={<ModuleLoading />}>
        {activeRoleView === 'supervisor' && currentUser.role === 'supervisor' ? (
          <SupervisorViewLazy 
            employees={staff}
            todasAsContas={employees}
            appointments={appointments}
            services={services || []}
            clients={clients || []}
            onReassign={handleReassign}
            onAddEmployee={addEmployee}
            onDeleteEmployee={handleDeleteEmployee}
            onEditEmployee={handleEditEmployee}
            onAddService={handleAddService}
            onEditService={handleEditService}
            onDeleteService={deleteService}
            onAddAppointment={addAppointment}
            isAddingAppointment={isAddingAppointment}
            onDeleteAppointment={handleCancel}
            onEditAppointment={handleEditAppointment}
            onAlterarStatus={handleAlterarStatus}
            onEditClient={handleEditClient}
            onDeleteClient={deleteClient}
            onAddBloqueio={addBloqueio}
            onDeleteBloqueio={deleteBloqueio}
            scaleOverrides={scaleOverrides}
            turnoSwapRequests={turnoSwapRequests}
            onUpdateTurnoSwapRequestStatus={handleUpdateTurnoSwapRequestStatus}
            onOpenUpcomingAppointments={() => setShowUpcomingAppointments(true)}
            onSaveScaleOverride={handleSaveScaleOverride}
            onSwapScaleDays={handleSwapScaleDays}
            onReplicateScaleDays={handleReplicateScaleDays}
          />
        ) : (
          <CollaboratorViewLazy 
            currentUser={currentUser}
            employees={staff}
            appointments={appointments}
            services={services || []}
            clients={clients || []}
            onAddAppointment={addAppointment}
            isAddingAppointment={isAddingAppointment}
            onEditAppointment={handleEditAppointment}
            onDeleteAppointment={handleCancel}
            onEditClient={handleEditClient}
            onCompleteAppointment={handleComplete}
            onSubmitTurnoSwapRequest={handleAddTurnoSwapRequest}
            onAlterarStatus={currentUser.role === 'receptionist' ? handleAlterarStatus : undefined}
            onReassignAppointment={currentUser.role === 'receptionist' ? handleReassign : undefined}
          />
        )}
      </Suspense>

      {showUpcomingAppointments && (
        <Suspense fallback={null}>
          <UpcomingAppointmentsModalLazy
            open={showUpcomingAppointments}
            appointments={appointments}
            employees={staff}
            services={services || []}
            onClose={() => setShowUpcomingAppointments(false)}
          />
        </Suspense>
      )}
    </Layout>
    </>
  );
}