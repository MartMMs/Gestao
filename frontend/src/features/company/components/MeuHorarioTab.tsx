import { useEffect, useState } from 'react';
import { erroHorarioDoDia, lerSemana, NOMES_DIAS_SEMANA, type HorarioDoDia } from '@shared/agenda';
import { CODIGO_CONFIG_DESATUALIZADA, CODIGO_MODO_SOLO_EQUIPE } from '@shared/codigosErro';
import { useAuth } from '../../../AuthContext';
import { impactadosDoErro, isApiError, useCompanyConfig, useUpdateCompanyConfig, type AgendamentoImpactado } from '../../../api';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { ListaImpactados } from './AgendaAtalhos';

const ORDEM = [1, 2, 3, 4, 5, 6, 0]; // segunda primeiro
const nomeDia = (d: number) => NOMES_DIAS_SEMANA[d].replace(/^./, (c) => c.toUpperCase());
const PADRAO: HorarioDoDia[] = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
  aberto: d !== 0, inicio: '09:00', fim: '18:00', almocoInicio: d !== 0 ? '12:00' : null, almocoFim: d !== 0 ? '13:00' : null,
}));
const hora = 'w-full min-h-[44px] bg-surface-container-low border rounded-xl px-3 text-sm text-on-surface focus:ring-1 focus:ring-primary outline-none';

function Interruptor({ ligado, onChange, rotulo, disabled }: { ligado: boolean; onChange: (v: boolean) => void; rotulo: string; disabled?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={ligado} aria-label={rotulo} disabled={disabled} onClick={() => onChange(!ligado)}
      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center shrink-0 disabled:opacity-50"
    >
      <span className={`w-11 h-6 rounded-full relative transition-colors ${ligado ? 'bg-primary' : 'bg-outline-variant/50'}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${ligado ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

/** Card "Modo Solo" (sempre visível para admin/supervisão) e, ligado, a grade "Meu Horário" */
export function MeuHorarioTab({ setToastMessage }: { setToastMessage?: (m: string | null) => void }) {
  const { token } = useAuth();
  const { data: config, isLoading, refetch } = useCompanyConfig(token);
  const salvar = useUpdateCompanyConfig(token);
  const [semana, setSemana] = useState<HorarioDoDia[]>(PADRAO);
  const [erroModo, setErroModo] = useState<string | null>(null);
  const [impactados, setImpactados] = useState<AgendamentoImpactado[] | null>(null);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const salvo = lerSemana(config?.meuHorario) ?? PADRAO;
  const alterado = JSON.stringify(semana) !== JSON.stringify(salvo);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!alterado) setSemana(salvo); }, [config?.meuHorario]);

  if (isLoading || !config) {
    return <div className="space-y-3" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-2xl bg-surface-container animate-pulse" />)}</div>;
  }

  const erros = semana.map((h, i) => erroHorarioDoDia(h, i));
  const algumErro = erros.some(Boolean) || !semana.some((h) => h.aberto);
  const mudar = (d: number, parcial: Partial<HorarioDoDia>) => setSemana((s) => s.map((h, i) => (i === d ? { ...h, ...parcial } : h)));
  const copiarSegSex = () => {
    const seg = semana[1];
    setSemana((s) => s.map((h, i) => (i >= 1 && i <= 5 ? { ...seg } : h)));
    setToastMessage?.('Horário de segunda copiado para terça a sexta. Salve para valer.');
  };

  const alternarModo = async (ligar: boolean) => {
    setErroModo(null);
    try {
      // Ligar pela primeira vez já grava um Meu Horário inicial (seg–sáb 09–18, almoço 12–13)
      await salvar.mutateAsync({ modoSolo: ligar, ...(ligar && !lerSemana(config.meuHorario) ? { meuHorario: semana } : {}), confirmarComImpactados: true });
      setToastMessage?.(ligar ? 'Modo Solo ligado. Confira o seu horário abaixo.' : 'Modo Solo desligado. As telas da equipe voltaram.');
    } catch (err) {
      setErroModo(isApiError(err) && err.code === CODIGO_MODO_SOLO_EQUIPE ? err.message : err instanceof Error ? err.message : 'Não foi possível mudar o Modo Solo.');
    }
  };

  const gravar = async (confirmar = false) => {
    setErroGeral(null);
    try {
      await salvar.mutateAsync({ meuHorario: semana, versao: config.atualizadoEm, ...(confirmar ? { confirmarComImpactados: true } : {}) });
      setImpactados(null);
      setToastMessage?.('Meu Horário salvo. A agenda e o link de agendamento já usam o novo horário.');
    } catch (err) {
      const lista = impactadosDoErro(err);
      if (lista) { setImpactados(lista); return; }
      if (isApiError(err) && err.code === CODIGO_CONFIG_DESATUALIZADA) void refetch();
      setErroGeral(err instanceof Error ? err.message : 'Não foi possível salvar.');
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      <section aria-labelledby="modo-solo-titulo" className="bg-surface-container-lowest rounded-2xl border border-outline-variant/20 shadow-sm p-4 sm:p-6 flex gap-4 items-start">
        <span className="material-symbols-outlined text-primary text-3xl shrink-0" aria-hidden="true">person</span>
        <div className="flex-1 min-w-0 space-y-1">
          <h3 id="modo-solo-titulo" className="text-base sm:text-lg font-headline text-on-surface">Modo Solo (trabalho sozinho)</h3>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Esconde as telas de equipe (RH, escalas, folgas, habilidades) e a agenda passa a seguir o seu horário. Nenhum dado é perdido: dá para voltar quando quiser.
          </p>
          {erroModo && <p role="alert" className="text-xs font-bold text-error pt-1">{erroModo}</p>}
        </div>
        <Interruptor ligado={Boolean(config.modoSolo)} onChange={alternarModo} rotulo="Modo Solo (trabalho sozinho)" disabled={salvar.isPending} />
      </section>

      {config.modoSolo && (
        <section aria-labelledby="meu-horario-titulo" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 id="meu-horario-titulo" className="text-lg font-headline text-on-surface">Meu Horário</h3>
              <p className="text-xs text-on-surface-variant">Os horários que seus clientes podem marcar, dia a dia.</p>
            </div>
            <button type="button" onClick={copiarSegSex} className="min-h-[44px] px-4 rounded-xl border border-outline-variant/30 text-xs font-bold text-primary hover:bg-primary/5">
              Aplicar este horário para seg–sex
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {ORDEM.map((d) => {
              const h = semana[d];
              const erro = erros[d];
              const comAlmoco = h.almocoInicio !== null;
              return (
                <div key={d} data-dia={d} className={`rounded-2xl border p-4 space-y-3 ${!h.aberto ? 'bg-surface-container border-outline-variant/20' : erro ? 'bg-surface-container-lowest border-error' : 'bg-surface-container-lowest border-outline-variant/25'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-on-surface">{nomeDia(d)}</span>
                    <div className="flex items-center gap-1">
                      {!h.aberto && <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-outline-variant/30 text-on-surface-variant">Fechado</span>}
                      <Interruptor ligado={h.aberto} onChange={(v) => mudar(d, { aberto: v })} rotulo={`Atender na ${nomeDia(d)}`} />
                    </div>
                  </div>
                  {h.aberto && (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-[11px] font-bold uppercase text-on-surface-variant">Das
                          <input type="time" step={900} value={h.inicio} aria-label={`Início do expediente na ${nomeDia(d)}`} onChange={(e) => mudar(d, { inicio: e.target.value })} className={`${hora} mt-1 ${erro ? 'border-error' : 'border-outline-variant/20'}`} />
                        </label>
                        <label className="text-[11px] font-bold uppercase text-on-surface-variant">Até
                          <input type="time" step={900} value={h.fim} aria-label={`Fim do expediente na ${nomeDia(d)}`} onChange={(e) => mudar(d, { fim: e.target.value })} className={`${hora} mt-1 ${erro ? 'border-error' : 'border-outline-variant/20'}`} />
                        </label>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-sm text-on-surface">Pausa para almoço</span>
                        <Interruptor
                          ligado={comAlmoco} rotulo={`Pausa para almoço na ${nomeDia(d)}`}
                          onChange={(v) => mudar(d, v ? { almocoInicio: '12:00', almocoFim: '13:00' } : { almocoInicio: null, almocoFim: null })}
                        />
                      </div>
                      {comAlmoco && (
                        <div className="grid grid-cols-2 gap-2">
                          <label className="text-[11px] font-bold uppercase text-on-surface-variant">Almoço das
                            <input type="time" step={900} value={h.almocoInicio ?? ''} aria-label={`Início do almoço na ${nomeDia(d)}`} onChange={(e) => mudar(d, { almocoInicio: e.target.value })} className={`${hora} mt-1 ${erro ? 'border-error' : 'border-outline-variant/20'}`} />
                          </label>
                          <label className="text-[11px] font-bold uppercase text-on-surface-variant">Até
                            <input type="time" step={900} value={h.almocoFim ?? ''} aria-label={`Fim do almoço na ${nomeDia(d)}`} onChange={(e) => mudar(d, { almocoFim: e.target.value })} className={`${hora} mt-1 ${erro ? 'border-error' : 'border-outline-variant/20'}`} />
                          </label>
                        </div>
                      )}
                      {erro && <p role="alert" className="text-xs font-bold text-error">{erro.replace(/^[^:]+: /, '')}</p>}
                    </>
                  )}
                </div>
              );
            })}
          </div>
          {!semana.some((h) => h.aberto) && <p role="alert" className="text-xs font-bold text-error">Deixe pelo menos um dia aberto.</p>}
          {erroGeral && <p role="alert" className="text-xs font-bold text-error">{erroGeral}</p>}
          <div className="sticky bottom-0 bg-surface/95 backdrop-blur py-3 flex justify-end gap-2">
            {alterado && <button type="button" onClick={() => setSemana(salvo)} className="min-h-[44px] px-4 rounded-xl text-xs font-bold text-on-surface-variant">Descartar</button>}
            <button type="button" disabled={!alterado || algumErro || salvar.isPending} onClick={() => gravar()} className="min-h-[44px] px-6 rounded-xl bg-primary text-on-primary text-xs font-bold uppercase tracking-wider disabled:opacity-50 inline-flex items-center gap-2">
              {salvar.isPending && <span className="material-symbols-outlined text-base animate-spin" aria-hidden="true">progress_activity</span>}
              {salvar.isPending ? 'Salvando...' : 'Salvar Meu Horário'}
            </button>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={impactados !== null}
        title="Agendamentos fora do novo horário"
        description={`Você tem ${impactados?.length ?? 0} agendamento(s) que ficam fora do novo horário. Nada será cancelado: avise os clientes se precisar.`}
        confirmLabel="Salvar mesmo assim" confirmingLabel="Salvando..." icon="event_busy" tone="primary"
        isSubmitting={salvar.isPending} onConfirm={() => gravar(true)} onClose={() => setImpactados(null)}
      >
        {impactados && <ListaImpactados impactados={impactados} />}
      </ConfirmDialog>
    </div>
  );
}
