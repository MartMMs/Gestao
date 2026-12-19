import { formatarDataHoraBR } from '@shared/datasBR';
import { Carregando } from '../../../components/Carregando';
import { formatarDataBR } from '@shared/datasBR';
import React, { useMemo, useState } from 'react';
import { formatarReais } from '../../../utils/formatters';
import { motion } from 'motion/react';
import { isApiError, useAtendimentosDoRelatorio, useAuditoria, useRelatorioFinanceiro, type RelatorioFinanceiro } from '../../../api';
import { useAuth } from '../../../AuthContext';
import { periodoRapido } from '../../../utils/periodos';
import { AcessosHistoricoClientes } from './AcessosHistoricoClientes';


// CSV com ponto e vírgula e vírgula decimal: abre direto no Excel em português
const baixarCsv = (relatorio: RelatorioFinanceiro) => {
  const numero = (v: number) => v.toFixed(2).replace('.', ',');
  // Campo começando com = + - @ vira fórmula no Excel: o apóstrofo força texto
  const texto = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const cabecalho = ['Profissional', 'Atendimentos concluídos', 'Faturamento', ...(relatorio.usarComissao ? ['Comissão'] : []), 'Ticket médio', 'Faltas', 'Sem baixa', 'Cancelados'];
  const linhas = relatorio.profissionais.map((p) => [
    texto(p.nome + (p.ativo ? '' : ' (desligado)')), String(p.concluidos), numero(p.faturamento),
    ...(relatorio.usarComissao ? [numero(p.comissao)] : []), numero(p.ticketMedio), String(p.faltas), String(p.semBaixa), String(p.cancelados),
  ]);
  const conteudo = [cabecalho.map(texto), ...linhas].map((l) => l.join(';')).join('\r\n');
  const blob = new Blob([`﻿${conteudo}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `relatorio-financeiro-${relatorio.periodo.de}-a-${relatorio.periodo.ate}.csv`;
  link.click();
  URL.revokeObjectURL(url);
};

const STATUS_ROTULO: Record<string, string> = { completed: 'Concluído', no_show: 'Falta', cancelled: 'Cancelado', sem_baixa: 'Sem baixa' };

const ACAO_ROTULO: Record<string, string> = {
  'servico.criado': 'Serviço criado',
  'servico.alterado': 'Serviço alterado',
  'plataforma.acesso_suporte': 'Suporte entrou no painel',
  'plataforma.perfil': 'Slogan ou palavras alterados pelo suporte',
  'plataforma.modo_solo': 'Modo Solo alterado pelo suporte',
  'equipe.conta_criada': 'Conta da equipe criada',
  'equipe.acesso_alterado': 'Acesso de alguém da equipe alterado',
  'equipe.conta_removida': 'Conta da equipe removida',
  'servico.tirado_de_linha': 'Serviço tirado de linha',
  'servico.reativado': 'Serviço voltou ao catálogo',
  'servico.excluido': 'Serviço excluído',
  'totem.cobranca': 'Cobrança do totem',
  'empresa.comissao': 'Comissão da empresa',
  'empresa.anamnese': 'Exigência de anamnese',
  'empresa.habilidades': 'Exigência de habilidades nos agendamentos',
  'habilidade.criada': 'Habilidade criada',
  'habilidade.alterada': 'Habilidade renomeada',
  'habilidade.reativada': 'Habilidade reativada',
  'habilidade.arquivada': 'Habilidade arquivada',
  'empresa.horario': 'Horário de funcionamento',
  'empresa.modo_solo': 'Modo Solo',
  'empresa.meu_horario': 'Meu Horário',
  'cliente.anamnese': 'Ficha de anamnese',
  'formulario.anamnese': 'Formulário de anamnese alterado',
  'formulario.preset': 'Modelo de formulário do segmento carregado',
  'agendamento.reaberto': 'Atendimento reaberto',
  'agendamento.realocado': 'Atendimento realocado',
  'agendamento.valores': 'Valor do atendimento alterado',
  'agendamento.excluido': 'Atendimento excluído',
  'escala.ausencia.remover': 'Ausência removida da escala',
  'conta.senha': 'Troca de senha',
  'whatsapp.conectar': 'WhatsApp conectado',
  'plataforma.criar_empresa': 'Conta criada pelo suporte da plataforma',
  'plataforma.editar_plano': 'Plano alterado pelo suporte',
  'plataforma.suspender': 'Acesso suspenso pelo suporte',
  'plataforma.reativar': 'Acesso reativado pelo suporte',
  'plataforma.senha_proprietario': 'Senha do proprietário redefinida pelo suporte',
  'plataforma.aparencia_login': 'Tela de login alterada pelo suporte',
  'plataforma.criar_usuario': 'Usuário criado pelo suporte',
  'plataforma.editar_usuario': 'Usuário alterado pelo suporte',
  'plataforma.senha_usuario': 'Senha de usuário redefinida pelo suporte',
  'whatsapp.desconectar': 'WhatsApp desconectado',
  'whatsapp.mensagens': 'Mensagens de lembrete (WhatsApp)',
};

const CAMPO_ROTULO: Record<string, string> = {
  preco: 'preço',
  comissaoPercentual: 'comissão (%)',
  nome: 'nome',
  duracao: 'duração (min)',
  ativo: 'ativo',
  exigirPagamento: 'cobrança online',
  percentualSinal: 'sinal (%)',
  usarComissao: 'usar comissão',
  exigirAnamnese: 'exigir ficha de anamnese',
  exigenciaHabilidades: 'exigir habilidades',
  ativa: 'ativa',
  modoElegibilidade: 'quem pode atender',
  habilidadesPermitidas: 'habilidades exigidas',
  fichaAnamnese: 'ficha preenchida',
  existe: 'existe',
  status: 'situação',
  valorTotal: 'valor',
  valorComissao: 'comissão',
  profissional: 'profissional',
  horaAbertura: 'abertura',
  horaFechamento: 'fechamento',
  horaLimiteAgendamento: 'último horário',
  diasFuncionamento: 'dias de funcionamento',
  diasEspeciais: 'dias especiais e fechados',
  modoSolo: 'Modo Solo',
  meuHorario: 'Meu Horário',
  almocosDoDia: 'almoço do dia',
  antecedenciaMinimaMinutos: 'antecedência mínima (min)',
  permitirPassarFechamento: 'último encaixe pode passar do fechamento',
  conectado: 'conectado',
  quantidade: 'modelos configurados',
  pedeConfirmacao: 'pedir confirmação',
  trocarSenha: 'senha provisória pendente',
  motivo: 'motivo',
  inicio: 'início',
  fim: 'fim',
  dias: 'dias',
  versao: 'versão do formulário',
  ativos: 'perguntas ativas',
  arquivados: 'perguntas arquivadas',
  fichaFormulario: 'ficha do formulário',
};

const valorLegivel = (campo: string, v: unknown) => {
  if (v === true) return 'sim';
  if (v === false) return 'não';
  if (v === null || v === undefined) return '—';
  if ((campo === 'preco' || campo === 'valorTotal' || campo === 'valorComissao') && typeof v === 'number') return formatarReais(v);
  if (campo === 'status') return v === 'scheduled' ? 'Agendado' : STATUS_ROTULO[String(v)] ?? String(v);
  if (campo === 'exigenciaHabilidades') return ({ sempre: 'exigir sempre', apenas_totem: 'só no totem', desligado: 'desligado' } as Record<string, string>)[String(v)] ?? String(v);
  if (campo === 'modoElegibilidade') return ({ livre: 'qualquer profissional', cargo: 'por cargo', habilidade: 'por habilidade', profissional: 'profissionais escolhidos' } as Record<string, string>)[String(v)] ?? String(v);
  // Listas de horários em texto: "Seg 09:00–18:00 (almoço 12:00–13:00)", "25/12 fechado (Feriado)", "15/12 sem almoço"
  const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  if (campo === 'meuHorario' && Array.isArray(v)) {
    return v.map((h, i) => `${['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][i]} ${h?.aberto ? `${h.inicio}–${h.fim}${h.almocoInicio ? ` (almoço ${h.almocoInicio}–${h.almocoFim})` : ''}` : 'fechado'}`).join('; ') || 'nenhum';
  }
  if (campo === 'almocosDoDia' && Array.isArray(v)) {
    return v.map((a) => `${dm(String(a?.data))} ${a?.inicio ? `${a.inicio}–${a.fim}` : 'sem almoço'}`).join('; ') || 'nenhum';
  }
  if (campo === 'diasEspeciais' && Array.isArray(v)) {
    return v.map((d) => `${dm(String(d?.data))} ${d?.fechado ? 'fechado' : `${d?.abertura}–${d?.fechamento}`}${d?.motivo ? ` (${d.motivo})` : ''}`).join('; ') || 'nenhum';
  }
  if (Array.isArray(v)) return v.length ? v.join(', ') : 'nenhuma';
  return String(v);
};

// Atendimentos de um profissional no período, para conferir o fechamento
function DetalheProfissional({ colaboradorId, de, ate, usarComissao }: { colaboradorId: string; de: string; ate: string; usarComissao: boolean }) {
  const { token } = useAuth();
  const { data, isLoading, error } = useAtendimentosDoRelatorio(token, colaboradorId, de, ate);
  if (isLoading) return <Carregando rotulo="Carregando atendimentos" className="p-3" />;
  if (error) return <p className="text-xs text-error p-3">{isApiError(error) ? error.message : 'Não foi possível carregar os atendimentos.'}</p>;
  if (!data?.atendimentos.length) return <p className="text-xs text-on-surface-variant p-3">Nenhum atendimento no período.</p>;
  return (
    <>
    {data.truncado && (
      <p role="status" className="text-xs text-amber-700 dark:text-amber-300 px-3 pt-2">
        Mostrando os {data.limite} primeiros atendimentos do período: a soma desta lista fica menor que o total da linha. Escolha um período menor para conferir tudo.
      </p>
    )}
    <table className="w-full text-xs">
      <thead className="text-[11px] uppercase tracking-widest text-on-surface-variant">
        <tr>
          <th className="text-left py-2 px-3">Data</th>
          <th className="text-left py-2 px-3">Cliente</th>
          <th className="text-left py-2 px-3">Serviços</th>
          <th className="text-left py-2 px-3">Situação</th>
          <th className="text-right py-2 px-3">Valor</th>
          {usarComissao && <th className="text-right py-2 px-3">Comissão</th>}
        </tr>
      </thead>
      <tbody>
        {data.atendimentos.map((a) => (
          <tr key={a.id} className="border-t border-outline-variant/10">
            <td className="py-2 px-3 tabular-nums">{formatarDataBR(a.data)} {a.horario}</td>
            <td className="py-2 px-3">{a.cliente} <span className="font-mono text-on-surface-variant">#{a.clienteCodigo}</span></td>
            <td className="py-2 px-3">{a.servicos.join(', ')}</td>
            <td className="py-2 px-3">
              {STATUS_ROTULO[a.status] ?? a.status}
              {a.status === 'sem_baixa' && <span className="block text-[11px] text-on-surface-variant">Conclua ou marque falta na agenda</span>}
            </td>
            <td className="py-2 px-3 text-right tabular-nums">{formatarReais(a.valor)}</td>
            {usarComissao && <td className="py-2 px-3 text-right tabular-nums">{formatarReais(a.comissao)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
    </>
  );
}

// Histórico de alterações sensíveis (só o administrador vê)
function HistoricoAlteracoes() {
  const { token } = useAuth();
  const { data, isLoading, error, refetch } = useAuditoria(token, true);
  return (
    <div className="bg-surface-container-lowest border border-outline-variant/10 rounded-3xl p-5">
      <h3 className="text-sm font-bold uppercase tracking-widest text-on-surface-variant mb-1">Histórico de alterações</h3>
      <p className="text-xs text-on-surface-variant mb-3">Serviços, preços, horários, cobrança do totem, WhatsApp, escala e alterações de conta: quem mudou e quando.</p>
      {isLoading && <Carregando />}
      {error && (
        <p role="alert" className="text-xs text-error">
          Não foi possível carregar o histórico.{' '}
          <button type="button" onClick={() => refetch()} className="font-bold underline">Tentar de novo</button>
        </p>
      )}
      {data && data.length === 0 && <p className="text-xs text-on-surface-variant">Nenhuma alteração registrada ainda.</p>}
      <ul className="divide-y divide-outline-variant/10">
        {data?.map((r) => (
          <li key={r.id} className="py-2 text-xs">
            <div className="flex flex-wrap justify-between gap-2">
              <span className="font-bold text-on-surface">{ACAO_ROTULO[r.acao] ?? r.acao} · {r.alvo}</span>
              <span className="text-on-surface-variant">{formatarDataHoraBR(r.criadoEm)} · {r.usuarioNome}</span>
            </div>
            <p className="text-on-surface-variant mt-0.5">
              {Object.keys(r.depois ?? {}).map((campo) => (
                `${CAMPO_ROTULO[campo] ?? campo}: ${valorLegivel(campo, r.antes?.[campo])} → ${valorLegivel(campo, r.depois?.[campo])}`
              )).join(' · ')}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RelatorioFinanceiroTab() {
  const { token, currentUser } = useAuth();
  const [periodo, setPeriodo] = useState(() => periodoRapido('mes'));
  const [aberto, setAberto] = useState<string | null>(null);
  const alternar = (id: string) => setAberto((atual) => (atual === id ? null : id));
  const { data, isLoading, isFetching, error } = useRelatorioFinanceiro(token, periodo.de, periodo.ate);
  const maiorFaturamento = useMemo(() => Math.max(1, ...(data?.profissionais.map((p) => p.faturamento) ?? [])), [data]);

  const cartoes = data ? [
    { rotulo: 'Faturamento', valor: formatarReais(data.totais.faturamento), icone: 'payments' },
    ...(data.usarComissao ? [
      { rotulo: 'Comissões', valor: formatarReais(data.totais.comissao), icone: 'percent' },
      { rotulo: 'Líquido (após comissões)', valor: formatarReais(data.totais.liquido), icone: 'account_balance_wallet' },
    ] : []),
    { rotulo: 'Atendimentos concluídos', valor: String(data.totais.concluidos), icone: 'task_alt' },
    { rotulo: 'Faltas', valor: String(data.totais.faltas), icone: 'person_off' },
    { rotulo: 'Sem baixa', valor: String(data.totais.semBaixa), icone: 'pending_actions' },
    { rotulo: 'Cancelados', valor: String(data.totais.cancelados), icone: 'event_busy' },
  ] : [];

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-headline text-on-surface">Relatório financeiro</h2>
          <p className="text-sm text-on-surface-variant">
            {data ? `Faturamento${data.usarComissao ? ' e comissão' : ''} por profissional` : 'Faturamento por profissional'}, com os valores gravados em cada atendimento concluído. Clique num profissional para ver os atendimentos.
          </p>
        </div>
        <div className="flex flex-wrap items-end justify-end gap-3">
          <div className="flex flex-wrap items-end gap-2">
          {([['mes', 'Este mês'], ['mesPassado', 'Mês passado'], ['30dias', 'Últimos 30 dias']] as const).map(([tipo, rotulo]) => {
            const atalho = periodoRapido(tipo);
            const ativo = atalho.de === periodo.de && atalho.ate === periodo.ate;
            return (
            <button key={tipo} type="button" aria-pressed={ativo} onClick={() => setPeriodo(atalho)} className={`h-10 px-3 rounded-xl text-[11px] font-bold uppercase tracking-wide ${ativo ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant hover:text-primary'}`}>
              {rotulo}
            </button>
            );
          })}
          </div>
          <div className="flex flex-wrap items-end gap-3">
          <label className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant">
            De
            <input type="date" value={periodo.de} max={periodo.ate} onChange={(e) => e.target.value && setPeriodo((p) => ({ ...p, de: e.target.value }))} className="block mt-1 h-10 bg-surface-container-lowest border border-outline-variant/20 rounded-xl px-2 text-sm normal-case" />
          </label>
          <label className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant">
            Até
            <input type="date" value={periodo.ate} min={periodo.de} onChange={(e) => e.target.value && setPeriodo((p) => ({ ...p, ate: e.target.value }))} className="block mt-1 h-10 bg-surface-container-lowest border border-outline-variant/20 rounded-xl px-2 text-sm normal-case" />
          </label>
          <button type="button" disabled={!data || data.profissionais.length === 0} onClick={() => data && baixarCsv(data)} title={data && data.profissionais.length === 0 ? 'Sem atendimentos no período' : undefined} className="h-10 px-4 rounded-xl text-[11px] font-bold uppercase tracking-wide bg-primary text-on-primary disabled:opacity-50 flex items-center gap-1">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">download</span> Exportar planilha
          </button>
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-sm text-error">
          {isApiError(error) ? error.message : 'Não foi possível carregar o relatório.'}
        </p>
      )}
      {/* Primeira carga: spinner; recarga em segundo plano (agenda mudou): aviso discreto, os números atuais ficam na tela */}
      {isLoading ? (
        <Carregando rotulo="Carregando relatório" linhas={5} className="py-6" />
      ) : isFetching && (
        <p role="status" className="flex items-center gap-1 text-xs text-on-surface-variant">
          <span className="material-symbols-outlined animate-spin text-[14px]" aria-hidden="true">progress_activity</span>
          Atualizando...
        </p>
      )}

      {data && (
        <>
          <p className="text-xs text-on-surface-variant">Período: {formatarDataBR(data.periodo.de)} a {formatarDataBR(data.periodo.ate)}</p>
          {data.totais.semBaixa > 0 && (
            <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-on-surface">
              {data.totais.semBaixa === 1 ? '1 atendimento' : `${data.totais.semBaixa} atendimentos`} sem baixa no período: o horário passou e
              ninguém concluiu nem marcou falta. Eles ficam fora do faturamento e da comissão até você concluir ou marcar falta na agenda.
            </p>
          )}
          <div className={`grid gap-3 ${cartoes.length <= 5 ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5' : 'grid-cols-2 md:grid-cols-3 xl:grid-cols-7'}`}>
            {cartoes.map((c) => (
              <div key={c.rotulo} className="bg-surface-container-lowest border border-outline-variant/10 rounded-2xl p-4">
                <span className="material-symbols-outlined text-primary text-[20px]">{c.icone}</span>
                <p className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant mt-1">{c.rotulo}</p>
                <p className="text-lg font-bold text-on-surface tabular-nums">{c.valor}</p>
              </div>
            ))}
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant/10 rounded-3xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-container-low text-[11px] uppercase tracking-widest text-on-surface-variant">
                <tr>
                  <th className="text-left py-3 px-4">Profissional</th>
                  <th className="text-right py-3 px-4">Concluídos</th>
                  <th className="text-left py-3 px-4">Faturamento</th>
                  {data.usarComissao && <th className="text-right py-3 px-4">Comissão</th>}
                  <th className="text-right py-3 px-4">Ticket médio</th>
                  <th className="text-right py-3 px-4">Faltas</th>
                  <th className="text-right py-3 px-4" title="Horário passou sem concluir nem marcar falta">Sem baixa</th>
                  <th className="text-right py-3 px-4">Cancelados</th>
                </tr>
              </thead>
              <tbody>
                {data.profissionais.length === 0 && (
                  <tr><td colSpan={8} className="py-6 px-4 text-center text-on-surface-variant">Nenhum atendimento concluído, falta ou cancelamento no período.</td></tr>
                )}
                {data.profissionais.map((p) => (
                  <React.Fragment key={p.colaboradorId}>
                  {/* A linha inteira é atalho do mouse; o botão no nome é o controle (teclado e leitor de tela) */}
                  <tr
                    className="border-t border-outline-variant/10 cursor-pointer hover:bg-surface-container-low"
                    onClick={() => alternar(p.colaboradorId)}
                  >
                    <td className="py-3 px-4 font-medium text-on-surface">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); alternar(p.colaboradorId); }}
                        aria-expanded={aberto === p.colaboradorId}
                        aria-controls={`detalhe-${p.colaboradorId}`}
                        className="text-left rounded hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <span className="material-symbols-outlined text-[16px] align-middle mr-1 text-on-surface-variant" aria-hidden="true">{aberto === p.colaboradorId ? 'expand_less' : 'expand_more'}</span>
                        {p.nome}
                      </button>
                      {!p.ativo && <span className="ml-2 text-[11px] uppercase text-on-surface-variant">desligado</span>}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">{p.concluidos}</td>
                    <td className="py-3 px-4 min-w-48">
                      <div className="flex items-center gap-2">
                        <div
                          className={`h-2 rounded-full ${p.faturamento > 0 ? 'bg-primary/70' : 'bg-outline-variant/30'}`}
                          style={{ width: p.faturamento > 0 ? `${Math.max(4, (p.faturamento / maiorFaturamento) * 100)}%` : '0.5rem', maxWidth: '8rem' }}
                        />
                        <span className={`tabular-nums ${p.faturamento > 0 ? 'text-on-surface' : 'text-on-surface-variant'}`}>{formatarReais(p.faturamento)}</span>
                      </div>
                    </td>
                    {data.usarComissao && <td className="py-3 px-4 text-right tabular-nums">{formatarReais(p.comissao)}</td>}
                    <td className="py-3 px-4 text-right tabular-nums">{formatarReais(p.ticketMedio)}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{p.faltas}</td>
                    <td className={`py-3 px-4 text-right tabular-nums ${p.semBaixa > 0 ? 'font-bold text-amber-700 dark:text-amber-300' : ''}`}>{p.semBaixa}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{p.cancelados}</td>
                  </tr>
                  {aberto === p.colaboradorId && (
                    <tr id={`detalhe-${p.colaboradorId}`} className="bg-surface-container-low/50">
                      <td colSpan={8} className="p-2">
                        <DetalheProfissional colaboradorId={p.colaboradorId} de={periodo.de} ate={periodo.ate} usarComissao={data.usarComissao} />
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {data.servicos.length > 0 && (
            <div className="bg-surface-container-lowest border border-outline-variant/10 rounded-3xl p-5">
              <h3 className="text-sm font-bold uppercase tracking-widest text-on-surface-variant mb-3">Serviços mais vendidos</h3>
              <ul className="space-y-2">
                {data.servicos.slice(0, 10).map((s) => (
                  <li key={s.nome} className="flex justify-between gap-3 text-sm">
                    <span className="text-on-surface truncate">{s.nome} <span className="text-on-surface-variant">· {s.quantidade}x</span></span>
                    <span className="tabular-nums text-on-surface">{formatarReais(s.faturamento)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {currentUser?.role === 'supervisor' && <HistoricoAlteracoes />}
      <AcessosHistoricoClientes />
    </motion.div>
  );
}
