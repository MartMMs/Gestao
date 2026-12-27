import React, { useEffect, useRef, useState } from 'react';
import { abreNaData, duracaoTotal, horarioParaMinutos, lerFuncionamento, periodoBR, type AvisoFechado } from '@shared/agenda';
import { Service, AutoatendimentoSlot, AutoatendimentoReservaSession, ConfiguracaoEmpresa } from '../../../types';
import {
  fetchAutoatendimentoDisponibilidade,
  reservarSlotAutoatendimento,
} from '../services/autoatendimentoService';
import { getLocalTodayString } from '../../appointments/utils/appointmentCore';
import { mensagemDeErro } from '../utils/erros';
import { dataHumana } from './StepIdentification';

interface StepScheduleProps {
  services?: Service[];
  service?: Service;
  // Serviço de casal/grupo: quantas pessoas (o servidor confere a faixa)
  pessoas?: number;
  // Quanto tempo o horário fica seguro depois de reservado (configuração do totem)
  tempoLockMinutos?: number;
  // Modo solo: um profissional só (o nome dele não aparece em cada horário)
  modoSolo?: boolean;
  // Dias fechados de hoje a +14 (aviso público) e o horário da casa: dia fechado fica desabilitado
  avisosFechados?: AvisoFechado[];
  empresa?: ConfiguracaoEmpresa | null;
  onSlotReserved: (session: {
    sessionToken: string;
    lockExpiresAt: number;
    detalhes: AutoatendimentoReservaSession;
  }) => void;
  onBack: () => void;
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
];

export function StepSchedule({ services, service, pessoas = 1, tempoLockMinutos = 10, modoSolo = false, avisosFechados = [], empresa, onSlotReserved, onBack }: StepScheduleProps) {
  const activeServices = React.useMemo(() => {
    if (services && services.length > 0) return services;
    if (service) return [service];
    return [];
  }, [services, service]);

  // Mesma conta do servidor: atendimento + preparo de cada serviço
  const totalDuration = duracaoTotal(activeServices);
  const comPreparo = activeServices.some((s) => (s.tempoHigienizacaoMin ?? 0) > 0);

  const serviceNames = React.useMemo(() => {
    return activeServices.map((s) => s.nome).join(' + ') || 'Atendimento Personalizado';
  }, [activeServices]);

  // "Hoje" no fuso de Brasília (toISOString usaria UTC e pularia para amanhã depois das 21h)
  const funcionamento = React.useMemo(() => (empresa ? lerFuncionamento(empresa) : null), [empresa]);
  const fechadoEm = (data: string) => avisosFechados.some((a) => data >= a.dataInicio && data <= a.dataFim) || (funcionamento ? !abreNaData(funcionamento, data) : false);
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalTodayString());
  const [slots, setSlots] = useState<AutoatendimentoSlot[]>([]);
  const [mensagemSemHorario, setMensagemSemHorario] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<AutoatendimentoSlot | null>(null);
  const [isLocking, setIsLocking] = useState(false);

  // Gera os próximos 14 dias para o seletor visual
  const availableDates = React.useMemo(() => {
    const list: Array<{ dateStr: string; day: number; weekday: string; month: string; isToday: boolean }> = [];
    const [ano, mes, dia] = getLocalTodayString().split('-').map(Number);
    for (let i = 0; i < 14; i++) {
      // Meio-dia local evita qualquer virada de dia por fuso/horário de verão
      const d = new Date(ano, mes - 1, dia + i, 12);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      list.push({
        dateStr,
        day: d.getDate(),
        weekday: WEEKDAYS[d.getDay()],
        month: MONTHS[d.getMonth()],
        isToday: i === 0,
      });
    }
    return list;
  }, []);

  // manterErro: a recarga depois de uma reserva recusada não pode apagar o aviso que explica por quê
  // Data da última busca: a resposta de um dia que já não está selecionado é descartada (senão os horários de um
  // dia apareceriam com outro dia destacado)
  const ultimaBuscaRef = useRef('');
  const loadDisponibilidade = async (dateStr: string, { manterErro = false } = {}) => {
    if (activeServices.length === 0) return;
    ultimaBuscaRef.current = dateStr;
    setLoading(true);
    if (!manterErro) setError(null);
    setSelectedSlot(null);
    try {
      const ids = activeServices.map((s) => s.id);
      const res = await fetchAutoatendimentoDisponibilidade(ids, dateStr, pessoas);
      if (ultimaBuscaRef.current !== dateStr) return;
      setSlots(res.slots || []);
      setMensagemSemHorario(res.mensagem ?? null);
    } catch (err: unknown) {
      if (ultimaBuscaRef.current !== dateStr) return;
      setError(mensagemDeErro(err, 'Falha ao carregar horários disponíveis.'));
      setSlots([]);
    } finally {
      if (ultimaBuscaRef.current === dateStr) setLoading(false);
    }
  };

  // Dia selecionado fechado (ex.: hoje em recesso): pula para o primeiro dia aberto
  const primeiroAberto = availableDates.find((d) => !fechadoEm(d.dateStr))?.dateStr;
  useEffect(() => {
    if (fechadoEm(selectedDate) && primeiroAberto && !isLocking) setSelectedDate(primeiroAberto);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primeiroAberto, avisosFechados, funcionamento]);

  useEffect(() => {
    loadDisponibilidade(selectedDate);
  }, [selectedDate, activeServices, pessoas]);

  // Trava síncrona: o estado isLocking só muda no próximo render, e dois toques rápidos criariam duas reservas
  const reservandoRef = useRef(false);

  const handleReserve = async () => {
    if (reservandoRef.current || !selectedSlot || !selectedSlot.disponivel || activeServices.length === 0) return;
    reservandoRef.current = true;
    setIsLocking(true);
    setError(null);

    try {
      const ids = activeServices.map((s) => s.id);
      const result = await reservarSlotAutoatendimento({
        servicoIds: ids,
        servicoId: ids[0],
        data: selectedDate,
        horario: selectedSlot.horario,
        terapeutaId: selectedSlot.terapeuta?.id,
        terapeutaIds: selectedSlot.terapeutas?.map((t) => t.id),
        salaId: selectedSlot.sala?.id,
        pessoas,
      });

      onSlotReserved({
        sessionToken: result.sessionToken,
        lockExpiresAt: result.lockExpiresAt,
        detalhes: result.detalhes,
      });
    } catch (err: unknown) {
      const mensagem = mensagemDeErro(err, 'Não foi possível reservar este horário.');
      // Horário ocupado (409) pede outro horário; os demais erros (limite, horário que já passou) já dizem o que fazer.
      // Em todos os casos a grade recarrega, mantendo o aviso: um horário que passou não pode continuar verde
      const ocupado = (err as { status?: number })?.status === 409;
      setError(ocupado && !/escolha outro/i.test(mensagem) ? `${mensagem} Os horários foram atualizados: escolha outro.` : mensagem);
      loadDisponibilidade(selectedDate, { manterErro: true });
    } finally {
      reservandoRef.current = false;
      setIsLocking(false);
    }
  };

  // Separação em turnos
  const { manhaSlots, tardeSlots, noiteSlots } = React.useMemo(() => {
    const manha: AutoatendimentoSlot[] = [];
    const tarde: AutoatendimentoSlot[] = [];
    const noite: AutoatendimentoSlot[] = [];

    slots.forEach((s) => {
      const h = Math.floor(horarioParaMinutos(s.horario) / 60);
      if (h < 12) manha.push(s);
      else if (h < 18) tarde.push(s);
      else noite.push(s);
    });

    return { manhaSlots: manha, tardeSlots: tarde, noiteSlots: noite };
  }, [slots]);

  const renderSlotGroup = (title: string, icon: string, items: AutoatendimentoSlot[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-2.5">
        <div className="flex items-center gap-2.5 text-xs font-bold uppercase tracking-wider text-on-surface-variant pb-1">
          <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center text-primary shrink-0">
            <span className="material-symbols-outlined text-[17px]">{icon}</span>
          </div>
          <span>{title}</span>
          <span className="text-xs text-on-surface-variant font-normal">
            ({items.filter((i) => i.disponivel).length} {items.filter((i) => i.disponivel).length === 1 ? 'vaga livre' : 'vagas livres'})
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {items.map((slot) => {
            const isSelected = selectedSlot?.horario === slot.horario;
            return (
              <button
                key={slot.horario}
                type="button"
                // Durante a reserva o horário escolhido não muda (a reserva em andamento é a do horário marcado)
                disabled={!slot.disponivel || isLocking}
                onClick={() => setSelectedSlot(slot)}
                className={`p-3 rounded-xl border text-left transition-all relative ${
                  !slot.disponivel
                    ? 'bg-surface-container-low/50 border-outline-variant/15 opacity-40 cursor-not-allowed'
                    : isSelected
                    ? 'bg-primary text-on-primary border-primary shadow-md ring-2 ring-primary/30'
                    : 'bg-surface-container-lowest border-outline-variant/25 hover:border-primary/50 text-on-surface'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-bold">{slot.horario}</span>
                  {slot.disponivel ? (
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isSelected ? 'bg-on-primary' : 'bg-emerald-500'
                      }`}
                    />
                  ) : (
                    <span className="material-symbols-outlined text-[14px] text-on-surface-variant">
                      lock
                    </span>
                  )}
                </div>

                {slot.disponivel && slot.sala && (
                  <p
                    className={`text-xs truncate ${
                      isSelected ? 'text-on-primary/90' : 'text-on-surface-variant'
                    }`}
                  >
                    {slot.sala.nome.split('-')[0]}
                  </p>
                )}
                {slot.disponivel && slot.terapeuta && !modoSolo && (
                  <p
                    className={`text-xs truncate ${
                      isSelected ? 'text-on-primary/80' : 'text-on-surface-variant/80'
                    }`}
                  >
                    {(slot.terapeutas ?? [slot.terapeuta]).map((t) => t.nome.split(' ')[0]).join(' + ')}
                  </p>
                )}
                {!slot.disponivel && (
                  <p className="text-xs text-error/80 truncate">Ocupado</p>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="text-center max-w-xl mx-auto space-y-2">
        <span className="inline-block max-w-full text-center text-xs font-bold tracking-[0.2em] uppercase text-primary bg-primary/10 px-3 py-1 rounded-2xl">
          Etapa 2 de 4 · Selecione Dia e Horário
        </span>
        <h2 className="text-2xl sm:text-3xl font-headline text-primary">
          Disponibilidade em Tempo Real
        </h2>
        <p className="text-sm text-on-surface-variant font-body">
          {serviceNames}{pessoas > 1 ? ` · ${pessoas} pessoas` : ''} · <strong>{totalDuration} min</strong>{comPreparo ? ' (com o tempo de preparo incluído)' : ''}
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-error/10 border border-error/30 text-error text-xs flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px]">error</span>
          <span>{error}</span>
        </div>
      )}

      {avisosFechados.length > 0 && (
        <div role="note" className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-on-surface text-sm flex items-start gap-3">
          <span className="material-symbols-outlined text-amber-600" aria-hidden="true">event_busy</span>
          <ul className="space-y-1">
            {avisosFechados.map((a) => (
              <li key={a.dataInicio}><strong>Fechado em {periodoBR(a)}</strong>{a.motivoPublico ? ` — ${a.motivoPublico}` : ''}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Carrossel de Datas */}
      <div className="space-y-2">
        <label className="block text-xs font-bold tracking-wider uppercase text-on-surface-variant">
          Datas Disponíveis
        </label>
        <div className="flex gap-3 overflow-x-auto pb-3 pt-1 px-1 custom-scrollbar">
          {availableDates.map((item) => {
            const isSelected = selectedDate === item.dateStr;
            const fechado = fechadoEm(item.dateStr);
            return (
              <button
                key={item.dateStr}
                type="button"
                data-date={item.dateStr}
                onClick={() => setSelectedDate(item.dateStr)}
                // Durante a reserva a data não muda: a recarga depois de uma recusa é do dia que estava na tela
                disabled={isLocking || fechado}
                aria-label={fechado ? `${item.day} de ${item.month}: fechado` : undefined}
                className={`min-w-[76px] p-3.5 rounded-2xl border text-center transition-all shrink-0 cursor-pointer shadow-xs ${
                  fechado
                    ? 'bg-surface-container border-outline-variant/20 text-on-surface-variant/60 cursor-not-allowed'
                    : isSelected
                    ? 'bg-primary text-on-primary border-primary shadow-md scale-102 ring-2 ring-primary/30'
                    : 'bg-surface-container-lowest border-outline-variant/25 text-on-surface hover:border-primary/40'
                }`}
              >
                <span className="block text-xs uppercase font-bold tracking-wider mb-0.5 opacity-80">
                  {item.isToday ? 'Hoje' : item.weekday}
                </span>
                <span className="block text-lg font-bold font-headline">{item.day}</span>
                <span className="block text-xs opacity-75">{fechado ? 'Fechado' : item.month}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Grid de Horários */}
      <div className="bg-surface-container-lowest border border-outline-variant/25 rounded-2xl p-5 shadow-sm min-h-[280px]">
        {loading ? (
          <div className="h-48 flex flex-col items-center justify-center gap-3 text-on-surface-variant">
            <span className="material-symbols-outlined text-3xl animate-spin text-primary">
              progress_activity
            </span>
            <p className="text-xs">Consultando horários disponíveis...</p>
          </div>
        ) : slots.length === 0 ? (
          <div className="h-48 flex flex-col items-center justify-center gap-2 text-on-surface-variant text-center">
            <span className="material-symbols-outlined text-3xl text-on-surface-variant">
              event_busy
            </span>
            <p className="text-sm font-bold text-on-surface">Nenhum horário livre nesta data.</p>
            <p className="text-xs text-on-surface-variant">
              {mensagemSemHorario && mensagemSemHorario.startsWith('Não abrimos') ? `${mensagemSemHorario} ` : ''}Por favor, selecione outro dia no calendário acima.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {renderSlotGroup('Manhã', 'wb_sunny', manhaSlots)}
            {renderSlotGroup('Tarde', 'sunny', tardeSlots)}
            {renderSlotGroup('Noite', 'bedtime', noiteSlots)}
          </div>
        )}
      </div>

      {/* Resumo e Ação de Lock de 10 min */}
      {/* Fixa no pé da tela: no celular a lista de horários é longa e o botão sumia lá embaixo */}
      <div className="sticky bottom-0 z-10 -mx-4 px-4 py-3 sm:mx-0 sm:px-0 bg-surface/95 backdrop-blur border-t border-outline-variant/20 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          // Voltar no meio da reserva faria a tela saltar para a identificação quando ela terminasse
          disabled={isLocking}
          className="w-full sm:w-auto px-5 py-2.5 rounded-xl border disabled:opacity-50 border-outline-variant/30 text-xs font-bold uppercase tracking-wider text-on-surface-variant hover:text-primary transition-colors flex items-center justify-center gap-1.5"
        >
          <span className="material-symbols-outlined text-[16px]">arrow_back</span>
          <span>Voltar para o Catálogo de Produtos</span>
        </button>

        <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
          {selectedSlot && (
            <div aria-live="polite" className="text-xs text-center sm:text-right">
              <span className="text-on-surface-variant block">
                {dataHumana(selectedDate)} às <strong className="text-primary">{selectedSlot.horario}</strong>
              </span>
              <span className="text-xs text-on-surface-variant">
                {[selectedSlot.sala?.nome, (selectedSlot.terapeutas ?? []).map((t) => t.nome).join(', ') || selectedSlot.terapeuta?.nome].filter(Boolean).join(' · ')}
              </span>
            </div>
          )}

          <button
            type="button"
            disabled={!selectedSlot || isLocking}
            onClick={handleReserve}
            className={`w-full sm:w-auto px-8 py-3 rounded-xl font-bold text-xs uppercase tracking-[0.15em] flex items-center justify-center gap-2 transition-all shadow-sm ${
              selectedSlot && !isLocking
                ? 'bg-primary text-on-primary hover:bg-primary-dim active:scale-[0.98]'
                : 'bg-surface-container text-on-surface-variant/40 cursor-not-allowed opacity-60'
            }`}
          >
            {isLocking ? (
              <>
                <span className="material-symbols-outlined text-[18px] animate-spin">
                  progress_activity
                </span>
                <span>Travando Horário...</span>
              </>
            ) : (
              <>
                <span>Garantir Reserva ({tempoLockMinutos} min)</span>
                <span className="material-symbols-outlined text-[18px]">lock_clock</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
