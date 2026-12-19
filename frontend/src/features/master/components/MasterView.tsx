import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { KoreLogo } from '../../../components/KoreMarca';
import { gravarSessaoDoLogin } from '../../../AuthContext';
import { ErroMaster, chamarMaster, sairMaster, tokenMaster, type CatalogoMaster, type EmpresaMaster, type ResumoMaster } from '../masterApi';
import { reais, PRIMARIO, SECUNDARIO, CAMPO, CARTAO, NUM, MODULOS, testeVencido, rotuloStatus, STATUS_PONTO, linkAgendamento, linkLogin, copiar, mensagem, Aviso } from './comum';
import { useTemaKore, BotaoTema } from './TemaMaster';
import { LoginMaster } from './LoginMaster';
import { CriarEmpresaModal } from './CriarEmpresaModal';
import { type AbaGerenciar, GerenciarEmpresaModal } from './GerenciarEmpresaModal';
import { type Atividade, SecaoAtividade, SecaoSeguranca, SaudeSistema } from './SecoesMaster';

// Menu ⋯ da linha: copiar link, abrir login, entrar no painel (suporte), suspender/reativar
function MenuAcoes({ empresa, onGerenciar, onCopiar, onAlternar, onEntrar }: { empresa: EmpresaMaster; onGerenciar: () => void; onCopiar: () => void; onAlternar: () => void; onEntrar: () => void }) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (!raiz.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);
  const item = 'w-full min-h-[38px] px-3 text-left text-sm rounded-md hover:bg-[var(--k-hover)] flex items-center gap-2';
  return (
    <div ref={raiz} className="relative">
      <button type="button" aria-label={`Mais ações de ${empresa.nome}`} aria-haspopup="menu" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}
        className="h-10 w-10 inline-flex items-center justify-center rounded-md border border-[var(--k-borda)] text-[var(--k-suave)] hover:text-[var(--k-texto)] hover:bg-[var(--k-hover)]">
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">more_horiz</span>
      </button>
      {aberto && (
        <div role="menu" className="entrar-suave absolute right-0 top-11 z-30 w-56 p-1 rounded-lg border border-[var(--k-borda)] bg-[var(--k-surf)] shadow-xl">
          <button type="button" role="menuitem" className={item} onClick={() => { setAberto(false); onGerenciar(); }}>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">tune</span>Gerenciar
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => { setAberto(false); onCopiar(); }}>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">link</span>Copiar link
          </button>
          {/* Suspensa: login e agendamento respondem como empresa inexistente, então nem oferece os links */}
          {empresa.status !== 'suspensa' && (<>
            <a role="menuitem" className={item} href={linkLogin(empresa.slug)} target="_blank" rel="noopener noreferrer" onClick={() => setAberto(false)}>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">open_in_new</span>Abrir login da empresa
            </a>
            <a role="menuitem" className={item} href={linkAgendamento(empresa.slug)} target="_blank" rel="noopener noreferrer" onClick={() => setAberto(false)}>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">event_available</span>Abrir agendamento
            </a>
          </>)}
          {empresa.contatoWhatsapp && (
            <a role="menuitem" className={item} href={`https://wa.me/55${empresa.contatoWhatsapp}`} target="_blank" rel="noopener noreferrer" onClick={() => setAberto(false)}>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">chat</span>WhatsApp
            </a>
          )}
          {empresa.status !== 'suspensa' && (
            <button type="button" role="menuitem" className={item} onClick={() => { setAberto(false); onEntrar(); }}>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">login</span>Entrar no painel
            </button>
          )}
          <button type="button" role="menuitem" className={item} onClick={() => { setAberto(false); onAlternar(); }}>
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{empresa.status === 'suspensa' ? 'play_circle' : 'pause_circle'}</span>
            {empresa.status === 'suspensa' ? 'Reativar' : 'Suspender'}
          </button>
        </div>
      )}
    </div>
  );
}

const FILTROS = [['ativa', 'Ativas'], ['trial', 'Trial'], ['suspensa', 'Suspensas'], ['todas', 'Todas']] as const;
type Filtro = (typeof FILTROS)[number][0];
type Secao = 'empresas' | 'atividade' | 'seguranca';
const SECOES: [Secao, string, string][] = [['empresas', 'Empresas', 'domain'], ['atividade', 'Atividade', 'history'], ['seguranca', 'Segurança (2FA)', 'shield_lock']];

export function MasterView() {
  const [tema, alternarTema, estiloTema] = useTemaKore();
  const [logado, setLogado] = useState(Boolean(tokenMaster()));
  const [resumo, setResumo] = useState<ResumoMaster | null>(null);
  const [empresas, setEmpresas] = useState<EmpresaMaster[]>([]);
  const [catalogo, setCatalogo] = useState<CatalogoMaster | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [gerenciandoId, setGerenciandoId] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<{ empresa: EmpresaMaster; acao: 'suspender' | 'reativar' } | null>(null);
  const [agindo, setAgindo] = useState(false);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('ativa');
  const [secao, setSecao] = useState<Secao>('empresas');
  const [gaveta, setGaveta] = useState(false);
  const [abaGerenciar, setAbaGerenciar] = useState<AbaGerenciar>('dados');
  const [atualizando, setAtualizando] = useState(false);
  const [versaoSaude, setVersaoSaude] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(null), 3200); return () => window.clearTimeout(t); }, [toast]);
  const gerenciar = (id: string, aba: AbaGerenciar = 'dados') => { setAbaGerenciar(aba); setGerenciandoId(id); };

  const carregar = useCallback(async () => {
    try {
      const [r, e, c] = await Promise.all([
        chamarMaster<ResumoMaster>('/resumo'), chamarMaster<EmpresaMaster[]>('/empresas'), chamarMaster<CatalogoMaster>('/planos'),
      ]);
      setResumo(r); setEmpresas(e); setCatalogo(c); setErro(null);
    } catch (err) {
      if (err instanceof ErroMaster && err.status === 401) setLogado(false);
      else setErro(mensagem(err, 'Falha ao carregar.'));
    }
  }, []);
  useEffect(() => { if (logado) void carregar(); }, [logado, carregar]);

  const contagem = useMemo(() => ({
    ativa: empresas.filter((e) => e.status === 'ativa').length, trial: empresas.filter((e) => e.status === 'trial').length,
    suspensa: empresas.filter((e) => e.status === 'suspensa').length, todas: empresas.length,
  }), [empresas]);
  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return empresas.filter((e) => (filtro === 'todas' || e.status === filtro) && (!termo || e.nome.toLowerCase().includes(termo) || e.slug.includes(termo)));
  }, [empresas, filtro, busca]);
  const gerenciando = empresas.find((e) => e.id === gerenciandoId) ?? null;
  const atualizar = async () => { setAtualizando(true); setVersaoSaude((v) => v + 1); await carregar(); setAtualizando(false); setToast('Dados atualizados.'); };
  const exportarCsv = () => {
    const campo = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const linhas = [['Nome', 'Slug', 'Status', 'Plano', 'Profissionais', 'MRR (R$)', 'WhatsApp'], ...visiveis.map((e) => [
      e.nome, e.slug, rotuloStatus(e), e.planoNome, e.resumo.profissionais.ativos, (e.resumo.totalCentavos / 100).toFixed(2).replace('.', ','), e.contatoWhatsapp ?? '',
    ])];
    // BOM: o Excel abre acentos certos; ";" é o separador do Excel em pt-BR
    const blob = new Blob(['\uFEFF' + linhas.map((l) => l.map(campo).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `empresas-${filtro}.csv`; a.click();
    URL.revokeObjectURL(a.href);
    setToast(`${visiveis.length} empresa(s) exportada(s).`);
  };

  if (!logado) return <div className="kore-master-scope" style={estiloTema}><LoginMaster onEntrar={() => setLogado(true)} tema={tema} alternarTema={alternarTema} /></div>;

  const executar = async () => {
    if (!confirmar) return;
    setAgindo(true);
    try {
      await chamarMaster(`/empresas/${confirmar.empresa.id}/${confirmar.acao}`, { method: 'POST', body: {} });
      setToast(confirmar.acao === 'suspender' ? `${confirmar.empresa.nome} suspensa.` : `${confirmar.empresa.nome} reativada.`);
      setConfirmar(null);
      await carregar();
    } catch (err) {
      setErro(mensagem(err, 'Falha na operação.'));
      setConfirmar(null);
    } finally {
      setAgindo(false);
    }
  };

  const metricas = resumo ? [
    ['Ativas', String(resumo.ativas)], ['Trial', String(resumo.trial)], ['Suspensas', String(resumo.suspensas)], ['MRR estimado', reais(resumo.mrrCentavos)],
  ] : [];
  const textoConfirmar = confirmar && {
    suspender: { t: `Suspender ${confirmar.empresa.nome}?`, d: 'A equipe perde o acesso na hora, o link de agendamento sai do ar e o WhatsApp é desconectado. Nenhum dado é apagado.', b: 'Suspender', tom: 'danger' as const },
    reativar: { t: `Reativar ${confirmar.empresa.nome}?`, d: 'O acesso da equipe e o link de agendamento voltam a funcionar.', b: 'Reativar', tom: 'primary' as const },
  }[confirmar.acao];

  const menu = (
    <nav aria-label="Central Master" className="flex flex-col h-full">
      <div className="h-14 px-4 flex items-center border-b border-[var(--k-borda)]">
        <span className="inline-flex flex-col leading-none gap-1">
          <KoreLogo tamanho="sm" />
          <span className="text-[10px] font-semibold tracking-[0.18em] text-[var(--k-suave)]">CENTRAL MASTER</span>
        </span>
      </div>
      <ul className="p-2 space-y-0.5 flex-1">
        {SECOES.map(([id, rotulo, icone]) => (
          <li key={id}>
            <button type="button" aria-current={secao === id ? 'page' : undefined} onClick={() => { setSecao(id); setGaveta(false); }}
              className={`relative w-full min-h-[38px] px-2.5 rounded-md text-sm inline-flex items-center gap-2.5 ${secao === id ? 'bg-[var(--k-hover)] text-[var(--k-texto)] font-medium' : 'text-[var(--k-suave)] hover:text-[var(--k-texto)] hover:bg-[var(--k-hover)]'}`}>
              {secao === id && <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded bg-[var(--k-acento)]" aria-hidden="true" />}
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{icone}</span>{rotulo}
            </button>
          </li>
        ))}
      </ul>
      <div className="px-2 pb-2">
        <a href="/kore" target="_blank" rel="noopener noreferrer" className="min-h-[36px] w-full px-2.5 gap-2 inline-flex items-center rounded-md text-sm text-[var(--k-suave)] hover:text-[var(--k-texto)] hover:bg-[var(--k-hover)]">
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">open_in_new</span>Ver Landing (/kore)
        </a>
      </div>
      <div className="p-2 space-y-3 border-t border-[var(--k-borda)]">
        <SaudeSistema key={versaoSaude} />
        <div className="space-y-0.5">
          <BotaoTema tema={tema} alternar={alternarTema} />
          <button type="button" onClick={() => { sairMaster(); setLogado(false); }}
            className="min-h-[36px] w-full px-2.5 gap-2 inline-flex items-center rounded-md text-sm text-[var(--k-suave)] hover:text-[var(--k-texto)] hover:bg-[var(--k-hover)]">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">logout</span>Sair
          </button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="kore-master-scope min-h-screen bg-[var(--k-bg)] text-[var(--k-texto)] lg:pl-60" style={estiloTema}>
      <aside className="hidden lg:block fixed inset-y-0 left-0 w-60 bg-[var(--k-surf)] border-r border-[var(--k-borda)]">{menu}</aside>
      {gaveta && (
        <div className="lg:hidden fixed inset-0 z-40">
          <button type="button" aria-label="Fechar menu" className="absolute inset-0 bg-black/60" onClick={() => setGaveta(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-[var(--k-surf)] border-r border-[var(--k-borda)]">{menu}</aside>
        </div>
      )}

      <header className="sticky top-0 z-20 h-14 bg-[var(--k-bg)]/90 backdrop-blur border-b border-[var(--k-borda)]">
        <div className="h-full max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button type="button" className="lg:hidden h-10 w-10 -ml-2 inline-flex items-center justify-center rounded-md hover:bg-[var(--k-hover)]" aria-label="Abrir menu" onClick={() => setGaveta(true)}>
              <span className="material-symbols-outlined" aria-hidden="true">menu</span>
            </button>
            <h1 className="text-sm font-semibold truncate">{SECOES.find(([id]) => id === secao)?.[1]}</h1>
          </div>
          {secao === 'empresas' && (
            <div className="flex items-center gap-2">
              <button type="button" className={SECUNDARIO} onClick={atualizar} disabled={atualizando} aria-label="Atualizar" title="Atualizar">
                <span className={`material-symbols-outlined text-[18px] ${atualizando ? 'animate-spin' : ''}`} aria-hidden="true">refresh</span><span className="hidden md:inline">Atualizar</span>
              </button>
              <button type="button" className={SECUNDARIO} onClick={exportarCsv} disabled={visiveis.length === 0} aria-label="Exportar CSV" title="Exportar CSV">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">download</span><span className="hidden md:inline">Exportar CSV</span>
              </button>
              <button type="button" className={PRIMARIO} onClick={() => setCriando(true)} disabled={!catalogo} aria-label="Criar Nova Empresa">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add</span><span className="hidden sm:inline">Criar Nova Empresa</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5 overflow-x-hidden">
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {aviso && <Aviso tom="ok">{aviso}</Aviso>}

        {secao === 'atividade' && <SecaoAtividade />}
        {secao === 'seguranca' && <SecaoSeguranca />}
        {secao === 'empresas' && (
          <>
            <section aria-label="Métricas" className={`${CARTAO} grid grid-cols-2 lg:grid-cols-4 divide-[var(--k-borda)] [&>*]:border-[var(--k-borda)] [&>*:nth-child(odd)]:border-r lg:[&>*]:border-r lg:[&>*:last-child]:border-r-0 [&>*:nth-child(-n+2)]:border-b lg:[&>*:nth-child(-n+2)]:border-b-0`}>
              {!resumo && [0, 1, 2, 3].map((i) => <div key={i} className="px-4 py-3 space-y-2" aria-hidden="true"><div className="skeleton h-3 w-16" /><div className="skeleton h-6 w-20" /></div>)}
              {metricas.map(([rotulo, valor]) => (
                <div key={rotulo} className="px-4 py-3">
                  <p className="text-xs text-[var(--k-suave)]">{rotulo}</p>
                  <p className={`text-xl font-semibold mt-0.5 ${NUM}`}>{valor}</p>
                </div>
              ))}
            </section>

            <section aria-labelledby="empresas-titulo" className="space-y-3">
              <h2 id="empresas-titulo" className="sr-only">Empresas</h2>
              <div className="flex flex-col-reverse sm:flex-row sm:items-end justify-between gap-3 border-b border-[var(--k-borda)]">
                <div role="tablist" aria-label="Filtrar por situação" className="flex gap-4 overflow-x-auto -mb-px">
                  {FILTROS.map(([id, rotulo]) => (
                    <button key={id} type="button" role="tab" aria-selected={filtro === id} onClick={() => setFiltro(id)}
                      className={`min-h-[44px] sm:min-h-[40px] text-sm whitespace-nowrap border-b ${filtro === id ? 'border-[var(--k-acento)] text-[var(--k-texto)] font-medium' : 'border-transparent text-[var(--k-suave)] hover:text-[var(--k-texto)]'}`}>
                      {rotulo} <span className={`${NUM} text-[var(--k-suave)]`}>{contagem[id]}</span>
                    </button>
                  ))}
                </div>
                <label className="relative w-full sm:w-64 sm:mb-2">
                  <span className="sr-only">Buscar empresa</span>
                  <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[18px] text-[var(--k-suave)]" aria-hidden="true">search</span>
                  <input autoComplete="off" type="search" className={`${CAMPO} pl-9`} placeholder="Buscar por nome ou slug" value={busca} onChange={(e) => setBusca(e.target.value)} />
                </label>
              </div>

              <div className={CARTAO}>
                <table className="w-full text-sm">
                  <thead className="hidden md:table-header-group sticky top-14 z-10 bg-[var(--k-surf)] [&_th:first-child]:rounded-tl-lg [&_th:last-child]:rounded-tr-lg text-xs text-[var(--k-suave)]">
                    <tr className="border-b border-[var(--k-borda)] [&>th]:font-medium [&>th]:px-4 [&>th]:py-2.5 [&>th]:text-left">
                      <th>Empresa</th><th>Status</th><th>Plano</th><th className="!text-right">Profissionais</th><th className="!text-right">MRR</th><th className="!text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--k-borda)]">
                    {!resumo && !erro && [0, 1, 2].map((i) => <tr key={i} aria-hidden="true"><td colSpan={6} className="p-4"><div className="skeleton h-5 w-full" /></td></tr>)}
                    {resumo && visiveis.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-[var(--k-suave)]">Nenhuma empresa aqui.</td></tr>}
                    {visiveis.map((e) => (
                      <tr key={e.id} data-testid={`empresa-${e.slug}`} className="scroll-mt-28 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 p-3 md:table-row md:p-0 hover:bg-[var(--k-hover)] [&>td]:md:px-4 [&>td]:md:py-3 [&>td]:align-middle">
                        <td className="min-w-0">
                          <p className="font-medium break-words">{e.nome}</p>
                          <p className={`text-xs text-[var(--k-suave)] ${NUM} break-all`}>/{e.slug}{!e.proprietario && <> · <button type="button" className="text-[var(--k-perigo)] font-sans underline underline-offset-2 hover:no-underline" onClick={() => gerenciar(e.id, 'usuarios')} disabled={!catalogo} title="Criar o proprietário">sem proprietário</button></>}</p>
                          {e.contatoWhatsapp && (
                            <a href={`https://wa.me/55${e.contatoWhatsapp}`} target="_blank" rel="noopener noreferrer" data-testid="contato-whatsapp"
                              className="mt-0.5 inline-flex min-h-[32px] items-center text-xs text-[var(--k-texto)] underline underline-offset-2">
                              WhatsApp {e.contatoWhatsapp.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3')}
                            </a>
                          )}
                        </td>
                        <td className="justify-self-end md:justify-self-auto whitespace-nowrap">
                          <span className="inline-flex items-center gap-2 text-sm">
                            <span className="h-2 w-2 rounded-full" style={{ background: testeVencido(e) ? '#71717A' : STATUS_PONTO[e.status] ?? '#71717A' }} aria-hidden="true" />{rotuloStatus(e)}
                          </span>
                        </td>
                        <td className="col-span-2 md:col-span-1 text-xs md:text-sm">
                          <span className="md:block">{e.planoNome}</span>
                          <span className="ml-2 md:ml-0 inline-flex gap-1 md:mt-1" aria-label={`Módulos: ${MODULOS.filter(([c]) => e[c]).map(([, n]) => n).join(', ') || 'nenhum'}`}>
                            {MODULOS.map(([c, n, sigla]) => (
                              <span key={c} title={n} className={`${NUM} text-[10px] px-1 rounded border ${e[c] ? 'border-[var(--k-borda)] text-[var(--k-texto)]' : 'border-transparent text-[var(--k-suave)] line-through opacity-50'}`}>{sigla}</span>
                            ))}
                          </span>
                        </td>
                        <td className={`text-xs md:text-sm md:text-right ${NUM}`}>
                          <span className="md:hidden text-[var(--k-suave)] font-sans">Prof. </span>{e.resumo.profissionais.ativos}{e.resumo.profissionais.limite ? ` / ${e.resumo.profissionais.limite}` : ''}
                        </td>
                        <td className={`text-xs md:text-sm text-right ${NUM}`}>
                          {e.resumo.totalCentavos === 0 ? <span className="font-sans text-[var(--k-suave)]">Cortesia</span> : reais(e.resumo.totalCentavos)}
                        </td>
                        <td className="col-span-2 md:col-span-1">
                          <div className="flex justify-end gap-2">
                            <button type="button" className={SECUNDARIO} onClick={() => gerenciar(e.id)} disabled={!catalogo}>Gerenciar</button>
                            {e.status !== 'suspensa' && <a className={SECUNDARIO} href={linkLogin(e.slug)} target="_blank" rel="noopener noreferrer" aria-label={`Abrir o login de ${e.nome} em nova aba`} title="Abrir login da empresa">
                              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">login</span>
                            </a>}
                            <MenuAcoes empresa={e} onGerenciar={() => gerenciar(e.id)}
                              onCopiar={async () => setToast((await copiar(linkAgendamento(e.slug))) ? `Link de ${e.nome} copiado.` : linkAgendamento(e.slug))}
                              onAlternar={() => setConfirmar({ empresa: e, acao: e.status === 'suspensa' ? 'reativar' : 'suspender' })}
                              onEntrar={async () => {
                                // Abre a aba já no clique (senão o navegador bloqueia o pop-up) e só depois pede a sessão
                                const aba = window.open('about:blank', '_blank');
                                try {
                                  gravarSessaoDoLogin(await chamarMaster(`/empresas/${e.id}/acessar`, { method: 'POST', body: {} }));
                                  if (aba) aba.location.href = '/'; else window.location.href = '/';
                                } catch (err) {
                                  aba?.close();
                                  setErro(err instanceof Error ? err.message : 'Não foi possível entrar no painel.');
                                }
                              }} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>

      {criando && catalogo && <CriarEmpresaModal catalogo={catalogo} onClose={() => setCriando(false)} onCriada={() => void carregar()} />}
      {gerenciando && catalogo && (
        <GerenciarEmpresaModal
          key={gerenciando.id} empresa={gerenciando} catalogo={catalogo} abaInicial={abaGerenciar}
          onClose={() => setGerenciandoId(null)} onMudou={() => void carregar()}
          onExcluida={() => { setGerenciandoId(null); setAviso(`${gerenciando.nome} foi excluída.`); void carregar(); }}
        />
      )}
      {toast && (
        <div role="status" className="entrar-suave fixed bottom-4 right-4 z-50 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--k-borda)] bg-[var(--k-surf)] px-4 py-3 text-sm shadow-xl inline-flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px] text-[var(--k-acento)]" aria-hidden="true">check_circle</span>{toast}
        </div>
      )}
      <ConfirmDialog
        open={confirmar !== null}
        title={textoConfirmar?.t ?? ''}
        description={textoConfirmar?.d}
        confirmLabel={textoConfirmar?.b}
        confirmingLabel="Aguarde..."
        tone={textoConfirmar?.tom}
        isSubmitting={agindo}
        onConfirm={executar}
        onClose={() => setConfirmar(null)}
      />
    </div>
  );
}
