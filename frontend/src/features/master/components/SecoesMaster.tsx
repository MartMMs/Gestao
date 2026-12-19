import React, { useEffect, useState } from 'react';
import { chamarMaster } from '../masterApi';
import { SECUNDARIO, CAMPO, CARTAO, NUM, mensagem, Aviso } from './comum';

// Atividade: ações do Super Admin (gravadas na auditoria de cada empresa)
const ACAO_ROTULO: Record<string, string> = {
  criar_empresa: 'Empresa criada', editar_plano: 'Plano ou dados alterados', suspender: 'Empresa suspensa', acesso_suporte: 'Suporte entrou no painel', perfil: 'Slogan ou palavras alterados', reativar: 'Empresa reativada',
  senha_proprietario: 'Senha do proprietário redefinida', aparencia_login: 'Tela de login alterada', modo_solo: 'Modo Solo alterado', criar_usuario: 'Usuário criado',
  editar_usuario: 'Usuário editado', senha_usuario: 'Senha de usuário redefinida',
};
export type Atividade = { id: string; acao: string; criadoEm: string; empresa: { nome: string; slug: string } | null };
const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function SecaoAtividade() {
  const [itens, setItens] = useState<Atividade[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => { chamarMaster<Atividade[]>('/atividade').then(setItens).catch((e) => setErro(mensagem(e, 'Falha ao carregar.'))); }, []);
  return (
    <section aria-labelledby="atividade-titulo" className="space-y-4">
      <div>
        <h2 id="atividade-titulo" className="text-lg font-semibold tracking-tight">Atividade</h2>
        <p className="text-sm text-[var(--k-suave)]">Últimas 100 ações da Central Master. Cada uma também fica no histórico da própria empresa.</p>
      </div>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <ol className={`${CARTAO} divide-y divide-[var(--k-borda)]`}>
        {itens === null && !erro && <li className="p-4 space-y-2" aria-label="Carregando"><div className="skeleton h-4 w-2/3" /><div className="skeleton h-4 w-1/2" /></li>}
        {itens?.length === 0 && <li className="p-4 text-sm text-[var(--k-suave)]">Nenhuma ação registrada ainda.</li>}
        {itens?.map((a) => (
          <li key={a.id} data-testid="atividade-item" className="px-4 py-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 items-baseline">
            <p className="text-sm font-medium">{ACAO_ROTULO[a.acao] ?? a.acao}</p>
            <time dateTime={a.criadoEm} className={`text-xs text-[var(--k-suave)] ${NUM} row-span-2`}>{dataHora(a.criadoEm)}</time>
            <p className="text-xs text-[var(--k-suave)] break-all">{a.empresa ? <>{a.empresa.nome} · <span className={NUM}>/{a.empresa.slug}</span></> : 'Empresa excluída'}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

type Eu = { nome: string; email: string; totpAtivo: boolean };
export function SecaoSeguranca() {
  const [eu, setEu] = useState<Eu | null>(null);
  const [codigo, setCodigo] = useState('');
  const [aviso, setAviso] = useState<{ tom: 'erro' | 'ok'; texto: string } | null>(null);
  useEffect(() => { chamarMaster<Eu>('/eu').then(setEu).catch((e) => setAviso({ tom: 'erro', texto: mensagem(e, 'Falha ao carregar.') })); }, []);
  const testar = async (e: React.FormEvent) => {
    e.preventDefault();
    setAviso(null);
    try {
      const r = await chamarMaster<{ confere: boolean }>('/2fa/testar', { method: 'POST', body: { codigo } });
      setAviso(r.confere ? { tom: 'ok', texto: 'Código correto: o autenticador está sincronizado.' } : { tom: 'erro', texto: 'Código incorreto. Confira o horário do celular.' });
    } catch (err) {
      setAviso({ tom: 'erro', texto: mensagem(err, 'Falha ao testar.') });
    }
  };
  return (
    <section aria-labelledby="seguranca-titulo" className="space-y-4 max-w-2xl">
      <h2 id="seguranca-titulo" className="text-lg font-semibold tracking-tight">Segurança</h2>
      <div className={`${CARTAO} p-5 space-y-4`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-medium">Verificação em duas etapas (TOTP)</p>
            <p className="text-sm text-[var(--k-suave)] break-all">{eu ? `${eu.nome} · ${eu.email}` : 'Carregando...'}</p>
          </div>
          {eu && (
            <span className="inline-flex items-center gap-2 text-sm whitespace-nowrap">
              <span className="h-2 w-2 rounded-full" style={{ background: eu.totpAtivo ? '#22C55E' : '#EAB308' }} aria-hidden="true" />
              {eu.totpAtivo ? 'Ativo' : 'Desativado'}
            </span>
          )}
        </div>
        {eu?.totpAtivo ? (
          <form onSubmit={testar} className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-medium">Testar um código
              <input className={`${CAMPO} mt-1 w-40 tracking-[0.3em] ${NUM}`} inputMode="numeric" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} />
            </label>
            <button type="submit" className={SECUNDARIO} disabled={codigo.length !== 6}>Testar</button>
          </form>
        ) : eu && (
          <div className="text-sm space-y-2">
            <p className="text-[var(--k-suave)]">Recomendado. Para ativar, rode no servidor (gera o QR do app autenticador):</p>
            <code className={`block ${NUM} text-xs bg-[var(--k-bg)] border border-[var(--k-borda)] rounded-md px-3 py-2 break-all`}>npx tsx scripts/criar-super-admin.ts --email {eu.email} --nome "{eu.nome}" --totp</code>
          </div>
        )}
        {aviso && <Aviso tom={aviso.tom}>{aviso.texto}</Aviso>}
      </div>
    </section>
  );
}

// Saúde do sistema (rodapé do menu): banco, Redis e sessões do WhatsApp
type Sistema = { banco: 'ok' | 'falha'; bancoMs: number; redis: 'conectado' | 'memoria' | 'fora'; whatsappConectados: number };
export function SaudeSistema() {
  const [s, setS] = useState<Sistema | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    const ler = () => chamarMaster<Sistema>('/sistema').then((r) => { setS(r); setFalhou(false); }).catch(() => setFalhou(true));
    void ler();
    const t = window.setInterval(ler, 60_000);
    return () => window.clearInterval(t);
  }, []);
  const linha = (rotulo: string, cor: string, valor: string) => (
    <li className="flex items-center justify-between gap-2">
      <span className="inline-flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full" style={{ background: cor }} aria-hidden="true" />{rotulo}</span>
      <span className={`${NUM} text-[var(--k-suave)]`}>{valor}</span>
    </li>
  );
  return (
    <section aria-label="Saúde do sistema" className="text-xs space-y-1.5 px-2.5">
      <p className="text-[10px] font-semibold tracking-[0.12em] uppercase text-[var(--k-suave)]">Sistema</p>
      {falhou || !s ? <p className="text-[var(--k-suave)]">{falhou ? 'Sem resposta da API' : 'Verificando...'}</p> : (
        <ul className="space-y-1 text-[var(--k-texto)]">
          {linha('Banco', s.banco === 'ok' ? '#22C55E' : '#EF4444', s.banco === 'ok' ? `${s.bancoMs} ms` : 'falha')}
          {linha('Redis', s.redis === 'conectado' ? '#22C55E' : s.redis === 'memoria' ? '#EAB308' : '#EF4444', s.redis === 'conectado' ? 'ok' : s.redis === 'memoria' ? 'memória' : 'fora')}
          {linha('WhatsApp', '#71717A', `${s.whatsappConectados} ativa(s)`)}
        </ul>
      )}
    </section>
  );
}
