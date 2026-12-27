import { useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { avisosDeFechamento, ddmm, funcionamentoNaData, LIMITE_MOTIVO_PUBLICO, lerFuncionamento, periodoBR, textoPublico, type AvisoFechado } from '@shared/agenda';
import { useAuth } from '../../../AuthContext';
import { impactadosDoErro, useAgendaAtalhos, useCompanyConfig, type AgendamentoImpactado } from '../../../api';
import { useModal } from '../../../hooks/useModal';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { getLocalTodayString } from '../../appointments/utils/appointmentCore';

const horaCurta = (h: string) => (h.endsWith(':00') ? `${Number(h.slice(0, 2))}h` : `${Number(h.slice(0, 2))}h${h.slice(3)}`);
const campo = 'w-full min-h-[44px] bg-surface-container-low border border-outline-variant/30 rounded-xl px-3 text-sm text-on-surface focus:ring-1 focus:ring-primary outline-none';
const chip = (ativo: boolean) => `min-h-[44px] px-4 rounded-full border text-sm font-bold transition-colors ${ativo ? 'bg-primary text-on-primary border-primary' : 'border-outline-variant/40 text-on-surface hover:border-primary/50'}`;
const botaoAtalho = 'min-h-[44px] px-4 rounded-xl border border-outline-variant/30 bg-surface-container-lowest text-xs font-bold text-on-surface hover:border-primary/50 inline-flex items-center gap-2 shadow-xs';

// Link do WhatsApp com a mensagem pronta (telefone BR sem DDI ganha o 55)
const linkWhatsapp = (ag: AgendamentoImpactado, motivo: string) => {
  const digitos = (ag.telefone ?? '').replace(/\D/g, '');
  const numero = digitos.length <= 11 ? `55${digitos}` : digitos;
  const texto = `Olá, ${ag.cliente.split(' ')[0]}! ${motivo} Seu horário de ${ddmm(ag.data)} às ${ag.horario} precisa ser remarcado. Qual outro dia fica bom para você?`;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
};

/** Agendamentos que caem no período (data, hora, cliente, telefone) com o atalho para avisar no WhatsApp */
export function ListaImpactados({ impactados, motivo = 'Precisei mudar a agenda.' }: { impactados: AgendamentoImpactado[]; motivo?: string }) {
  return (
    <ul className="text-left space-y-2 mb-6 max-h-56 overflow-y-auto" aria-label="Agendamentos impactados">
      {impactados.map((ag) => (
        <li key={ag.id} className="flex items-center gap-2 rounded-xl border border-outline-variant/25 p-2">
          <div className="flex-1 min-w-0 text-xs">
            <p className="font-bold text-on-surface truncate">{ag.cliente || 'Cliente'}</p>
            <p className="text-on-surface-variant">{ddmm(ag.data)} às {ag.horario}{ag.telefone ? ` · ${ag.telefone}` : ''}</p>
          </div>
          {ag.telefone && (
            <a href={linkWhatsapp(ag, motivo)} target="_blank" rel="noopener noreferrer" className="min-h-[44px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0">
              <span className="material-symbols-outlined text-base" aria-hidden="true">chat</span>Avisar no WhatsApp
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

// Modal em folha: cabeçalho e rodapé fixos, meio rola (no celular ocupa a tela)
function Folha({ titulo, aoFechar, rodape, children }: { titulo: string; aoFechar: () => void; rodape: ReactNode; children: ReactNode }) {
  const tituloId = useId();
  useModal(true, aoFechar);
  return createPortal(
    <div className="fixed inset-0 bg-black/65 backdrop-blur-[2px] flex items-stretch sm:items-center justify-center z-70 sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={tituloId} className="bg-surface-container-lowest sm:rounded-3xl shadow-xl w-full max-w-lg h-dvh sm:h-auto sm:max-h-[90vh] flex flex-col border border-outline-variant/20 overflow-hidden">
        <div className="px-4 sm:px-6 py-3 border-b border-outline-variant/20 flex items-center justify-between gap-2 shrink-0">
          <h2 id={tituloId} className="text-lg font-headline text-primary">{titulo}</h2>
          <button type="button" onClick={aoFechar} aria-label="Fechar" className="h-[44px] w-[44px] shrink-0 inline-flex items-center justify-center rounded-full hover:bg-surface-container text-on-surface-variant">
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">{children}</div>
        <div className="px-4 sm:px-6 py-3 border-t border-outline-variant/20 flex flex-wrap justify-end gap-2 shrink-0">{rodape}</div>
      </div>
    </div>,
    document.body,
  );
}

function CardImpactados({ impactados, motivo }: { impactados: AgendamentoImpactado[]; motivo: string }) {
  return (
    <div role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
      <p className="text-sm font-bold text-on-surface">Você tem {impactados.length} agendamento{impactados.length > 1 ? 's' : ''} nesse período</p>
      <p className="text-xs text-on-surface-variant">Nada será cancelado. Avise os clientes para remarcar.</p>
      <ListaImpactados impactados={impactados} motivo={motivo} />
    </div>
  );
}

const BotaoSalvar = ({ carregando, onClick, children, tom = 'primary' }: { carregando: boolean; onClick: () => void; children: ReactNode; tom?: 'primary' | 'alerta' }) => (
  <button type="button" disabled={carregando} onClick={onClick} className={`min-h-[44px] px-5 rounded-xl text-xs font-bold uppercase tracking-wider disabled:opacity-60 inline-flex items-center gap-2 ${tom === 'alerta' ? 'bg-amber-600 text-white' : 'bg-primary text-on-primary'}`}>
    {carregando && <span className="material-symbols-outlined text-base animate-spin" aria-hidden="true">progress_activity</span>}
    {carregando ? 'Salvando...' : children}
  </button>
);

const CHIPS_ALMOCO = [['12:00', '13:00'], ['12:00', '14:00'], ['13:00', '14:00']] as const;

function ModalAlmoco({ aoFechar, avisar, faixaAtual }: { aoFechar: () => void; avisar: (m: string) => void; faixaAtual: { inicio: string; fim: string } | null }) {
  const { token } = useAuth();
  const { almoco } = useAgendaAtalhos(token);
  const hoje = getLocalTodayString();
  const [inicio, setInicio] = useState<string | null>(faixaAtual?.inicio ?? '12:00');
  const [fim, setFim] = useState<string | null>(faixaAtual?.fim ?? '13:00');
  const [impactados, setImpactados] = useState<AgendamentoImpactado[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const semAlmoco = inicio === null;
  const erroFaixa = !semAlmoco && (!inicio || !fim || fim <= inicio) ? 'O fim do almoço precisa ser depois do começo.' : null;

  const salvar = async (confirmar = false) => {
    if (erroFaixa) return;
    setErro(null);
    try {
      await almoco.mutateAsync({ data: hoje, inicio, fim, confirmarComImpactados: confirmar });
      avisar(semAlmoco ? 'Hoje sem almoço: horários liberados.' : `Almoço de hoje: ${horaCurta(inicio!)}–${horaCurta(fim!)}.`);
      aoFechar();
    } catch (err) {
      const lista = impactadosDoErro(err);
      if (lista) setImpactados(lista);
      else setErro(err instanceof Error ? err.message : 'Não foi possível salvar o almoço.');
    }
  };

  return (
    <Folha titulo="Pausa para almoço de hoje" aoFechar={aoFechar} rodape={<>
      <button type="button" onClick={aoFechar} className="min-h-[44px] px-4 rounded-xl text-xs font-bold text-on-surface-variant">Cancelar</button>
      <BotaoSalvar carregando={almoco.isPending} tom={impactados ? 'alerta' : 'primary'} onClick={() => salvar(Boolean(impactados))}>{impactados ? 'Salvar mesmo assim' : 'Salvar almoço'}</BotaoSalvar>
    </>}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Faixas de almoço">
        {CHIPS_ALMOCO.map(([i, f]) => (
          <button key={i + f} type="button" className={chip(inicio === i && fim === f)} onClick={() => { setInicio(i); setFim(f); setImpactados(null); }}>{i}–{f}</button>
        ))}
        <button type="button" className={chip(semAlmoco)} onClick={() => { setInicio(null); setFim(null); setImpactados(null); }}>Sem almoço hoje</button>
      </div>
      {!semAlmoco && (
        <div className="grid grid-cols-2 gap-3">
          <label className="text-[11px] font-bold uppercase text-on-surface-variant">Das
            <input type="time" step={900} value={inicio ?? ''} aria-label="Início do almoço" onChange={(e) => { setInicio(e.target.value); setImpactados(null); }} className={`${campo} mt-1 ${erroFaixa ? 'border-error' : ''}`} />
          </label>
          <label className="text-[11px] font-bold uppercase text-on-surface-variant">Até
            <input type="time" step={900} value={fim ?? ''} aria-label="Fim do almoço" onChange={(e) => { setFim(e.target.value); setImpactados(null); }} className={`${campo} mt-1 ${erroFaixa ? 'border-error' : ''}`} />
          </label>
        </div>
      )}
      {erroFaixa && <p role="alert" className="text-xs font-bold text-error">{erroFaixa}</p>}
      {impactados && <CardImpactados impactados={impactados} motivo="Precisei mudar meu horário de almoço hoje." />}
      {erro && <p role="alert" className="text-xs font-bold text-error">{erro}</p>}
    </Folha>
  );
}

const CHIPS_AVISO = ['Feriado', 'Recesso', 'Folga — voltamos em breve'];

function ModalFecharDias({ aoFechar, avisar }: { aoFechar: () => void; avisar: (m: string) => void }) {
  const { token } = useAuth();
  const { fecharDias } = useAgendaAtalhos(token);
  const hoje = getLocalTodayString();
  const [varios, setVarios] = useState(false);
  const [dataInicio, setDataInicio] = useState(hoje);
  const [dataFim, setDataFim] = useState(hoje);
  const [motivo, setMotivo] = useState('');
  const [impactados, setImpactados] = useState<AgendamentoImpactado[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const fim = varios ? dataFim : dataInicio;
  const erroDatas = !dataInicio ? 'Escolha a data.' : dataInicio < hoje ? 'Escolha uma data a partir de hoje.' : fim < dataInicio ? 'O último dia não pode ser antes do primeiro.' : null;
  const previa = textoPublico(motivo);
  const periodo = periodoBR({ dataInicio, dataFim: fim });

  const salvar = async (confirmar = false) => {
    if (erroDatas) return;
    setErro(null);
    try {
      await fecharDias.mutateAsync({ dataInicio, dataFim: fim, motivoPublico: motivo, confirmarComImpactados: confirmar });
      avisar(`Agenda fechada em ${periodo}.`);
      aoFechar();
    } catch (err) {
      const lista = impactadosDoErro(err);
      if (lista) setImpactados(lista);
      else setErro(err instanceof Error ? err.message : 'Não foi possível fechar a agenda.');
    }
  };
  const editar = (f: () => void) => { f(); setImpactados(null); };

  return (
    <Folha titulo="Fechar agenda / Recesso" aoFechar={aoFechar} rodape={<>
      <button type="button" onClick={aoFechar} className="min-h-[44px] px-4 rounded-xl text-xs font-bold text-on-surface-variant">Cancelar</button>
      <BotaoSalvar carregando={fecharDias.isPending} tom={impactados ? 'alerta' : 'primary'} onClick={() => salvar(Boolean(impactados))}>{impactados ? 'Fechar agenda mesmo assim' : 'Fechar agenda'}</BotaoSalvar>
    </>}>
      <div className="grid grid-cols-2 gap-1 bg-surface-container-low p-1 rounded-xl" role="radiogroup" aria-label="Quantos dias">
        {([[false, 'Só 1 dia'], [true, 'Vários dias (recesso)']] as const).map(([v, nome]) => (
          <button key={nome} type="button" role="radio" aria-checked={varios === v} onClick={() => editar(() => setVarios(v))} className={`min-h-[44px] rounded-lg text-xs font-bold ${varios === v ? 'bg-primary text-on-primary' : 'text-on-surface-variant'}`}>{nome}</button>
        ))}
      </div>
      <div className={`grid gap-3 ${varios ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <label className="text-[11px] font-bold uppercase text-on-surface-variant">{varios ? 'Do dia' : 'Dia'}
          <input type="date" min={hoje} value={dataInicio} onChange={(e) => editar(() => { setDataInicio(e.target.value); if (dataFim < e.target.value) setDataFim(e.target.value); })} className={`${campo} mt-1 ${erroDatas ? 'border-error' : ''}`} />
        </label>
        {varios && (
          <label className="text-[11px] font-bold uppercase text-on-surface-variant">Até o dia
            <input type="date" min={dataInicio} value={dataFim} onChange={(e) => editar(() => setDataFim(e.target.value))} className={`${campo} mt-1 ${erroDatas ? 'border-error' : ''}`} />
          </label>
        )}
      </div>
      {erroDatas && <p role="alert" className="text-xs font-bold text-error">{erroDatas}</p>}
      <div className="space-y-2">
        <label htmlFor="aviso-clientes" className="text-[11px] font-bold uppercase text-on-surface-variant block">Aviso para os clientes (opcional)</label>
        <div className="flex flex-wrap gap-2">
          {CHIPS_AVISO.map((c) => <button key={c} type="button" className={chip(motivo === c)} onClick={() => setMotivo(c)}>{c}</button>)}
        </div>
        <textarea id="aviso-clientes" rows={2} maxLength={LIMITE_MOTIVO_PUBLICO} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={`${campo} py-2`} placeholder="Ex.: Recesso de fim de ano" />
        <p className="text-[11px] text-on-surface-variant text-right" aria-live="polite">{motivo.length}/{LIMITE_MOTIVO_PUBLICO}</p>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-on-surface flex gap-2" aria-label="Aviso que seus clientes verão">
          <span className="material-symbols-outlined text-amber-600 text-base" aria-hidden="true">event_busy</span>
          <span><strong>Aviso que seus clientes verão:</strong> Fechado em {periodo}{previa ? ` — ${previa}` : ''}</span>
        </div>
      </div>
      {impactados && <CardImpactados impactados={impactados} motivo={`Vou estar fechado em ${periodo}${previa ? ` (${previa})` : ''}.`} />}
      {erro && <p role="alert" className="text-xs font-bold text-error">{erro}</p>}
    </Folha>
  );
}

/** Atalhos da agenda: almoço de hoje (só no Modo Solo), fechar dias e os próximos fechamentos com "Reabrir" */
export function AgendaAtalhos({ setToastMessage }: { setToastMessage?: (m: string | null) => void }) {
  const { token } = useAuth();
  const { data: config } = useCompanyConfig(token);
  const { reabrir } = useAgendaAtalhos(token);
  const [aberto, setAberto] = useState<'almoco' | 'fechar' | null>(null);
  const [reabrindo, setReabrindo] = useState<AvisoFechado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  if (!config) return <div className="h-11 w-64 rounded-xl bg-surface-container animate-pulse" aria-hidden="true" />;
  const f = lerFuncionamento(config);
  const hoje = getLocalTodayString();
  const almocoHoje = funcionamentoNaData(f, hoje).almoco;
  const proximos = avisosDeFechamento(f, hoje, 60);
  const avisar = (m: string) => setToastMessage?.(m);

  const confirmarReabrir = async () => {
    if (!reabrindo) return;
    setErro(null);
    try {
      await reabrir.mutateAsync({ dataInicio: reabrindo.dataInicio, dataFim: reabrindo.dataFim });
      avisar(`Agenda reaberta em ${periodoBR(reabrindo)}.`);
      setReabrindo(null);
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível reabrir.');
    }
  };

  return (
    <div className="space-y-3 min-w-0">
      <div className="flex flex-wrap gap-2">
        {config.modoSolo && (
          <button type="button" className={botaoAtalho} onClick={() => setAberto('almoco')}>
            <span className="material-symbols-outlined text-base text-primary" aria-hidden="true">restaurant</span>
            {almocoHoje ? `Almoço ${horaCurta(almocoHoje.inicio)}–${horaCurta(almocoHoje.fim)}` : 'Almoço: sem pausa hoje'}
          </button>
        )}
        <button type="button" className={botaoAtalho} onClick={() => setAberto('fechar')}>
          <span className="material-symbols-outlined text-base text-primary" aria-hidden="true">event_busy</span>
          Fechar dias
        </button>
      </div>
      {proximos.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Próximos dias fechados">
          {proximos.map((a) => (
            <li key={a.dataInicio} className="inline-flex items-center gap-2 rounded-full border border-outline-variant/30 bg-surface-container pl-3 text-xs text-on-surface">
              <span className="font-bold">Fechado {periodoBR(a)}</span>{a.motivoPublico && <span className="text-on-surface-variant truncate max-w-[10rem]">{a.motivoPublico}</span>}
              <button type="button" onClick={() => setReabrindo(a)} className="min-h-[44px] px-3 rounded-full font-bold text-primary hover:bg-primary/10">Reabrir data</button>
            </li>
          ))}
        </ul>
      )}
      {aberto === 'almoco' && <ModalAlmoco aoFechar={() => setAberto(null)} avisar={avisar} faixaAtual={almocoHoje} />}
      {aberto === 'fechar' && <ModalFecharDias aoFechar={() => setAberto(null)} avisar={avisar} />}
      <ConfirmDialog
        open={reabrindo !== null}
        title="Reabrir a agenda?"
        description={reabrindo ? `Os clientes voltam a poder marcar em ${periodoBR(reabrindo)}.` : undefined}
        confirmLabel="Reabrir" confirmingLabel="Reabrindo..." icon="event_available" tone="primary"
        isSubmitting={reabrir.isPending} onConfirm={confirmarReabrir} onClose={() => { setReabrindo(null); setErro(null); }}
      >
        {erro && <p role="alert" className="text-xs font-bold text-error mb-4">{erro}</p>}
      </ConfirmDialog>
    </div>
  );
}
