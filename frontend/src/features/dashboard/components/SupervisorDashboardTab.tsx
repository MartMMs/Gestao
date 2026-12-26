import React, { useState, useMemo } from 'react';
import { formatarReais } from '../../../utils/formatters';
import { motion } from 'motion/react';
import { Appointment, Employee, Service } from '../../../types';
import { getBrazilCurrentTimeString, getLocalTodayString } from '../../../features/appointments/utils/appointmentCore';
import { valorDoAtendimento } from '../../../utils/valorAtendimento';
import { isApiError, useRelatorioFinanceiro, type RelatorioFinanceiro } from '../../../api';
import { iniciais } from '../../planning/utils/turnos';
import { useAuth } from '../../../AuthContext';
import { hojeNoNegocio, periodoRapido } from '../../../utils/periodos';

interface SupervisorDashboardTabProps {
  appointments: Appointment[];
  services: Service[];
  employees: Employee[];
}

/** A equipe atual mais quem atendeu no período e já saiu: a soma fecha com o total. Do que mais atendeu para o que menos */
export const produtividadeDaEquipe = (employees: Employee[], profissionais: RelatorioFinanceiro['profissionais']) => {
  const porId = new Map(profissionais.map((p) => [p.colaboradorId, p]));
  const equipe = employees.map((e) => ({ id: e.id, name: e.name, avatar: e.avatar as string | undefined, ativo: true, concluidos: porId.get(e.id)?.concluidos ?? 0 }));
  const naEquipe = new Set(employees.map((e) => e.id));
  const outros = profissionais.filter((p) => p.concluidos > 0 && !naEquipe.has(p.colaboradorId))
    .map((p) => ({ id: p.colaboradorId, name: p.nome, avatar: undefined, ativo: p.ativo, concluidos: p.concluidos }));
  return [...equipe, ...outros].sort((a, b) => b.concluidos - a.concluidos);
};

const Foto = ({ pessoa, borda }: { pessoa: { name: string; avatar?: string }; borda: string }) => (pessoa.avatar
  ? <img src={pessoa.avatar} alt="" className={`w-10 h-10 rounded-full object-cover border ${borda}`} />
  : <span aria-hidden="true" className={`w-10 h-10 shrink-0 rounded-full border ${borda} bg-surface-container flex items-center justify-center text-xs font-bold text-on-surface-variant`}>{iniciais(pessoa.name)}</span>);

export function SupervisorDashboardTab({ appointments, services, employees }: SupervisorDashboardTabProps) {
  const [revenueFilter, setRevenueFilter] = useState<'all' | 'month'>('month');
  // Faturamento, faltas e destaque do mês vêm do mesmo cálculo do relatório financeiro (servidor, fuso do negócio,
  // valores gravados): os números do dashboard e do relatório batem
  const { token } = useAuth();
  // Recalculados no próximo desenho depois da virada do dia (a agenda redesenha a cada aviso de mudança)
  const hoje = hojeNoNegocio();
  const mes = useMemo(() => periodoRapido('mes', hoje), [hoje]);
  const ano = useMemo(() => periodoRapido('12meses', hoje), [hoje]);
  const consultaMes = useRelatorioFinanceiro(token, mes.de, mes.ate);
  const consultaAno = useRelatorioFinanceiro(token, ano.de, ano.ate);

  const todayStr = getLocalTodayString();
  const currentBrazilTime = getBrazilCurrentTimeString();

  const isPendingAppointment = (date: string, status: Appointment['status'], time: string) => {
    if (status !== 'scheduled') return false;
    if (date > todayStr) return true;
    if (date < todayStr) return false;
    return time >= currentBrazilTime;
  };

  const upcomingClients = appointments
    .filter(a => a.date === todayStr && isPendingAppointment(a.date, a.status, a.time))
    .sort((a, b) => a.time.localeCompare(b.time));

  const pendingAppointmentsCount = appointments.filter(a => isPendingAppointment(a.date, a.status, a.time)).length;

  const consulta = revenueFilter === 'month' ? consultaMes : consultaAno;
  const relatorioPeriodo = consulta.data;
  const rotuloPeriodo = revenueFilter === 'month' ? 'no mês' : 'nos últimos 12 meses';

  // Sem o relatório não há número: mostra traço (carregando ou falha), nunca zero
  const numero = (valor: number | string) => (relatorioPeriodo ? valor : '—');
  const produtividade = useMemo(() => produtividadeDaEquipe(employees, relatorioPeriodo?.profissionais ?? []), [employees, relatorioPeriodo]);
  const topEmployee = produtividade[0]?.concluidos > 0 ? produtividade[0] : null;
  const periodNoShows = relatorioPeriodo?.totais.faltas ?? 0;
  const periodSemBaixa = relatorioPeriodo?.totais.semBaixa ?? 0;
  const totalRevenue = relatorioPeriodo?.totais.faturamento ?? 0;
  const maxServices = Math.max(...produtividade.map((e) => e.concluidos), 1);

  const { last7DaysData } = useMemo(() => {
    // Dias no fuso do negócio (meio-dia UTC evita trocar o dia), com o valor gravado de cada atendimento
    const hoje = Date.parse(`${hojeNoNegocio()}T12:00:00Z`);
    const chartDays = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(hoje - i * 86_400_000);
      const dateStr = d.toISOString().slice(0, 10);
      const dayRevenue = appointments.filter(a => a.date === dateStr && a.status === 'completed').reduce((acc, app) => acc + valorDoAtendimento(app, services), 0);
      chartDays.push({ dateStr, label: d.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }).replace('.', ''), revenue: dayRevenue });
    }
    const maxRev = Math.max(...chartDays.map(d => d.revenue), 1);

    return { last7DaysData: { days: chartDays, maxRev } };
  }, [appointments, services]);

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-headline text-primary">Resumo de Indicadores</h2>
          <p className="text-xs text-on-surface-variant">Os números seguem o período escolhido; pendentes são os próximos agendamentos.</p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="dashboard-periodo" className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant">Período</label>
          <select
            id="dashboard-periodo"
            value={revenueFilter}
            onChange={(e) => setRevenueFilter(e.target.value as 'all' | 'month')}
            className="bg-surface-container-low border border-outline-variant/25 text-primary hover:bg-primary/10 transition-colors text-xs uppercase tracking-wider font-bold rounded-xl px-3 py-2 min-h-11 cursor-pointer"
          >
            <option value="month">Este mês</option>
            <option value="all">Últimos 12 meses</option>
          </select>
        </div>
      </div>

      {consulta.error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-error/30 bg-error/5 p-4 text-sm text-on-surface">
          <p>{isApiError(consulta.error) ? consulta.error.message : 'Não foi possível carregar os números do período.'}{relatorioPeriodo ? ' Os números abaixo podem estar desatualizados.' : ''}</p>
          <button type="button" onClick={() => void consulta.refetch()} disabled={consulta.isFetching} className="min-h-11 px-4 rounded-xl border border-outline-variant/40 text-xs font-bold uppercase tracking-wider hover:bg-surface-container disabled:opacity-50">
            {consulta.isFetching ? 'Tentando...' : 'Tentar de novo'}
          </button>
        </div>
      ) : !relatorioPeriodo && <p role="status" className="text-xs text-on-surface-variant">Carregando os números do período...</p>}

      <div className="grid grid-flow-dense grid-cols-2 lg:grid-cols-6 gap-3 sm:gap-6">
        <div className="bg-surface-container-lowest p-4 sm:p-6 rounded-3xl border border-outline-variant/10 shadow-sm lg:col-span-2">
          <p className="text-[11px] font-bold text-on-surface-variant uppercase tracking-widest mb-2">Atendimentos Concluídos ({rotuloPeriodo})</p>
          <p className="text-3xl font-headline font-bold tabular-nums text-primary">{numero(relatorioPeriodo?.totais.concluidos ?? 0)}</p>
        </div>
        <div className="bg-surface-container-lowest p-4 sm:p-6 rounded-3xl border border-outline-variant/10 shadow-sm col-span-2 sm:col-span-1 lg:col-span-2 overflow-hidden">
          <p className="text-[11px] font-bold text-on-surface-variant uppercase tracking-widest mb-2">Faturamento ({rotuloPeriodo})</p>
          <div className="flex items-center gap-2 w-full">
            <p className="text-3xl font-headline text-primary font-bold tabular-nums truncate flex-1" title={String(numero(formatarReais(totalRevenue)))}>
            {numero(formatarReais(totalRevenue))}
          </p>
          <span className="material-symbols-outlined text-primary text-2xl shrink-0 opacity-80 hidden sm:block" aria-hidden="true">payments</span>
        </div>
      </div>
        <div className="bg-surface-container-lowest p-4 sm:p-6 rounded-3xl border border-outline-variant/10 shadow-sm lg:col-span-2">
          <p className="text-[11px] font-bold text-on-surface-variant uppercase tracking-widest mb-2">Agendamentos Pendentes</p>
          <p className="text-3xl font-headline font-bold tabular-nums text-primary">{pendingAppointmentsCount}</p>
        </div>
        <div className="bg-surface-container-lowest p-4 sm:p-6 rounded-3xl border border-outline-variant/10 shadow-sm lg:col-span-3">
          <p className="text-[11px] font-bold text-on-surface-variant uppercase tracking-widest mb-2">Destaque ({rotuloPeriodo})</p>
          {topEmployee ? (
            <div className="flex items-center gap-3">
              <Foto pessoa={topEmployee} borda="border-primary/20" />
              <div>
              <p className="text-sm font-bold text-primary leading-tight">{topEmployee.name?.split(' ')[0] || 'Desconhecido'}</p>
                <p className="text-[11px] text-on-surface-variant font-medium">{topEmployee.concluidos} {topEmployee.concluidos === 1 ? 'concluído' : 'concluídos'}</p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-on-surface-variant">{relatorioPeriodo ? `Sem dados ${rotuloPeriodo}` : '—'}</p>
          )}
        </div>
        <div className="lg:col-span-3 bg-surface-container-lowest p-4 sm:p-6 rounded-3xl border border-outline-variant/10 shadow-sm">
          <p className="text-[11px] font-bold text-on-surface-variant uppercase tracking-widest mb-2">Faltas ({rotuloPeriodo})</p>
          <div className="flex items-center gap-2">
            <p className={`text-3xl font-headline font-bold tabular-nums ${periodNoShows > 0 ? 'text-error' : 'text-on-surface-variant'}`}>{numero(periodNoShows)}</p>
            <span className={`material-symbols-outlined text-2xl ${periodNoShows > 0 ? 'text-error' : 'text-on-surface-variant/60'}`} aria-hidden="true">event_busy</span>
          </div>
          {/* Pendência da recepção, separada da falta confirmada: ainda dá para concluir ou marcar falta */}
          {periodSemBaixa > 0 && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium mt-1">
              + {periodSemBaixa} sem baixa {rotuloPeriodo} (conclua ou marque falta na agenda)
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-8">
         <div className="lg:col-span-2 flex flex-col gap-8">
           {/* Gráfico de Faturamento Widget */}
           <div className="bg-surface-container-lowest p-8 rounded-3xl border border-outline-variant/10 shadow-sm">
              <div className="flex justify-between items-end mb-6 border-b border-outline-variant/20 pb-4">
                <h3 className="text-lg font-headline text-primary">Faturamento Diário</h3>
                <span className="text-[11px] font-bold text-on-surface-variant uppercase tracking-widest">Últimos 7 dias</span>
              </div>
              <div className="flex items-end justify-between h-48 gap-2">
                {last7DaysData.days.map((day) => (
                  // Focável: no toque e no teclado não existe hover para ler o valor do dia
                  <div key={day.dateStr} tabIndex={0} role="img" aria-label={`${day.label}: ${formatarReais(day.revenue)}`} className="flex flex-col items-center flex-1 group rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary/50">
                    <div className="w-full flex justify-center items-end h-36 bg-surface-container-low/50 rounded-t-lg relative">
                      <div 
                        className="w-full bg-primary/80 hover:bg-primary transition-all rounded-t-lg relative"
                        style={{ height: `${(day.revenue / last7DaysData.maxRev) * 100}%` }}
                      >
                        <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-surface-container-highest text-on-surface text-[11px] font-bold py-1 px-2 rounded opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity pointer-events-none z-10 whitespace-nowrap shadow-md">
                          {formatarReais(day.revenue)}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] text-on-surface-variant uppercase mt-2 font-medium">{day.label}</span>
                  </div>
                ))}
              </div>
           </div>

           {/* Produtividade Widget */}
           <div className="bg-surface-container-lowest p-8 rounded-3xl border border-outline-variant/10 shadow-sm h-fit">
              <h3 className="text-lg font-headline text-primary mb-8 border-b border-outline-variant/20 pb-4">Produtividade da Equipe <span className="text-xs font-normal text-on-surface-variant">({rotuloPeriodo})</span></h3>
            <div className="space-y-8">
              {produtividade.map(emp => (
                <div key={emp.id} className="flex flex-col xl:flex-row xl:items-center gap-4">
                  <div className="flex items-center gap-4 w-full xl:w-1/2">
                    <Foto pessoa={emp} borda="border-outline-variant/30" />
                    <div>
                      <p className="text-sm font-bold text-on-surface">{emp.name}{!emp.ativo && <span className="ml-1 text-[11px] font-normal text-on-surface-variant">(conta desativada)</span>}</p>
                    </div>
                  </div>
                  <div className="flex-grow w-full">
                    <div className="flex justify-between text-xs text-on-surface-variant mb-1">
                      <span>{numero(emp.concluidos)} {emp.concluidos === 1 ? 'atendimento' : 'atendimentos'}</span>
                    </div>
                    <div className="h-2 w-full bg-surface-container-high rounded-full overflow-hidden">
                      <div className="h-full bg-primary rounded-full transition-all duration-1000" style={{ width: `${(emp.concluidos / maxServices) * 100}%` }}></div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
           </div>
         </div>

         {/* Próximos Clientes Widget */}
         <div className="bg-surface-container-lowest p-8 rounded-3xl border border-outline-variant/10 shadow-sm h-fit">
            <div className="flex justify-between items-end mb-6 border-b border-outline-variant/20 pb-4">
              <h3 className="text-lg font-headline text-primary">Próximos Clientes</h3>
              <span className="text-[11px] font-bold text-primary bg-primary-container px-2 py-1 rounded-md uppercase tracking-widest">Hoje</span>
            </div>
            <div className="space-y-4">
              {upcomingClients.length === 0 ? (
                <p className="text-sm text-on-surface-variant text-center py-6">Nenhum cliente agendado para hoje.</p>
              ) : upcomingClients.map(app => (
                <div key={app.id} className="flex justify-between items-center p-4 bg-surface-container-low rounded-2xl border border-outline-variant/10">
                  <div>
                    <h4 className="font-bold text-on-surface">{app.clientName}</h4>
                    <p className="text-xs text-on-surface-variant mt-1">{app.services.join(', ')}</p>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-lg font-headline text-primary font-bold">{app.time}</span>
                    <span className="text-[11px] text-on-surface-variant uppercase tracking-widest">{employees.find(e => e.id === app.assignedEmployeeId)?.name?.split(' ')[0] || 'Não atribuído'}</span>
                  </div>
                </div>
              ))}
            </div>
         </div>
      </div>
    </motion.div>
  );
}