import { formatarDataBR } from '@shared/datasBR';
import { horasDaGrade, useFuncionamento } from '../config/funcionamento';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { funcionamentoNaData, horarioParaMinutos, instanteNoFuso, INTERVALO_AGENDAMENTO_MIN, minutoDentroDoBloqueio, validarHorarioAgendamento } from '@shared/agenda';
import { useToast } from '../hooks/useToast';
import { useModal } from '../hooks/useModal';
import { Employee, Appointment, Service, Client } from '../types';
import { estaSemBaixa, getBrazilCurrentMinuteOfDay, getBrazilCurrentTimeString, getLocalTodayString, getDuration, resumoDoProfissional, matchesAppointmentSearch } from '../features/appointments/utils/appointmentCore';
import { SCHEDULE_CONFIG } from '../config/scheduleConfig';
import { SupervisorClientesTab } from '../features/clients/components';
import { motion } from 'motion/react';
import { BookingModal, EditAppointmentModal, DeleteAppointmentModal } from '../features/appointments/components';
import { ConfirmDialog } from './ConfirmDialog';
import { UpcomingAppointmentsModal } from './UpcomingAppointmentsModal';
import { useScheduleModals } from '../features/appointments/hooks';
import { ScheduleRulerGrid } from './ScheduleRulerGrid';
import { type TrocaTurnoPayload } from './SolicitarTroca';
import { SupervisorEscalaTab } from '../features/scale/components';
import { MinhaEscalaModal } from '../features/scale/components/MinhaEscalaModal';

const { HOUR_HEIGHT, MINUTE_HEIGHT, CURRENT_TIME_LINE } = SCHEDULE_CONFIG;

interface CollaboratorViewProps {
  currentUser: Employee;
  employees: Employee[];
  appointments: Appointment[];
  services: Service[];
  clients: Client[];
  onCompleteAppointment: (id: string) => Promise<unknown> | void;
  onAddAppointment: (appointment: Omit<Appointment, 'id' | 'status'>) => Promise<boolean | void> | void;
  isAddingAppointment?: boolean;
  onEditAppointment?: (id: string, appointment: Partial<Appointment>) => Promise<boolean | void> | void;
  onDeleteAppointment?: (id: string, version?: string) => Promise<boolean | void> | void;
  onEditClient?: (id: string, clientData: Partial<Client>) => Promise<boolean | void> | void;
  onSubmitTurnoSwapRequest?: (payload: TrocaTurnoPayload) => Promise<boolean | void> | boolean | void;
  /** Recepção: com estes dois, a aba Agenda mostra a agenda da casa (todos os profissionais) */
  onAlterarStatus?: (appointment: Appointment, status: 'completed' | 'no_show' | 'scheduled') => Promise<unknown>;
  onReassignAppointment?: (appointmentId: string, newEmployeeId: string, version?: string) => Promise<unknown> | void;
}

export function CollaboratorView({
  currentUser,
  employees,
  appointments,
  services,
  clients,
  onCompleteAppointment,
  onAddAppointment,
  isAddingAppointment,
  onEditAppointment,
  onDeleteAppointment,
  onEditClient,
  onAlterarStatus,
  onReassignAppointment,
}: CollaboratorViewProps) {
  // Recepção trabalha na agenda da casa: decidido pelo papel, não pelos callbacks que o App passa
  const agendaDaCasa = currentUser.role === 'receptionist';
  const funcionamento = useFuncionamento();
  const [receptionDate, setReceptionDate] = useState(getLocalTodayString());
  const intervalosDoDia = useMemo(() => appointments
    .filter((a) => a.date === receptionDate && a.status !== 'cancelled')
    .map((a): [number, number] => { const i = horarioParaMinutos(a.time); return [i, i + getDuration(a.services, services)]; }),
  [appointments, receptionDate, services]);
  const { horaInicioGrade, horaFimGrade } = horasDaGrade(funcionamentoNaData(funcionamento, receptionDate), intervalosDoDia);
  const { toastMessage, setToastMessage } = useToast();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [currentMinute, setCurrentMinute] = useState(new Date());
  const [scheduleSearchTerm, setScheduleSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<'agenda' | 'clientes'>('agenda');
  const [showUpcomingAppointments, setShowUpcomingAppointments] = useState(false);
  const [showMinhaEscala, setShowMinhaEscala] = useState(false);
  const {
    state: {
      showNewBookingModal,
      editingAppointment,
      appointmentToDelete,
      initialBookTime,
      initialBookEmp,
    },
    openBookingModal,
    closeBookingModal,
    openEditAppointmentModal,
    closeEditAppointmentModal,
    openDeleteAppointmentModal,
    closeDeleteAppointmentModal,
  } = useScheduleModals({ defaultEmployeeId: currentUser.id });

  useEffect(() => {
    const interval = setInterval(() => setCurrentMinute(new Date()), 60000); // Update every minute
    return () => clearInterval(interval);
  }, []);

  // Filtra para mostrar apenas os agendamentos do colaborador logado
  const myAppointments = useMemo(() => 
    appointments.filter(a => a.assignedEmployeeId === currentUser.id), 
    [appointments, currentUser.id]
  );

  // Filtra os agendamentos para a data selecionada
  const appointmentsForSelectedDate = useMemo(() => 
    myAppointments.filter(a => a.date === receptionDate), 
    [myAppointments, receptionDate]
  );

  const filteredAppointmentsForSelectedDate = useMemo(() => {
    return appointmentsForSelectedDate.filter(app => matchesAppointmentSearch(app, scheduleSearchTerm));
  }, [appointmentsForSelectedDate, scheduleSearchTerm]);

  const myBlockers = useMemo(() => 
    (currentUser.bloqueios || []).filter(b => b.data === receptionDate),
    [currentUser.bloqueios, receptionDate]
  );

  // Calcula as estatísticas pessoais
  const { completedCount, nextClient, temAtendimentoHoje } = useMemo(() => {
    const todayStr = getLocalTodayString();
    const doDia = myAppointments.filter(a => a.date === todayStr && a.status !== 'cancelled');
    const { concluidosNoMes, proximo } = resumoDoProfissional(myAppointments, todayStr, getBrazilCurrentTimeString());

    return {
      completedCount: concluidosNoMes,
      nextClient: proximo,
      temAtendimentoHoje: doDia.length > 0,
    };
  }, [myAppointments, currentMinute]);

  const [completingId, setCompletingId] = useState<string | null>(null);

  // Concluir entra no faturamento e só a supervisão reabre: sempre com confirmação, como na agenda da recepção
  const [aConcluir, setAConcluir] = useState<Appointment | null>(null);
  const confirmarConclusao = async () => {
    if (!aConcluir || completingId) return;
    setCompletingId(aConcluir.id);
    try {
      await onCompleteAppointment(aConcluir.id);
      setToastMessage('Atendimento concluído com sucesso!');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Não foi possível concluir o atendimento.');
    } finally {
      setAConcluir(null);
      setCompletingId(null);
    }
  };
  // Mudou (outra pessoa, tempo real) com a confirmação aberta: ela fecha, em vez de concluir algo que já não está na tela
  useEffect(() => {
    if (!aConcluir || completingId) return;
    if (myAppointments.find((a) => a.id === aConcluir.id)?.version === aConcluir.version) return;
    setAConcluir(null);
    setErrorMessage('Este atendimento mudou enquanto a confirmação estava aberta. Confira a agenda e tente de novo.');
  }, [myAppointments, aConcluir, completingId]);

  const handleGridClick = useCallback((e: React.MouseEvent<HTMLDivElement>, empId: string) => {
    if (e.target !== e.currentTarget) return; // ignore clicks on events
    const totalMinutes = e.nativeEvent.offsetY / MINUTE_HEIGHT;
    const hours = Math.floor(totalMinutes / 60) + horaInicioGrade;
    const minutes = Math.floor(totalMinutes % 60);
    const roundedMinutes = Math.round(minutes / 15) * 15;
    let finalHours = hours; let finalMins = roundedMinutes;
    if (finalMins === 60) { finalHours += 1; finalMins = 0; }

    const horario = `${finalHours.toString().padStart(2, '0')}:${finalMins.toString().padStart(2, '0')}`;
    // Dia fechado, antes da abertura ou depois do último horário: avisa já no clique
    const foraDoHorario = validarHorarioAgendamento(receptionDate, horario, INTERVALO_AGENDAMENTO_MIN, { funcionamento });
    if (foraDoHorario) {
      setErrorMessage(foraDoHorario);
      return;
    }

    const clickedMinutes = finalHours * 60 + finalMins;
    const blockingReason = (currentUser.bloqueios || []).find(
      (bloq) => bloq.data === receptionDate && minutoDentroDoBloqueio(clickedMinutes, bloq),
    );

    if (blockingReason) {
      setErrorMessage(`Horário bloqueado: ${blockingReason.motivo}.`);
      return;
    }

    openBookingModal(horario, empId);
  }, [currentUser.bloqueios, openBookingModal, receptionDate, horaInicioGrade, funcionamento, setErrorMessage]);

  const handleEditAppointmentClick = useCallback((app: Appointment) => openEditAppointmentModal(app), [openEditAppointmentModal]);

  const handleDeleteAppointmentClick = useCallback((id: string) => openDeleteAppointmentModal(id), [openDeleteAppointmentModal]);

  // Lógica de renderização da linha do tempo (simplificada da SupervisorView)
  const todayStr = getLocalTodayString();
  const isTodayView = receptionDate === todayStr;
  const currentMinuteTop = isTodayView ? (getBrazilCurrentMinuteOfDay() - horaInicioGrade * 60) * MINUTE_HEIGHT : -100;
  const timelineHeight = (horaFimGrade - horaInicioGrade + 1) * HOUR_HEIGHT;

  useModal(!!errorMessage, () => setErrorMessage(null));

  return (
    <div className={`w-full ${agendaDaCasa ? 'max-w-6xl' : 'max-w-4xl'} mx-auto`}>
      <div className="mb-12">
        <h1 className="text-3xl sm:text-4xl font-headline text-primary mb-2">
          {agendaDaCasa ? 'Portal da Recepção' : 'Portal do Colaborador'}
        </h1>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-on-surface-variant font-body">Bem-vindo(a), {currentUser.name.split(' ')[0]}. {agendaDaCasa ? 'Acompanhe a agenda da casa e os clientes.' : 'Acompanhe sua agenda e seus clientes.'}</p>
          <button type="button" onClick={() => setShowMinhaEscala(true)} className="bg-surface-container-low text-on-surface px-3 py-2 rounded-xl text-[11px] sm:text-xs font-bold uppercase tracking-widest shadow-sm hover:bg-surface-container-high border border-outline-variant/20 flex items-center gap-1 whitespace-nowrap">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">calendar_month</span> Ver minha escala
          </button>
        </div>
      </div>

      <div className="flex bg-surface-container-low p-1 rounded-full border border-outline-variant/20 overflow-x-auto max-w-full mb-8">
        <button
          onClick={() => setActiveTab('agenda')}
          className={`px-6 py-2 rounded-full text-xs font-bold tracking-wide uppercase whitespace-nowrap transition-all ${activeTab === 'agenda' ? 'bg-primary text-on-primary shadow-md' : 'text-on-surface-variant hover:text-primary'}`}
        >
          Agenda
        </button>
        <button
          onClick={() => setActiveTab('clientes')}
          className={`px-6 py-2 rounded-full text-xs font-bold tracking-wide uppercase whitespace-nowrap transition-all ${activeTab === 'clientes' ? 'bg-primary text-on-primary shadow-md' : 'text-on-surface-variant hover:text-primary'}`}
        >
          Clientes
        </button>
      </div>

      {/* Agenda pessoal (profissional); a recepção usa a agenda da casa logo abaixo */}
      {!agendaDaCasa && (<>
      {/* Cards de Estatísticas */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className={`grid grid-cols-2 gap-3 sm:gap-6 mb-8 ${activeTab === 'agenda' ? '' : 'hidden'}`}>
        <div className="bg-surface-container-lowest p-6 rounded-3xl border border-outline-variant/10 shadow-sm">
          <p className="text-[11px] font-bold text-on-surface-variant uppercase tracking-widest mb-2">Concluídos (no mês)</p>
          <p className="text-4xl font-headline text-primary">{completedCount}</p>
        </div>
        <div className="bg-surface-container-lowest p-6 rounded-3xl border border-outline-variant/10 shadow-sm">
          <p className="text-[11px] font-bold text-on-surface-variant uppercase tracking-widest mb-2">Próximo Cliente (Hoje)</p>
          {nextClient ? (
            <div className="flex items-center gap-3 mt-1">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-primary leading-tight truncate">{nextClient.clientName}</p>
                <p className="text-xs text-on-surface-variant font-medium">{nextClient.time}</p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-on-surface-variant italic mt-2">{temAtendimentoHoje ? 'Sem mais horários hoje.' : 'Nenhum atendimento agendado para hoje.'}</p>
          )}
        </div>
      </motion.div>

      {/* Visualização da Agenda */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className={`bg-surface-container-lowest p-6 lg:p-8 rounded-3xl border border-outline-variant/10 shadow-sm overflow-hidden flex flex-col ${activeTab === 'agenda' ? '' : 'hidden'}`}>
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end mb-6 gap-4 shrink-0">
          <div className="w-full lg:w-auto">
            <h3 className="text-xl sm:text-2xl font-headline text-primary leading-tight">Minha Agenda</h3>
            <p className="text-xs sm:text-sm text-on-surface-variant leading-tight mt-1">Dia em foco: {formatarDataBR(receptionDate)}</p>
            <div className="relative w-full lg:w-80 mt-3">
              <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">search</span>
              <input autoComplete="off"
                type="text"
                value={scheduleSearchTerm}
                onChange={e => setScheduleSearchTerm(e.target.value)}
                aria-label="Buscar na minha agenda"
                placeholder="Buscar cliente ou serviço..."
                className="w-full pl-10 pr-4 py-2 bg-surface-container-low border border-outline-variant/30 text-sm rounded-xl focus:ring-1 focus:ring-primary text-on-surface"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <input 
              type="date" 
              aria-label="Dia da agenda"
              value={receptionDate} 
              onChange={e => setReceptionDate(e.target.value)}
              className="w-full sm:w-auto bg-surface-container-low border border-outline-variant/30 text-sm rounded-xl focus:ring-1 focus:ring-primary text-on-surface px-4 py-2 cursor-pointer"
            />
            <button onClick={() => openBookingModal('', currentUser.id)} className="bg-primary text-on-primary px-3 py-2 rounded-xl text-[11px] sm:text-xs font-bold uppercase tracking-widest transition-all shadow-sm hover:bg-primary-dim flex items-center gap-1 whitespace-nowrap">
              <span className="material-symbols-outlined text-[18px]">add</span> Agendar
            </button>
            <button onClick={() => setShowUpcomingAppointments(true)} className="bg-secondary-container text-on-secondary-container px-3 py-2 rounded-xl text-[11px] sm:text-xs font-bold uppercase tracking-widest transition-all shadow-sm hover:bg-secondary/20 flex items-center gap-1 whitespace-nowrap">
              <span className="material-symbols-outlined text-[18px]">event_note</span> Próximos
            </button>
          </div>
        </div>

        <div className="flex-1 bg-surface-container-lowest border border-outline-variant/20 rounded-2xl overflow-hidden flex flex-col shadow-sm h-[70vh]">
          {/* Cabeçalho da Coluna */}
          <div className="flex border-b border-outline-variant/20 bg-surface-container-lowest/95 backdrop-blur z-20 shrink-0">
            <div className="w-14 shrink-0 border-r border-outline-variant/10"></div> {/* Espaço para a timeline */}
            <div className="flex-1 p-2 text-center">
              <img src={currentUser.avatar} alt={currentUser.name} className="w-9 h-9 mx-auto rounded-full border-2 border-surface-container shadow-sm object-cover" />
              <h4 className="font-bold text-on-surface text-xs mt-1 truncate">{currentUser.name.split(' ')[0]}</h4>
            </div>
          </div>

          {/* Corpo da Agenda */}
          <div className="flex flex-1 overflow-y-auto relative custom-scrollbar">
            <ScheduleRulerGrid
              startHour={horaInicioGrade}
              endHour={horaFimGrade}
              hourHeight={HOUR_HEIGHT}
              hourColumnClassName="w-14 shrink-0 bg-surface-container-lowest/95 backdrop-blur border-r border-outline-variant/20 sticky left-0 z-10 flex flex-col"
              labelClassName="absolute top-1 right-2 text-[11px] font-bold text-on-surface-variant bg-surface-container-lowest px-1 leading-none"
            />

            {/* Coluna de Agendamentos */}
            <div className="relative flex-1 z-10" onClick={(e) => handleGridClick(e, currentUser.id)} style={{ height: timelineHeight }}>

              {/* Bloqueios */}
              {myBlockers.map(bloq => {
                // Recortado à grade: folga (00:00–23:59) não sai da coluna
                const top = Math.max(0, (horarioParaMinutos(bloq.horaInicio) - horaInicioGrade * 60) * MINUTE_HEIGHT);
                const height = Math.max(Math.min(timelineHeight, (horarioParaMinutos(bloq.horaFim) - horaInicioGrade * 60) * MINUTE_HEIGHT) - top, 20);
                return (
                  <div key={bloq.id} className="absolute left-2 right-2 bg-surface-container-high/60 backdrop-blur-sm rounded-lg border border-outline-variant/30 flex items-center justify-center group overflow-hidden" style={{ top, height }}>
                    <div className="absolute inset-0 opacity-10 repeating-linear-gradient-45 from-transparent to-on-surface-variant"></div>
                    <span className="text-[11px] font-bold tracking-widest uppercase text-on-surface-variant z-10 truncate px-2">{bloq.motivo}</span>
                  </div>
                );
              })}
              {filteredAppointmentsForSelectedDate.length === 0 && myBlockers.length === 0 && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center text-center pointer-events-none">
                  <div className="bg-surface-container-lowest/95 px-5 py-4 rounded-2xl border border-outline-variant/15 shadow-xs flex flex-col items-center">
                    <span className="material-symbols-outlined text-4xl text-on-surface-variant/70 mb-1.5">event_available</span>
                    <p className="text-sm font-medium text-on-surface-variant">Nenhum agendamento para este dia.</p>
                  </div>
                </div>
              )}

              {/* Agendamentos */}
              {filteredAppointmentsForSelectedDate.map(app => {
                const isCompleted = app.status === 'completed';
                const appDateTime = instanteNoFuso(app.date, app.time);
                const isNoShow = app.status === 'no_show';
                const semBaixa = estaSemBaixa(app, services, currentMinute);
                
                const top = (horarioParaMinutos(app.time) - horaInicioGrade * 60) * MINUTE_HEIGHT;
                
                const durationMins = getDuration(app.services, services);
                const height = Math.max(durationMins * MINUTE_HEIGHT, 30);

                const delayMinutes = (app.status === 'scheduled' && !semBaixa && isTodayView && currentMinute > appDateTime)
                  ? Math.floor((currentMinute.getTime() - appDateTime.getTime()) / 60000) 
                  : 0;

                const podeConcluir = semBaixa || delayMinutes > 0;

                const cardStatusClass = isCompleted ? "bg-surface-container-low/80 border-outline-variant/30 opacity-70" : (isNoShow || semBaixa || delayMinutes > 0) ? "bg-error-container/20 border-error/40 shadow-sm" : "bg-surface-container-lowest border-primary/20 shadow-md";
                const sideColorClass = isCompleted ? "bg-outline-variant/50" : (isNoShow || semBaixa || delayMinutes > 0) ? "bg-error" : "bg-primary";

                return (
                  <div
                    key={app.id}
                    onClick={(e) => { e.stopPropagation(); handleEditAppointmentClick(app); }}
                    className={`absolute left-2 right-2 rounded-xl border ${cardStatusClass} flex flex-col group overflow-hidden transition-all hover:z-20 cursor-pointer`}
                    style={{ top, height }}
                  >
                    <div className={`absolute top-0 bottom-0 left-0 w-1.5 ${sideColorClass}`}></div>
                    {/* No toque os botões ficam sempre visíveis: o texto termina antes deles */}
                    <div className={`pl-3 py-1.5 flex flex-col h-full pr-2 ${app.status !== 'scheduled' ? '' : podeConcluir ? '[@media(hover:none)]:pr-20' : '[@media(hover:none)]:pr-12'}`}>
                      <div className="flex items-start gap-2">
                        <span className={`text-xs font-bold leading-none shrink-0 ${isCompleted ? 'text-on-surface-variant' : (isNoShow || semBaixa || delayMinutes > 0) ? 'text-error' : 'text-primary'}`}>{app.time}</span>
                        {/* Atendimento curto: o nome vai na linha do horário, senão fica cortado */}
                        {height <= 45 && <h5 className="font-bold text-on-surface text-xs leading-none truncate" title={app.clientName}>{app.clientName}</h5>}
                        {height > 45 && delayMinutes > 0 && <span className="bg-error/10 text-error text-[11px] leading-none py-0.5 px-1.5 rounded font-bold">{delayMinutes}m atraso</span>}
                        {height > 45 && isNoShow && <span className="bg-error/10 text-error text-[11px] leading-none py-0.5 px-1.5 rounded font-bold">Falta</span>}
                        {height > 45 && semBaixa && <span className="bg-error/10 text-error text-[11px] leading-none py-0.5 px-1.5 rounded font-bold">Sem baixa</span>}
                        {app.status === 'scheduled' && (
                          <div className={`flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity bg-surface-container-lowest/90 rounded-full absolute right-1.5 z-30 ${height > 45 ? 'top-1.5 p-1 shadow-sm border border-outline-variant/20' : 'inset-y-0'}`}>
                            {podeConcluir && <button type="button" aria-label={`Concluir o atendimento de ${app.clientName}`} onClick={(e) => { e.stopPropagation(); setAConcluir(app); }} className="text-on-surface-variant hover:text-primary p-1 rounded-full flex items-center justify-center disabled:opacity-40" title="Concluir Atendimento">
                              <span className="material-symbols-outlined text-base">check_circle</span>
                            </button>}
                            <button type="button" aria-label={`Cancelar o agendamento de ${app.clientName}`} onClick={(e) => { e.stopPropagation(); handleDeleteAppointmentClick(app.id); }} className="text-on-surface-variant hover:text-error p-1 rounded-full flex items-center justify-center" title="Cancelar Agendamento">
                              <span className="material-symbols-outlined text-base">cancel</span>
                            </button>
                          </div>
                        )}
                      </div>
                      {height > 45 && <h5 className="font-bold text-on-surface text-sm leading-tight truncate shrink-0 mt-1" title={app.clientName}>{app.clientName}</h5>}
                      {height > 45 && <p className="text-xs text-on-surface-variant leading-tight line-clamp-2 mt-1" title={app.services.join(', ')}>{app.services.join(', ')}</p>}
                      {height > 70 && app.observation && <p className="text-[11px] text-on-surface-variant my-1.5 italic border-l-2 border-outline-variant/30 pl-2 line-clamp-2" title={app.observation}>{app.observation}</p>}
                    </div>
                  </div>
                );
              })}

                {/* Linha do Tempo Atual */}
                {isTodayView && currentMinuteTop >= 0 && currentMinuteTop <= timelineHeight && (
                  <div className={CURRENT_TIME_LINE.CONTAINER_CLASS} style={{ top: currentMinuteTop }}>
                    <div className={CURRENT_TIME_LINE.DOT_CLASS}></div>
                    <div className={CURRENT_TIME_LINE.BAR_CLASS}></div>
                  </div>
                )}
            </div>
          </div>
        </div>
      </motion.div>

      </>)}

      {agendaDaCasa && activeTab === 'agenda' && !(onAlterarStatus && onEditAppointment && onDeleteAppointment) && (
        <p role="alert" className="rounded-xl border border-error/30 bg-error/10 px-4 py-3 text-sm text-error">
          A agenda da casa não carregou. Recarregue a página; se continuar, avise o suporte.
        </p>
      )}
      {agendaDaCasa && activeTab === 'agenda' && onAlterarStatus && onEditAppointment && onDeleteAppointment && (
          <SupervisorEscalaTab
            employees={employees}
            appointments={appointments}
            services={services}
            clients={clients}
            onReassignAppointment={onReassignAppointment}
            onAddAppointment={onAddAppointment}
            isAddingAppointment={isAddingAppointment}
            onDeleteAppointment={onDeleteAppointment}
            onEditAppointment={onEditAppointment}
            onAlterarStatus={onAlterarStatus}
            onEditClient={onEditClient}
            setToastMessage={setToastMessage}
            setErrorMessage={setErrorMessage}
            onOpenUpcomingAppointments={() => setShowUpcomingAppointments(true)}
            papel="recepcao"
          />
      )}

      {showNewBookingModal && (
        <BookingModal
          receptionDate={receptionDate}
          initialTime={initialBookTime}
          initialEmpId={initialBookEmp}
          clients={clients}
          services={services}
          employees={employees}
          appointments={appointments}
          isAddingAppointment={isAddingAppointment}
          onClose={closeBookingModal}
          onAddAppointment={onAddAppointment}
          onEditClient={onEditClient}
          setErrorMessage={setErrorMessage}
          setToastMessage={setToastMessage}
        />
      )}

      <div className={`w-full max-w-6xl mt-8 ${activeTab === 'clientes' ? '' : 'hidden'}`}>
        <SupervisorClientesTab
          appointments={appointments}
          services={services}
          onEditClient={onEditClient}
          somenteAnamnese={!agendaDaCasa}
          setToastMessage={setToastMessage}
        />
      </div>

      {editingAppointment && (
        <EditAppointmentModal
          appointment={editingAppointment}
          employees={employees}
          services={services}
          appointments={appointments}
          onClose={closeEditAppointmentModal}
          onEditAppointment={onEditAppointment}
          setErrorMessage={setErrorMessage}
          setToastMessage={setToastMessage}
        />
      )}

      <ConfirmDialog
        open={Boolean(aConcluir)}
        icon="task_alt"
        tone="primary"
        title="Concluir atendimento?"
        description={aConcluir ? `${aConcluir.clientName}, ${formatarDataBR(aConcluir.date)} às ${aConcluir.time}. Depois de concluído, só a supervisão pode reabrir.` : ''}
        confirmLabel="Concluir"
        confirmingLabel="Salvando..."
        cancelLabel="Voltar"
        isSubmitting={Boolean(completingId)}
        onConfirm={confirmarConclusao}
        onClose={() => { if (!completingId) setAConcluir(null); }}
      />

      {appointmentToDelete && onDeleteAppointment && (
        <DeleteAppointmentModal
          key={appointmentToDelete}
          appointmentId={appointmentToDelete}
          version={appointments.find((a) => a.id === appointmentToDelete)?.version}
          onClose={closeDeleteAppointmentModal}
          onDeleteAppointment={onDeleteAppointment}
          setToastMessage={setToastMessage}
          setErrorMessage={setErrorMessage}
          modo="cancelar"
        />
      )}

      <UpcomingAppointmentsModal
        open={showUpcomingAppointments}
        appointments={agendaDaCasa ? appointments : myAppointments}
        employees={employees}
        services={services}
        somentePropriaAgenda={!agendaDaCasa}
        onClose={() => setShowUpcomingAppointments(false)}
      />

      {showMinhaEscala && <MinhaEscalaModal onClose={() => setShowMinhaEscala(false)} />}

      {errorMessage && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-[2px] flex items-center justify-center z-100 p-4">
          <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} role="alertdialog" aria-modal="true" aria-label="Erro" className="bg-surface-container-lowest p-8 rounded-3xl shadow-2xl max-w-sm w-full border border-error/30 text-center">
            <span className="material-symbols-outlined text-3xl text-error mb-4">error</span>
            <h2 className="text-2xl font-headline text-error mb-2">Ops!</h2>
            <p className="text-on-surface-variant text-sm mb-6">{errorMessage}</p>
            <button onClick={() => setErrorMessage(null)} className="w-full bg-surface-container hover:bg-surface-container-high text-on-surface py-3 rounded-xl font-bold text-sm uppercase tracking-wider transition-colors">Entendi</button>
          </motion.div>
        </div>
      )}

      {toastMessage && (
        <motion.div 
          initial={{ opacity: 0, y: 50, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          className="fixed bottom-8 right-8 bg-surface-container-highest text-on-surface border border-outline-variant/30 px-6 py-4 rounded-2xl shadow-xl flex items-center gap-3 z-100"
        >
          <span className="material-symbols-outlined text-primary">check_circle</span>
          <p className="text-sm font-bold">{toastMessage}</p>
        </motion.div>
      )}
    </div>
  );
}