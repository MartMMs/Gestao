import { useFuncionamento } from '../../../config/funcionamento';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MENSAGEM_CPF_INVALIDO, MENSAGEM_TELEFONE_INVALIDO, cpfValido, normalizarTexto, telefoneValido } from '@shared/validadores';
import { horarioParaMinutos } from '@shared/agenda';
import { Appointment, Client, Employee, Service, ServiceEligibilityMode } from '../../../types';
import { getDuration } from '../utils/appointmentCore';
import { AppointmentScheduleFields } from '../../../components/AppointmentScheduleFields';
import { ModalFormulario } from '../../../components/ModalFormulario';
import { fichaOculta, formatAnamneseStorage, hasAnamnese, initialAnamnese, parseClientObservation, type AnamneseData } from '../../../utils/anamneseUtils';
import { MENSAGEM_PERGUNTAS_MUDARAM, type ValorResposta } from '@shared/formularioAnamnese';
import { FichaAnamneseModal } from '../../../components/FichaAnamneseModal';
import { FichaNovaModal, usePerguntasDaFicha } from '../../../components/FichaNovaModal';
import { temRespostas } from '@shared/formularioAnamnese';
import { AvisoCliente } from '../../../components/AvisoCliente';
import { AvisoFolgaNaEscala } from './AvisoFolgaNaEscala';
import { SeloAlertaClinico } from '../../../components/FichaFormulario';
import { MENSAGEM_ANAMNESE_OBRIGATORIA } from '@shared/anamnese';
import { useAuth } from '../../../AuthContext';
import { formatPhone, formatCpf, atendeNaAgenda } from '../../../utils/formatters';
import { useFormDraft } from '../../../hooks/useFormDraft';
import { validateAppointmentScheduling } from '../utils/appointmentValidation';
import { isApiError, useCompanyConfig } from '../../../api';

const normalizeSearch = normalizarTexto;

const normalizeEligibilityMode = (mode?: string): ServiceEligibilityMode => {
  if (mode === 'cargo' || mode === 'habilidade' || mode === 'profissional' || mode === 'livre') return mode;
  return 'livre';
};

const normalizeStringList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value
    .map((item) => typeof item === 'string' ? item.trim() : '')
    .filter(Boolean)));
};

// checarHabilidade = false: a regra "por habilidade" não barra (exigência desligada ou só no totem)
const isEmployeeEligibleForService = (employee: Employee, service: Service, checarHabilidade = true): boolean => {
  const mode = normalizeEligibilityMode(service.modoElegibilidade);
  if (mode === 'livre') return true;

  if (mode === 'profissional') {
    const allowedProfessionals = normalizeStringList(service.profissionaisPermitidos);
    if (allowedProfessionals.length === 0) return true;
    const employeeNameNorm = normalizeSearch(employee.name || '');
    return allowedProfessionals.some((item) => item === employee.id || normalizeSearch(item) === employeeNameNorm);
  }

  if (mode === 'cargo') {
    const allowedCargos = normalizeStringList(service.cargosPermitidos).map((cargo) => normalizeSearch(cargo));
    if (allowedCargos.length === 0) return true;
    const employeeCargo = normalizeSearch(employee.cargo || employee.specialty || '');
    return allowedCargos.includes(employeeCargo);
  }

  // Mesma regra do servidor: basta uma das habilidades ativas exigidas (sem nenhuma ativa, não restringe)
  if (!checarHabilidade) return true;
  const exigidas = normalizeStringList(service.habilidadeIds);
  if (exigidas.length === 0) return true;
  const doProfissional = new Set(employee.habilidadeIds || []);
  return exigidas.some((id) => doProfissional.has(id));
};

type BookingDraft = {
  clientMode: 'search' | 'new';
  bookDate: string;
  bookName: string;
  bookPhone: string;
  bookCpf: string;
  bookTime: string;
  bookEmp: string;
  bookService: string[];
  serviceSearchTerm: string;
  bookDetails: string;
  bookClientObservation: string;
  selectedClientId?: string | null;
  anamneseData?: AnamneseData;
  respostasFicha?: Record<string, ValorResposta>;
};

type BookingAppointmentPayload = Omit<Appointment, 'id' | 'status'> & {
  cpf?: string;
  clientId?: string;
  clientObservation?: string;
  // Ficha do formulário configurável preenchida na reserva (gravada pela API na mesma transação)
  respostasFicha?: Record<string, ValorResposta>;
};

export interface BookingModalProps {
  receptionDate: string;
  initialTime: string;
  initialEmpId: string;
  clients: Client[];
  services: Service[];
  employees: Employee[];
  appointments: Appointment[];
  isAddingAppointment?: boolean;
  onClose: () => void;
  onAddAppointment: (appointment: BookingAppointmentPayload) => Promise<boolean | void> | void;
  onEditClient?: (id: string, clientData: Partial<Client>) => Promise<boolean | void> | void;
  setErrorMessage: (msg: string | null) => void;
  setToastMessage: (msg: string | null) => void;
}

export function BookingModal({ receptionDate, initialTime, initialEmpId, clients, services, employees, appointments, isAddingAppointment, onClose, onAddAppointment, setErrorMessage, setToastMessage }: BookingModalProps) {
  const initialDraft = useMemo<BookingDraft>(() => ({
    clientMode: 'search',
    bookDate: receptionDate,
    bookName: '',
    bookPhone: '',
    bookCpf: '',
    bookTime: initialTime,
    bookEmp: initialEmpId,
    bookService: [],
    serviceSearchTerm: '',
    bookDetails: '',
    bookClientObservation: '',
    selectedClientId: null,
    anamneseData: initialAnamnese,
    respostasFicha: {},
  }), [initialEmpId, initialTime, receptionDate]);

  // Rascunho por slot: um formulário abandonado nunca é restaurado em outro horário/profissional
  const { draft, setDraft, clearDraft } = useFormDraft<BookingDraft>(
    `booking-modal-draft:${receptionDate}:${initialTime}:${initialEmpId}`,
    initialDraft,
  );

  const [clientMode, setClientMode] = useState<'search' | 'new'>(() => draft.clientMode || 'search');
  const funcionamento = useFuncionamento();
  const [bookDate, setBookDate] = useState(() => draft.bookDate || receptionDate);
  const [bookName, setBookName] = useState(() => draft.bookName || '');
  const [clientSearchTerm, setClientSearchTerm] = useState('');
  const [isClientSearchOpen, setIsClientSearchOpen] = useState(false);
  const [activeClientIndex, setActiveClientIndex] = useState(-1);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(() => draft.selectedClientId ?? null);
  const [bookPhone, setBookPhone] = useState(() => formatPhone(draft.bookPhone || ''));
  const [bookCpf, setBookCpf] = useState(() => formatCpf(draft.bookCpf || ''));
  const [bookTime, setBookTime] = useState(() => draft.bookTime || initialTime);
  const [bookEmp, setBookEmp] = useState(() => {
    const restoredBookEmp = draft.bookEmp || initialEmpId;
    const isRestoredEmpValid = employees.some((employee) => employee.id === restoredBookEmp && atendeNaAgenda(employee));
    const fallbackEmployeeId = employees.find((employee) => employee.id === initialEmpId && atendeNaAgenda(employee))?.id
      || employees.find((employee) => atendeNaAgenda(employee))?.id
      || '';
    return isRestoredEmpValid ? restoredBookEmp : fallbackEmployeeId;
  });
  const [bookService, setBookService] = useState<string[]>(() => {
    return Array.isArray(draft.bookService)
      ? draft.bookService.filter((serviceName) => services.some((service) => service.nome === serviceName))
      : [];
  });
  const [serviceSearchTerm, setServiceSearchTerm] = useState(() => {
    const restoredServiceSearchTerm = draft.serviceSearchTerm || '';
    const normalizedSearchTerm = normalizeSearch(restoredServiceSearchTerm);
    const hasSearchMatch = !normalizedSearchTerm || services.some((service) => {
      const name = normalizeSearch(service.nome);
      const description = normalizeSearch(service.descricao || '');
      return name.includes(normalizedSearchTerm) || description.includes(normalizedSearchTerm);
    });
    return hasSearchMatch ? restoredServiceSearchTerm : '';
  });
  const [bookDetails, setBookDetails] = useState(() => draft.bookDetails || '');
  const [bookClientObservation, setBookClientObservation] = useState(() => draft.bookClientObservation || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Trava síncrona: o estado só muda na próxima renderização e o clique duplo passava as duas vezes
  const enviandoRef = useRef(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  // A ficha não reabre sozinha ao restaurar o rascunho: as respostas voltam, a janela fica fechada
  const [showAnamnese, setShowAnamnese] = useState(false);
  const [anamneseData, setAnamneseData] = useState<AnamneseData>(() => draft.anamneseData ?? initialAnamnese);
  const [respostasFicha, setRespostasFicha] = useState<Record<string, ValorResposta>>(() => draft.respostasFicha ?? {});
  // Cliente já cadastrado: abre primeiro a visualização da ficha (o formulário vazio parecia ficha apagada)
  const [verFicha, setVerFicha] = useState(false);
  const clientSearchWrapperRef = useRef<HTMLDivElement | null>(null);
  const canShowBookingDetails = clientMode === 'new' || Boolean(selectedClientId);
  const bookingBusy = Boolean(isAddingAppointment || isSubmitting);

  useEffect(() => {
    setDraft({
      clientMode,
      bookDate,
      bookName,
      bookPhone,
      bookCpf,
      bookTime,
      bookEmp,
      bookService,
      serviceSearchTerm,
      bookDetails,
      bookClientObservation,
      selectedClientId,
      anamneseData,
      respostasFicha,
    });
  }, [
    clientMode,
    bookDate,
    bookName,
    bookPhone,
    bookCpf,
    bookTime,
    bookEmp,
    bookService,
    serviceSearchTerm,
    bookDetails,
    bookClientObservation,
    selectedClientId,
    anamneseData,
    respostasFicha,
    setDraft,
  ]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (!clientSearchWrapperRef.current) return;
      const target = event.target as Node | null;
      if (target && !clientSearchWrapperRef.current.contains(target)) {
        setIsClientSearchOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const filteredClients = useMemo(() => {
    const q = normalizeSearch(clientSearchTerm);
    if (q.length < 2) return [];
    const digits = q.replace(/\D/g, '');
    const ranked = clients
      .map(client => {
        const name = normalizeSearch(client.nome);
        const phone = (client.telefone || '').replace(/\D/g, '');
        const cpf = (client.cpf || '').replace(/\D/g, '');
        // Sem dígitos na busca, só o nome conta (''.includes casaria com todo mundo)
        const matches = name.includes(q) || (digits.length > 0 && (phone.includes(digits) || cpf.includes(digits)));
        if (!matches) return null;

        let score = 0;
        if (q) {
          if (cpf === digits) score += 120;
          if (cpf.startsWith(digits) && digits.length > 0) score += 90;
          if (phone === digits) score += 80;
          if (phone.startsWith(digits) && digits.length > 0) score += 60;
          if (name.startsWith(q)) score += 50;
          if (name.includes(q)) score += 30;
          if (client.nome.toLowerCase().includes(clientSearchTerm.trim().toLowerCase())) score += 10;
        }

        return { client, score };
      })
      .filter((entry): entry is { client: Client; score: number } => entry !== null)
      .sort((a, b) => b.score - a.score || a.client.nome.localeCompare(b.client.nome));

    return ranked.slice(0, 8).map(entry => entry.client);
  }, [clientSearchTerm, clients]);

  const filteredServices = useMemo(() => {
    const q = normalizeSearch(serviceSearchTerm);
    if (!q) return services;
    return services.filter(s => {
      const name = normalizeSearch(s.nome);
      const description = normalizeSearch(s.descricao || '');
      return name.includes(q) || description.includes(q);
    });
  }, [serviceSearchTerm, services]);

  const teamEmployees = useMemo(() => employees.filter((employee) => atendeNaAgenda(employee)), [employees]);

  const selectedServiceDefinitions = useMemo(() => {
    if (bookService.length === 0) return [] as Service[];
    return services.filter((service) => bookService.includes(service.nome));
  }, [bookService, services]);

  const exigenciaHabilidades = useCompanyConfig(useAuth().token).data?.exigenciaHabilidades ?? 'sempre';
  const eligibleEmployees = useMemo(() => {
    if (selectedServiceDefinitions.length === 0) return teamEmployees;
    const checar = exigenciaHabilidades === 'sempre';
    return teamEmployees.filter((employee) => selectedServiceDefinitions.every((service) => isEmployeeEligibleForService(employee, service, checar)));
  }, [teamEmployees, selectedServiceDefinitions, exigenciaHabilidades]);
  // Modo "só no totem": quem não tem a habilidade pode ser escolhido aqui, mas vem depois dos habilitados e com aviso
  const semHabilidade = useMemo(() => new Set(exigenciaHabilidades !== 'apenas_totem' ? [] : eligibleEmployees
    .filter((employee) => !selectedServiceDefinitions.every((service) => isEmployeeEligibleForService(employee, service)))
    .map((employee) => employee.id)), [eligibleEmployees, selectedServiceDefinitions, exigenciaHabilidades]);
  const eligibleOrdenados = useMemo(() => semHabilidade.size === 0 ? eligibleEmployees : [
    ...eligibleEmployees.filter((employee) => !semHabilidade.has(employee.id)),
    ...eligibleEmployees.filter((employee) => semHabilidade.has(employee.id)).map((employee) => ({ ...employee, name: `${employee.name} · sem habilidade` })),
  ], [eligibleEmployees, semHabilidade]);

  const selectedEmployeeIsEligible = useMemo(() => {
    if (selectedServiceDefinitions.length === 0) return true;
    return eligibleEmployees.some((employee) => employee.id === bookEmp);
  }, [selectedServiceDefinitions.length, eligibleEmployees, bookEmp]);

  const employeeSelectOptions = useMemo(() => {
    if (selectedServiceDefinitions.length === 0) return teamEmployees;
    if (eligibleEmployees.length === 0) return teamEmployees;
    if (selectedEmployeeIsEligible) return eligibleOrdenados;

    const currentEmployee = teamEmployees.find((employee) => employee.id === bookEmp);
    if (!currentEmployee) return eligibleOrdenados;

    return [{ ...currentEmployee, name: `${currentEmployee.name} (não apto)` }, ...eligibleOrdenados];
  }, [selectedServiceDefinitions.length, teamEmployees, eligibleEmployees, eligibleOrdenados, selectedEmployeeIsEligible, bookEmp]);

  const employeeEligibilityHint = useMemo(() => {
    if (selectedServiceDefinitions.length === 0) {
      return 'Selecione um serviço para destacar profissionais compatíveis.';
    }

    if (eligibleEmployees.length === 0) {
      return 'Nenhum profissional atende aos requisitos dos serviços selecionados.';
    }

    if (!selectedEmployeeIsEligible) {
      return 'Profissional atual não atende aos serviços escolhidos. Escolha um dos sugeridos.';
    }

    return `${eligibleEmployees.length} profissional(is) compatível(is) com os serviços selecionados.`;
  }, [selectedServiceDefinitions.length, eligibleEmployees.length, selectedEmployeeIsEligible]);

  useEffect(() => {
    if (!isClientSearchOpen) {
      setActiveClientIndex(-1);
      return;
    }

    setActiveClientIndex(filteredClients.length > 0 ? 0 : -1);
  }, [filteredClients, isClientSearchOpen]);

  // Ficha: a do cadastro (a API diz se existe, mesmo para quem não vê o conteúdo) ou a preenchida agora
  const { token, currentUser } = useAuth();
  const { semPerguntas } = usePerguntasDaFicha();
  const exigirAnamnese = useCompanyConfig(token).data?.exigirAnamnese === true && !semPerguntas;
  const clienteEscolhido = clientMode === 'search' ? clients.find((c) => c.id === selectedClientId) : undefined;
  const clienteTemFicha = Boolean(clienteEscolhido?.temAnamnese) || hasAnamnese(anamneseData) || temRespostas(respostasFicha);
  const gerenciaAgenda = currentUser?.role === 'receptionist' || currentUser?.role === 'supervisor' || currentUser?.role === 'admin';
  // Quem grava a ficha: cliente novo, quem tem acesso à saúde, ou a recepção no balcão (sem ver o histórico anterior)
  const podeEditarFicha = !clienteEscolhido || clienteEscolhido.acessoSaude === true || gerenciaAgenda || (exigirAnamnese && !clienteEscolhido.temAnamnese);
  // Uma regra para o botão dos detalhes: com ficha (ou sem poder preencher) mostra a ficha; senão abre o formulário
  const mostraFicha = Boolean(clienteEscolhido) && (clienteTemFicha || !podeEditarFicha);
  const rotuloFicha = mostraFicha ? 'Ver Ficha do Cliente' : exigirAnamnese && !clienteTemFicha ? '+ Ficha do Cliente (obrigatória)' : '+ Ficha do Cliente';

  const limparDadosClienteSelecionado = () => {
    setSelectedClientId(null);
    setBookName('');
    setBookPhone('');
    setBookCpf('');
    setBookClientObservation('');
    setAnamneseData(initialAnamnese);
    setRespostasFicha({});
  };

  const selectClient = (client: Client) => {
    const parsed = parseClientObservation(client.observacao);
    // CPF só do próprio cadastro: buscar por nome no histórico misturava homônimos
    const finalCpf = client.cpf || '';

    // Ficha preenchida é da pessoa de antes (novo cliente ou homônimo): nunca vai junto para outro cadastro
    if (client.id !== selectedClientId && temRespostas(respostasFicha)) {
      setRespostasFicha({});
      setToastMessage('A ficha preenchida foi descartada: preencha de novo para este cliente.');
    }
    setSelectedClientId(client.id);
    setBookName(client.nome);
    setBookPhone(formatPhone(client.telefone || ''));
    setBookCpf(formatCpf(finalCpf));
    setBookClientObservation(parsed.note);
    setAnamneseData(parsed.anamData);
    setClientSearchTerm(`${client.nome}${client.cpf ? ` - ${client.cpf}` : ''}`);
    setIsClientSearchOpen(false);
    setActiveClientIndex(-1);
  };

  const handleClientSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Esc fecha primeiro a lista (ou o aviso "Nenhum cliente encontrado") que estiver na tela; sem nada aberto,
    // o Esc segue para o modal (useModal ignora o evento só quando ele foi consumido aqui)
    if (e.key === 'Escape') {
      const listaVisivel = isClientSearchOpen && (filteredClients.length > 0 || clientSearchTerm.trim().length >= 2);
      if (listaVisivel) {
        e.preventDefault();
        setIsClientSearchOpen(false);
      }
      return;
    }

    if (!isClientSearchOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setIsClientSearchOpen(true);
      return;
    }

    if (filteredClients.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveClientIndex((prev) => (prev < 0 ? 0 : (prev + 1) % filteredClients.length));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveClientIndex((prev) => (prev <= 0 ? filteredClients.length - 1 : prev - 1));
      return;
    }

    if (e.key === 'Enter' && isClientSearchOpen && activeClientIndex >= 0) {
      e.preventDefault();
      selectClient(filteredClients[activeClientIndex]);
    }
  };

  const switchClientMode = (mode: 'search' | 'new') => {
    setClientMode(mode);
    setConflictMessage(null);
    if (mode === 'new') {
      if (selectedClientId) {
        limparDadosClienteSelecionado();
      } else {
        setBookClientObservation('');
        setAnamneseData(initialAnamnese);
        setRespostasFicha({});
      }
      setClientSearchTerm('');
      setIsClientSearchOpen(false);
      return;
    }

    const seededSearch = bookName.trim();
    if (!selectedClientId && seededSearch.length >= 2) {
      setClientSearchTerm(seededSearch);
      setIsClientSearchOpen(true);
    }
  };

  const handleQuickBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bookingBusy || enviandoRef.current) return;
    setConflictMessage(null);
    if (clientMode === 'search' && !selectedClientId) {
      setErrorMessage('Selecione um cliente na busca para continuar.');
      return;
    }
    if (!bookName.trim()) {
      setErrorMessage('Informe o nome do cliente.'); return;
    }
    if (bookService.length === 0) {
      setErrorMessage('Por favor, selecione pelo menos um serviço.'); return;
    }

    if (!selectedEmployeeIsEligible) {
      setErrorMessage('O profissional selecionado não atende aos requisitos dos serviços escolhidos. Selecione um profissional compatível.');
      return;
    }

    const scheduleValidationError = validateAppointmentScheduling({
      date: bookDate,
      time: bookTime,
      employeeId: bookEmp,
      serviceNames: bookService,
      appointments,
      services,
      funcionamento,
    });

    if (scheduleValidationError) {
      setErrorMessage(scheduleValidationError);
      return;
    }

    const startMinutes = horarioParaMinutos(bookTime);
    const durationMinutes = getDuration(bookService, services);

    const selectedEmployee = employees.find((emp) => emp.id === bookEmp);
    const overlapBlock = (selectedEmployee?.bloqueios || [])
      .filter((block) => block.data === bookDate)
      .find((block) => {
        const blockStart = horarioParaMinutos(block.horaInicio);
        const blockEnd = horarioParaMinutos(block.horaFim);
        return startMinutes < blockEnd && startMinutes + durationMinutes > blockStart;
      });

    if (overlapBlock) {
      setErrorMessage(`Profissional indisponível no período: ${overlapBlock.motivo}.`);
      return;
    }

    // Telefone e CPF primeiro: não faz a pessoa preencher a ficha para só depois saber que o telefone está errado
    // (cliente escolhido na busca pode vir com os dados mascarados: quem valida é o servidor)
    if (clientMode !== 'search') {
      if (bookPhone && !telefoneValido(bookPhone)) { setErrorMessage(MENSAGEM_TELEFONE_INVALIDO); return; }
      if (bookCpf && !cpfValido(bookCpf)) { setErrorMessage(MENSAGEM_CPF_INVALIDO); return; }
    }

    if (exigirAnamnese && !clienteTemFicha) {
      setErrorMessage(MENSAGEM_ANAMNESE_OBRIGATORIA);
      setShowAnamnese(true);
      return;
    }

    const finalDetails = bookDetails;
    const payloadObservation = formatAnamneseStorage(bookClientObservation, anamneseData);

    // Só reaproveita o cliente escolhido na busca; nomes iguais podem ser pessoas diferentes.
    // O backend atualiza os dados do cliente na mesma transação do agendamento (tudo ou nada).
    const selectedClient = clientMode === 'search'
      ? clients.find(c => c.id === selectedClientId)
      : undefined;

    enviandoRef.current = true;
    setIsSubmitting(true);
    try {
      const success = await onAddAppointment({
        clientName: bookName, contact: bookPhone || 'Não informado', date: bookDate, time: bookTime, guests: 1, specialNeeds: [],
        observation: finalDetails,
        assignedEmployeeId: bookEmp,
        services: bookService,
        cpf: bookCpf,
        clientId: selectedClient?.id,
        clientObservation: payloadObservation,
        ...(temRespostas(respostasFicha) ? { respostasFicha } : {}),
      });

      if (success !== false) {
        clearDraft();
        onClose();
        setToastMessage(bookEmp === currentUser?.id ? 'Agendamento salvo na sua agenda!' : `Agendamento salvo na agenda de ${selectedEmployee?.name.split(' ')[0] ?? 'profissional'}!`);
      }
    } catch (error) {
      // Perguntas da ficha mudaram (409 da ficha, não da agenda): o aviso vai para a ficha, não para "horário indisponível"
      if (isApiError(error) && error.message === MENSAGEM_PERGUNTAS_MUDARAM) {
        setErrorMessage(error.message);
        setShowAnamnese(true);
        return;
      }
      if (isApiError(error) && error.status === 409) {
        setConflictMessage(error.message || 'Conflito de horário detectado. Atualize a agenda e tente outro intervalo.');
        return;
      }

      if (isApiError(error) && error.status === 400) {
        setErrorMessage(error.message);
        return;
      }

      setErrorMessage(error instanceof Error ? error.message : 'Não foi possível salvar o agendamento.');
    } finally {
      enviandoRef.current = false;
      setIsSubmitting(false);
    }
  };

  const hasUnsavedChanges = Boolean(
    bookName.trim() || bookPhone || bookCpf || bookService.length > 0 || bookDetails.trim()
    || bookClientObservation.trim() || selectedClientId || JSON.stringify(anamneseData) !== JSON.stringify(initialAnamnese) || temRespostas(respostasFicha),
  );

  // Fechar de propósito descarta o rascunho; ele só sobrevive a recarregar a página ou à sessão expirar
  const handleClose = () => {
    clearDraft();
    onClose();
  };

  return (
    <>
      <ModalFormulario
        title="Novo Agendamento"
        onClose={handleClose}
        hasUnsavedChanges={hasUnsavedChanges}
        onSubmit={handleQuickBook}
        submitLabel="Confirmar Agendamento"
        submitDisabled={bookingBusy}
        isSubmitting={bookingBusy}
        submittingLabel="Salvando..."
        showSubmitButton={canShowBookingDetails}
        alertBanner={conflictMessage ? (
          <div className="mb-4 rounded-2xl border border-error/30 bg-error/10 p-3 text-xs text-on-surface">
            <div className="flex items-start gap-2">
              <span className="material-symbols-outlined text-[16px] text-error mt-0.5">event_busy</span>
              <div>
                <p className="font-bold text-error uppercase tracking-[0.12em] text-[11px]">Horário indisponível</p>
                <p className="text-on-surface-variant mt-1">{conflictMessage}</p>
                <p className="text-on-surface-variant mt-1">Dica: escolha outro horário ou atualize o colaborador para confirmar os slots livres.</p>
              </div>
            </div>
          </div>
        ) : undefined}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] font-bold uppercase tracking-[0.15em] text-on-surface-variant">Modo do cliente</span>
          <div className="inline-flex rounded-xl bg-surface-container p-1 border border-outline-variant/20">
            <button
              type="button"
              onClick={() => switchClientMode('search')}
              className={`px-3 py-2 rounded-lg text-[11px] sm:text-xs font-bold uppercase tracking-widest transition-colors ${clientMode === 'search' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-primary'}`}
            >
              Buscar Cliente
            </button>
            <button
              type="button"
              onClick={() => switchClientMode('new')}
              className={`px-3 py-2 rounded-lg text-[11px] sm:text-xs font-bold uppercase tracking-widest transition-colors ${clientMode === 'new' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-primary'}`}
            >
              Novo Cliente
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {clientMode === 'search' && (
            <div ref={clientSearchWrapperRef}>
              <label htmlFor="reserva-1" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">Buscar Cliente</label>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">search</span>
                <input id="reserva-1"
                  type="text"
                  value={clientSearchTerm}
                  onFocus={() => setIsClientSearchOpen(true)}
                  onKeyDown={handleClientSearchKeyDown}
                  onChange={e => {
                    setConflictMessage(null);
                    setClientSearchTerm(e.target.value);
                    if (selectedClientId) limparDadosClienteSelecionado();
                    setIsClientSearchOpen(true);
                  }}
                  className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl pl-10 p-3 pr-24 focus:ring-1 focus:ring-primary text-sm"
                  placeholder="Digite nome, telefone ou CPF"
                  autoComplete="off"
                />
                {clientSearchTerm && (
                  <button
                    type="button"
                    onClick={() => {
                      setClientSearchTerm('');
                      limparDadosClienteSelecionado();
                      setIsClientSearchOpen(false);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] uppercase font-bold tracking-widest text-on-surface-variant hover:text-primary"
                  >
                    Limpar
                  </button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-on-surface-variant">Digite pelo menos 2 caracteres para buscar.</p>
              {isClientSearchOpen && filteredClients.length > 0 && (
                <div className="mt-2 max-h-44 overflow-y-auto rounded-xl border border-outline-variant/20 bg-surface-container-low custom-scrollbar shadow-sm">
                  {filteredClients.map((c, index) => (
                    <button
                      key={c.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectClient(c);
                      }}
                      className={`w-full text-left px-3 py-2 transition-colors border-b last:border-b-0 border-outline-variant/10 ${(selectedClientId === c.id || index === activeClientIndex) ? 'bg-primary/10' : 'hover:bg-primary/10'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-on-surface truncate">{c.nome}{c.codigo ? <span className="ml-1 font-mono text-on-surface-variant">#{c.codigo}</span> : null}<AvisoCliente semFicha={c.temAnamnese === false} /></p>
                        {selectedClientId === c.id && (
                          <span className="text-[11px] font-bold uppercase tracking-widest text-primary bg-primary/10 px-2 py-0.5 rounded-full">Selecionado</span>
                        )}
                      </div>
                      <p className="text-[11px] text-on-surface-variant mt-0.5 truncate">
                        {c.telefone ? formatPhone(c.telefone) : 'Sem telefone'}{c.cpf ? ` · CPF ${formatCpf(c.cpf)}` : ''}
                      </p>
                    </button>
                  ))}
                </div>
              )}
              {isClientSearchOpen && clientSearchTerm.trim().length >= 2 && filteredClients.length === 0 && (
                <div className="mt-2 rounded-xl border border-outline-variant/20 bg-surface-container-low p-3">
                  <p className="text-xs text-on-surface-variant">Nenhum cliente encontrado para essa busca.</p>
                </div>
              )}
            </div>
          )}
          {clientMode === 'new' ? (
            <div>
              <label htmlFor="reserva-2" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">Nome do Cliente</label>
              <input id="reserva-2"
                required
                type="text"
                value={bookName}
                onChange={e => setBookName(e.target.value)}
                className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 focus:ring-1 focus:ring-primary text-sm"
                placeholder="Nome completo"
              />
              {/* Linha reservada desde o início: os avisos aparecem sem empurrar os campos de baixo */}
              <p className="mt-1 min-h-[28px] [&>span]:ml-0 [&>span]:flex-nowrap">{bookName.trim() && <AvisoCliente naoCadastrado semFicha={!hasAnamnese(anamneseData) && !temRespostas(respostasFicha)} />}</p>
            </div>
          ) : (
            <div className="rounded-xl border border-outline-variant/20 bg-surface-container-low p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant">Cliente Selecionado</p>
                <p className="text-sm font-bold text-on-surface break-words">{bookName || 'Nenhum cliente selecionado'}{selectedClientId && <AvisoCliente semFicha={!clienteTemFicha} />} <SeloAlertaClinico alertas={clienteEscolhido?.alertasClinicos} /></p>
              </div>
              {clienteEscolhido && (
                <button type="button" onClick={() => setVerFicha(true)} className="text-[11px] text-primary font-bold uppercase tracking-widest hover:underline whitespace-nowrap">
                  Ver ficha
                </button>
              )}
            </div>
          )}
          {canShowBookingDetails && (
            <>
              <div>
                <label htmlFor="reserva-3" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">Telefone</label>
                <input id="reserva-3" type="text" value={bookPhone} onChange={e => setBookPhone(formatPhone(e.target.value))} maxLength={15} className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 focus:ring-1 focus:ring-primary text-sm" placeholder="(00) 00000-0000" />
              </div>
              <div>
                <label htmlFor="reserva-4" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">CPF</label>
                <input id="reserva-4" type="text" value={bookCpf} onChange={e => setBookCpf(formatCpf(e.target.value))} maxLength={14} className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 focus:ring-1 focus:ring-primary text-sm" placeholder="000.000.000-00" />
              </div>
            </>
          )}
        </div>
        {!canShowBookingDetails && clientMode === 'search' && (
          <div className="rounded-xl border border-outline-variant/20 bg-surface-container-low p-3">
            <p className="text-xs text-on-surface-variant">Selecione um cliente para liberar os demais campos de agendamento.</p>
          </div>
        )}
        {canShowBookingDetails && (
          <AppointmentScheduleFields
            date={bookDate}
            time={bookTime}
            employeeId={bookEmp}
            selectedServices={bookService}
            details={bookDetails}
            employees={employeeSelectOptions}
            services={filteredServices}
            employeeHelperText={employeeEligibilityHint}
            onDateChange={(value) => {
              setConflictMessage(null);
              setBookDate(value);
            }}
            onTimeChange={(value) => {
              setConflictMessage(null);
              setBookTime(value);
            }}
            onEmployeeChange={(value) => {
              setConflictMessage(null);
              setBookEmp(value);
            }}
            onToggleService={(serviceName) => {
              setConflictMessage(null);
              setBookService(prev => prev.includes(serviceName) ? prev.filter(item => item !== serviceName) : [...prev, serviceName]);
            }}
            onDetailsChange={setBookDetails}
            showServiceSearch={true}
            serviceSearchTerm={serviceSearchTerm}
            onServiceSearchTermChange={setServiceSearchTerm}
            detailsLabel="Observações"
            detailsPlaceholder="Ex: Preferências do cliente..."
            detailsAction={(
              <button type="button" onClick={() => (mostraFicha || clienteEscolhido?.acessoSaude ? setVerFicha(true) : setShowAnamnese(true))} className={`text-[11px] font-bold uppercase tracking-widest px-2 py-1 rounded transition-colors ${exigirAnamnese && !clienteTemFicha ? 'bg-error/10 text-error hover:bg-error/20' : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'}`}>
                {rotuloFicha}
              </button>
            )}
          />
        )}
        {canShowBookingDetails && bookEmp && <AvisoFolgaNaEscala colaboradorId={bookEmp} data={bookDate} />}
        {canShowBookingDetails && semHabilidade.has(bookEmp) && (
          <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-on-surface">
            Este profissional não tem a habilidade exigida pelo serviço. A agenda permite (exigência só no totem), mas confira antes de confirmar.
          </p>
        )}
      </ModalFormulario>
      {verFicha && clienteEscolhido && (
        <FichaAnamneseModal
          nome={clienteEscolhido.nome}
          // Estado atual do formulário: a ficha do cadastro (carregada em selectClient) com o que foi alterado agora
          observacao={formatAnamneseStorage(bookClientObservation, anamneseData)}
          restrita={fichaOculta(clienteEscolhido) && !hasAnamnese(anamneseData)}
          exigirAnamnese={exigirAnamnese}
          clienteId={clienteEscolhido.acessoSaude ? clienteEscolhido.id : null}
          podeEditarFormulario={clienteEscolhido.acessoSaude === true}
          onEditar={podeEditarFicha ? () => { setVerFicha(false); setShowAnamnese(true); } : undefined}
          onClose={() => setVerFicha(false)}
        />
      )}

      {showAnamnese && (
        <FichaNovaModal nome={bookName} valoresIniciais={respostasFicha} onConfirmar={setRespostasFicha} onClose={() => setShowAnamnese(false)} />
      )}

    </>
  );
}