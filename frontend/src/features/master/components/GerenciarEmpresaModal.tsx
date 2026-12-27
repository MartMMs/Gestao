import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { EMAIL_REGEX } from '@shared/validadores';
import { useCallback, useEffect, useState } from 'react';
import { lerCentavos } from '../../../utils/formatters';
import { formatarDataBR, diaISODe } from '@shared/datasBR';
import { AparenciaLoginEditor } from '../../company/components/AparenciaLoginEditor';
import { chamarMaster, enviarImagemMaster, type AparenciaMaster, type PerfilMaster, type CatalogoMaster, type EmpresaMaster, type UsuarioMaster } from '../masterApi';
import { PRIMARIO, SECUNDARIO, PERIGO, CAMPO, MODULOS, type CampoModulo, PAPEIS, nomePapel, rotuloStatus, SLUG_PADRAO, linkAgendamento, linkLogin, mensagem, Modal, Aviso, SenhaGerada } from './comum';

// Slogan e como a empresa chama as coisas (aparecem no painel, no link de agendamento e nas mensagens)
const CAMPOS_PERFIL = [
  ['slogan', 'Slogan'], ['termoAtendimento', 'Chama o atendimento de'], ['termoProfissional', 'Chama o profissional de'], ['termoEspaco', 'Chama a sala de'], ['termoServico', 'Chama o serviço de'],
] as const;

// Aba 1 — Dados & Aparência
function AbaDados({ empresa, catalogo, onSalva }: { empresa: EmpresaMaster; catalogo: CatalogoMaster; onSalva: () => void }) {
  const [nome, setNome] = useState(empresa.nome);
  const [slug, setSlug] = useState(empresa.slug);
  const [segmento, setSegmento] = useState(empresa.segmento);
  const [aviso, setAviso] = useState<{ tom: 'erro' | 'ok'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [aparencia, setAparencia] = useState<AparenciaMaster | null>(null);
  const [perfil, setPerfil] = useState<PerfilMaster | null>(null);
  useEffect(() => {
    chamarMaster<AparenciaMaster>(`/empresas/${empresa.id}/aparencia`).then((a) => {
      setAparencia(a);
      setPerfil(Object.fromEntries(CAMPOS_PERFIL.map(([campo]) => [campo, a[campo] ?? ''])) as PerfilMaster);
    }).catch((e) => setAviso({ tom: 'erro', texto: mensagem(e, 'Falha ao carregar.') }));
  }, [empresa.id]);
  const salvar = async () => {
    setEnviando(true); setAviso(null);
    try {
      await chamarMaster(`/empresas/${empresa.id}`, { method: 'PATCH', body: { nome, slug, segmento, ...(perfil ? { perfil } : {}) } });
      setAviso({ tom: 'ok', texto: 'Dados salvos.' });
      onSalva();
    } catch (e) {
      setAviso({ tom: 'erro', texto: mensagem(e, 'Falha ao salvar.') });
    } finally {
      setEnviando(false);
    }
  };
  const base = `/empresas/${empresa.id}`;
  const [avisoSolo, setAvisoSolo] = useState<{ tom: 'erro' | 'ok'; texto: string } | null>(null);
  const alternarSolo = async (ligar: boolean) => {
    setAvisoSolo(null);
    try {
      await chamarMaster(base, { method: 'PATCH', body: { modoSolo: ligar } });
      setAparencia((a) => (a ? { ...a, modoSolo: ligar } : a));
      setAvisoSolo({ tom: 'ok', texto: ligar ? 'Modo Solo ligado: a empresa passa a usar o Meu Horário.' : 'Modo Solo desligado: as telas da equipe voltaram.' });
      onSalva();
    } catch (e) {
      setAvisoSolo({ tom: 'erro', texto: mensagem(e, 'Falha ao mudar o Modo Solo.') });
    }
  };
  return (
    <div className="space-y-5">
      <section className="border border-[var(--k-borda)] rounded-lg p-4 space-y-3" aria-labelledby="dados-titulo">
        <div>
          <h3 id="dados-titulo" className="text-sm font-semibold">Dados da empresa</h3>
          <p className="text-xs text-[var(--k-suave)]">Nome, link e segmento. Trocar o slug muda os links de login e de agendamento.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm font-semibold">Nome da empresa<input autoComplete="off" className={`${CAMPO} mt-1`} value={nome} onChange={(e) => setNome(e.target.value)} /></label>
          <label className="block text-sm font-semibold">Link (slug)
            <input className={`${CAMPO} mt-1 font-mono`} value={slug} disabled={empresa.slug === SLUG_PADRAO} onChange={(e) => setSlug(e.target.value.toLowerCase())} />
          </label>
          <label className="block text-sm font-semibold">Segmento
            <select className={`${CAMPO} mt-1`} value={segmento} onChange={(e) => setSegmento(e.target.value)}>
              {Object.entries(catalogo.segmentos).map(([id, s]) => <option key={id} value={id}>{s.nome}</option>)}
            </select>
          </label>
        </div>
        {perfil && (
          <div className="grid gap-3 sm:grid-cols-2">
            {CAMPOS_PERFIL.map(([campo, rotulo]) => (
              <label key={campo} className={`block text-sm font-semibold ${campo === 'slogan' ? 'sm:col-span-2' : ''}`}>{rotulo}
                <input autoComplete="off" className={`${CAMPO} mt-1`} maxLength={campo === 'slogan' ? 200 : 40} value={perfil[campo]} onChange={(e) => setPerfil({ ...perfil, [campo]: e.target.value })} />
              </label>
            ))}
          </div>
        )}
        <p className="text-xs break-all" style={{ color: 'var(--k-suave)' }}>Login: {window.location.origin}{linkLogin(slug)} · Agendamento: {linkAgendamento(slug)}</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={SECUNDARIO} disabled={enviando} onClick={salvar}>{enviando ? 'Salvando...' : 'Salvar dados'}</button>
          {aviso && <Aviso tom={aviso.tom}>{aviso.texto}</Aviso>}
        </div>
      </section>
      <section className="border border-[var(--k-borda)] rounded-lg p-4 space-y-2" aria-labelledby="solo-titulo">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="solo-titulo" className="text-sm font-semibold">Modo Solo</h3>
            <p className="text-xs text-[var(--k-suave)]">Para quem atende sozinho: esconde equipe/RH e a agenda segue o Meu Horário. Só o suporte liga ou desliga.</p>
          </div>
          <label className="min-h-[44px] inline-flex items-center gap-2 text-sm shrink-0">
            <input type="checkbox" role="switch" className="w-5 h-5" disabled={!aparencia} checked={Boolean(aparencia?.modoSolo)} onChange={(e) => void alternarSolo(e.target.checked)} />
            {aparencia?.modoSolo ? 'Ligado' : 'Desligado'}
          </label>
        </div>
        {avisoSolo && <Aviso tom={avisoSolo.tom}>{avisoSolo.texto}</Aviso>}
      </section>
      <section className="border border-[var(--k-borda)] rounded-lg p-4" aria-label="Aparência do login">
      {aparencia ? (
        <AparenciaLoginEditor
          valor={aparencia} nomeEmpresa={aparencia.nomeEmpresa} linkLogin={linkLogin(empresa.slug)}
          salvar={(d) => chamarMaster<AparenciaMaster>(`${base}/aparencia`, { method: 'PUT', body: d })}
          enviar={(t, a) => enviarImagemMaster(empresa.id, t, a)}
          remover={(t) => chamarMaster<AparenciaMaster>(`${base}/imagem/${t}`, { method: 'DELETE' })}
        />
      ) : <div className="space-y-2" aria-label="Carregando a aparência"><div className="skeleton h-4 w-1/3" /><div className="skeleton h-28" /></div>}
      </section>
    </div>
  );
}

// Aba 2 — Usuários da empresa
function AbaUsuarios({ empresa, onMudou, criarDono = false }: { empresa: EmpresaMaster; onMudou: () => void; criarDono?: boolean }) {
  const [usuarios, setUsuarios] = useState<UsuarioMaster[] | null>(null);
  const [aviso, setAviso] = useState<{ tom: 'erro' | 'ok'; texto: string } | null>(null);
  // Vindo do atalho "sem proprietário": o formulário já abre como proprietário (supervisor), com o foco no nome
  const [novo, setNovo] = useState({ nome: '', email: '', papel: (criarDono ? 'supervisor' : 'collaborator') as UsuarioMaster['papel'], proprietario: criarDono });
  const [editando, setEditando] = useState<UsuarioMaster | null>(null);
  const [senha, setSenha] = useState<{ para: string; senha: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const base = `/empresas/${empresa.id}/usuarios`;
  const carregar = useCallback(() => chamarMaster<UsuarioMaster[]>(base).then(setUsuarios).catch((e) => setAviso({ tom: 'erro', texto: mensagem(e, 'Falha ao listar.') })), [base]);
  useEffect(() => { void carregar(); }, [carregar]);

  const agir = async (acao: () => Promise<void>) => {
    setOcupado(true); setAviso(null);
    try { await acao(); await carregar(); onMudou(); } catch (e) { setAviso({ tom: 'erro', texto: mensagem(e, 'Falha na operação.') }); } finally { setOcupado(false); }
  };
  const criar = () => agir(async () => {
    const r = await chamarMaster<{ usuario: UsuarioMaster; senhaProvisoria: string }>(base, { method: 'POST', body: novo });
    setSenha({ para: `${r.usuario.nome} (${r.usuario.email})`, senha: r.senhaProvisoria });
    setNovo({ nome: '', email: '', papel: 'collaborator', proprietario: false });
  });
  const salvarEdicao = () => editando && agir(async () => {
    await chamarMaster(`${base}/${editando.id}`, { method: 'PATCH', body: { nome: editando.nome, ...(editando.email ? { email: editando.email } : {}), papel: editando.papel, ativo: editando.ativo, proprietario: editando.proprietario } });
    setEditando(null);
    setAviso({ tom: 'ok', texto: 'Usuário atualizado.' });
  });
  const resetar = (u: UsuarioMaster) => agir(async () => {
    const r = await chamarMaster<{ senhaProvisoria: string }>(`${base}/${u.id}/resetar-senha`, { method: 'POST', body: {} });
    setSenha({ para: `${u.nome} (${u.email ?? u.usuario})`, senha: r.senhaProvisoria });
  });
  const semDono = usuarios !== null && !usuarios.some((u) => u.proprietario);

  return (
    <div className="space-y-5">
      <p className="text-xs" style={{ color: 'var(--k-suave)' }}>Papéis da empresa: <strong>Supervisor</strong> (gestão completa do cliente), <strong>Recepção</strong> e <strong>Profissional</strong>. O proprietário é sempre Supervisor.</p>
      {semDono && <Aviso tom="erro">Esta empresa está sem proprietário: edite um supervisor e marque "Proprietário".</Aviso>}
      {aviso && <Aviso tom={aviso.tom}>{aviso.texto}</Aviso>}
      <ul className="divide-y divide-[var(--k-borda)] border border-[var(--k-borda)] rounded-lg" aria-label="Usuários da empresa">
        {usuarios === null && <li className="p-4 space-y-2" aria-label="Carregando"><div className="skeleton h-4 w-1/2" /><div className="skeleton h-3 w-1/3" /></li>}
        {usuarios?.map((u) => (
          <li key={u.id} data-testid={`usuario-${u.email ?? u.usuario}`} className="p-3 sm:p-4">
            {editando?.id === u.id ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-xs font-semibold">Nome<input className={`${CAMPO} mt-1`} value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} /></label>
                <label className="text-xs font-semibold">E-mail<input autoComplete="off" className={`${CAMPO} mt-1`} type="email" value={editando.email ?? ''} onChange={(e) => setEditando({ ...editando, email: e.target.value.trim() })} /></label>
                <label className="text-xs font-semibold">Papel
                  <select className={`${CAMPO} mt-1`} value={editando.papel} onChange={(e) => setEditando({ ...editando, papel: e.target.value as UsuarioMaster['papel'] })}>
                    {editando.papel === 'admin' && <option value="admin" disabled>Administrador (legado)</option>}
                    {Object.entries(PAPEIS).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                  </select>
                </label>
                <div className="flex flex-wrap items-end gap-4 text-sm">
                  <label className="min-h-[44px] inline-flex items-center gap-2"><input type="checkbox" className="w-5 h-5" checked={editando.ativo} onChange={(e) => setEditando({ ...editando, ativo: e.target.checked })} />Ativo</label>
                  <label className="min-h-[44px] inline-flex items-center gap-2"><input type="checkbox" className="w-5 h-5" checked={editando.proprietario} onChange={(e) => setEditando({ ...editando, proprietario: e.target.checked })} />Proprietário</label>
                </div>
                <div className="sm:col-span-2 flex gap-2 justify-end">
                  <button type="button" className={SECUNDARIO} onClick={() => setEditando(null)}>Cancelar</button>
                  <button type="button" className={PRIMARIO} disabled={ocupado} onClick={salvarEdicao}>Salvar usuário</button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold break-words">
                    {u.nome}
                    {u.proprietario && <span className="ml-2 align-middle text-[11px] font-semibold px-1.5 py-0.5 rounded border border-[var(--k-borda)] text-[var(--k-texto)]">Proprietário</span>}
                    {!u.ativo && <span className="ml-2 align-middle text-[11px] font-bold px-2 py-0.5 rounded bg-[var(--k-hover)] text-[var(--k-suave)]">Inativo</span>}
                  </p>
                  <p className="text-xs break-all" style={{ color: 'var(--k-suave)' }}>{u.email ?? u.usuario} · {nomePapel(u.papel)}{u.trocarSenha ? ' · senha provisória pendente' : ''}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" className={SECUNDARIO} onClick={() => setEditando(u)}>Editar</button>
                  <button type="button" className={SECUNDARIO} disabled={ocupado} onClick={() => resetar(u)}>Redefinir senha</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>

      <fieldset className="border border-[var(--k-borda)] rounded-lg p-4 space-y-3">
        <legend className="px-1 text-sm font-bold">Novo usuário</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-semibold">Nome<input autoFocus={criarDono} className={`${CAMPO} mt-1`} value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} /></label>
          <label className="text-sm font-semibold">E-mail<input autoComplete="off" className={`${CAMPO} mt-1`} type="email" value={novo.email} onChange={(e) => setNovo({ ...novo, email: e.target.value.trim() })} /></label>
          <label className="text-sm font-semibold">Papel
            <select className={`${CAMPO} mt-1`} value={novo.papel} onChange={(e) => setNovo({ ...novo, papel: e.target.value as UsuarioMaster['papel'] })}>
              {Object.entries(PAPEIS).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="min-h-[44px] inline-flex items-center gap-2 text-sm">
            <input type="checkbox" className="w-5 h-5" checked={novo.proprietario} onChange={(e) => setNovo({ ...novo, proprietario: e.target.checked, ...(e.target.checked ? { papel: 'supervisor' as const } : {}) })} />
            Marcar como proprietário (vira supervisor)
          </label>
          <button type="button" className={PRIMARIO} disabled={ocupado || novo.nome.trim().length < 3 || !EMAIL_REGEX.test(novo.email)} onClick={criar}>Criar usuário</button>
        </div>
        <p className="text-xs" style={{ color: 'var(--k-suave)' }}>Uma senha provisória é gerada; no primeiro acesso a pessoa cria a dela.</p>
      </fieldset>
      {senha && <SenhaGerada titulo="Senha provisória gerada" para={`Para ${senha.para}`} senha={senha.senha} onClose={() => setSenha(null)} />}
    </div>
  );
}

// Aba 3 — Plano & Módulos
function AbaPlano({ empresa, catalogo, onSalva }: { empresa: EmpresaMaster; catalogo: CatalogoMaster; onSalva: () => void }) {
  const [planoCodigo, setPlanoCodigo] = useState(empresa.planoCodigo);
  const [limite, setLimite] = useState(empresa.limiteProfissionais);
  const [desconto, setDesconto] = useState(empresa.descontoPercentual);
  const [custom, setCustom] = useState(empresa.valorMensalCustomCentavos === null ? '' : String(empresa.valorMensalCustomCentavos / 100).replace('.', ','));
  const [modulos, setModulos] = useState<Record<CampoModulo, boolean>>({
    moduloAutoatendimento: empresa.moduloAutoatendimento, moduloWhatsapp: empresa.moduloWhatsapp, moduloAnamnese: empresa.moduloAnamnese, moduloRh: empresa.moduloRh,
  });
  const [aviso, setAviso] = useState<{ tom: 'erro' | 'ok'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const salvar = async () => {
    setAviso(null); setEnviando(true);
    try {
      const valorCustom = custom.trim() === '' ? null : lerCentavos(custom);
      if (Number.isNaN(valorCustom)) throw new Error('Valor mensal inválido: use, por exemplo, 1.200,50.');
      await chamarMaster(`/empresas/${empresa.id}`, {
        method: 'PATCH',
        // Trocar de plano aplica o preset dele; o limite e o desconto digitados vêm junto e prevalecem
        body: { ...(planoCodigo !== empresa.planoCodigo ? { planoCodigo } : {}), limiteProfissionais: limite, descontoPercentual: desconto, valorMensalCustomCentavos: valorCustom, ...modulos },
      });
      setAviso({ tom: 'ok', texto: 'Plano salvo.' });
      onSalva();
    } catch (err) {
      setAviso({ tom: 'erro', texto: mensagem(err, 'Falha ao salvar.') });
    } finally {
      setEnviando(false);
    }
  };
  return (
    <div className="space-y-4 max-w-xl">
      <label className="block text-sm font-semibold">Plano
        <select className={`${CAMPO} mt-1`} value={planoCodigo} onChange={(e) => { setPlanoCodigo(e.target.value); setLimite(catalogo.planos[e.target.value]?.limiteProfissionais ?? limite); }}>
          {Object.entries(catalogo.planos).map(([id, p]) => <option key={id} value={id}>{p.nome}</option>)}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm font-semibold">Limite de profissionais<input className={`${CAMPO} mt-1`} type="number" min={0} value={limite} onChange={(e) => setLimite(Math.max(0, Math.trunc(Number(e.target.value) || 0)))} /></label>
        <label className="block text-sm font-semibold">Desconto (%)<input className={`${CAMPO} mt-1`} type="number" min={0} max={100} value={desconto} onChange={(e) => setDesconto(Math.max(0, Math.min(100, Math.trunc(Number(e.target.value) || 0))))} /></label>
        <label className="block text-sm font-semibold">Valor fixo (R$)<input className={`${CAMPO} mt-1`} inputMode="decimal" placeholder="Pelo plano" value={custom} onChange={(e) => setCustom(e.target.value)} /></label>
      </div>
      <p className="text-xs" style={{ color: 'var(--k-suave)' }}>Limite 0 = sem limite. Valor fixo vazio = calculado pelo plano; 0 = cortesia.</p>
      <fieldset className="grid grid-cols-2 gap-2"><legend className="text-sm font-semibold mb-1">Módulos</legend>
        {MODULOS.map(([campo, nome]) => (
          <label key={campo} className="min-h-[44px] flex items-center gap-2 text-sm">
            <input type="checkbox" className="w-5 h-5" checked={modulos[campo]} onChange={(e) => setModulos({ ...modulos, [campo]: e.target.checked })} />{nome}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={enviando} className={PRIMARIO} onClick={salvar}>{enviando ? 'Salvando...' : 'Salvar plano'}</button>
        {aviso && <Aviso tom={aviso.tom}>{aviso.texto}</Aviso>}
      </div>
    </div>
  );
}

// Aba 4 — Status & Zona de perigo
function AbaStatus({ empresa, onMudou, onExcluida }: { empresa: EmpresaMaster; onMudou: () => void; onExcluida: () => void }) {
  const [confirmacao, setConfirmacao] = useState('');
  const [aviso, setAviso] = useState<{ tom: 'erro' | 'ok'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const suspensa = empresa.status === 'suspensa';
  const fimDoTeste = empresa.trialAte ? new Date(empresa.trialAte) : null;
  const [novoFim, setNovoFim] = useState(fimDoTeste ? diaISODe(fimDoTeste) : '');
  const [converter, setConverter] = useState(false);
  const mudarTeste = async (body: { status: 'ativa' | 'trial'; trialAte: string | null }, ok: string) => {
    setOcupado(true); setAviso(null);
    try {
      await chamarMaster(`/empresas/${empresa.id}`, { method: 'PATCH', body });
      setAviso({ tom: 'ok', texto: ok });
      onMudou();
    } catch (e) {
      setAviso({ tom: 'erro', texto: mensagem(e, 'Falha na operação.') });
    } finally {
      setOcupado(false);
    }
  };
  const protegida = empresa.slug === SLUG_PADRAO;
  const alternar = async () => {
    setOcupado(true); setAviso(null);
    try {
      await chamarMaster(`/empresas/${empresa.id}/${suspensa ? 'reativar' : 'suspender'}`, { method: 'POST', body: {} });
      setAviso({ tom: 'ok', texto: suspensa ? 'Empresa reativada.' : 'Empresa suspensa.' });
      onMudou();
    } catch (e) {
      setAviso({ tom: 'erro', texto: mensagem(e, 'Falha na operação.') });
    } finally {
      setOcupado(false);
    }
  };
  const excluir = async () => {
    setOcupado(true); setAviso(null);
    try {
      await chamarMaster(`/empresas/${empresa.id}`, { method: 'DELETE', body: { confirmacao } });
      onExcluida();
    } catch (e) {
      setAviso({ tom: 'erro', texto: mensagem(e, 'Falha ao excluir.') });
      setOcupado(false);
    }
  };
  return (
    <div className="space-y-5 max-w-xl">
      {aviso && <Aviso tom={aviso.tom}>{aviso.texto}</Aviso>}
      <section className="border border-[var(--k-borda)] rounded-lg p-4 space-y-2">
        <h3 className="font-bold">Situação: {rotuloStatus(empresa)}</h3>
        <p className="text-sm" style={{ color: 'var(--k-suave)' }}>
          {suspensa ? 'O acesso da equipe e o link de agendamento voltam a funcionar ao reativar.' : 'Suspender corta o acesso da equipe na hora, tira o link de agendamento do ar e desconecta o WhatsApp. Nenhum dado é apagado.'}
        </p>
        <button type="button" disabled={ocupado} className={suspensa ? PRIMARIO : SECUNDARIO} onClick={alternar}>{suspensa ? 'Reativar empresa' : 'Suspender empresa'}</button>
      </section>
      {(empresa.status === 'trial' || (suspensa && fimDoTeste)) && (
        <section className="border border-[var(--k-borda)] rounded-lg p-4 space-y-3" aria-labelledby="teste-titulo">
          <h3 id="teste-titulo" className="font-bold">Teste grátis</h3>
          <p className="text-sm" style={{ color: 'var(--k-suave)' }}>
            {!fimDoTeste ? 'Sem data para terminar.' : fimDoTeste.getTime() < Date.now()
              ? `Terminou em ${formatarDataBR(fimDoTeste)}: a equipe está sem acesso e o link de agendamento está fora do ar.`
              : `Termina em ${formatarDataBR(fimDoTeste)}.`}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-sm font-semibold">Novo fim do teste
              <input className={`${CAMPO} mt-1`} type="date" min={diaISODe(new Date())} value={novoFim} onChange={(e) => setNovoFim(e.target.value)} />
            </label>
            <button type="button" disabled={ocupado || !novoFim || novoFim < diaISODe(new Date())} className={SECUNDARIO}
              onClick={() => mudarTeste({ status: 'trial', trialAte: `${novoFim}T23:59:59-03:00` }, 'Prazo do teste alterado.')}>Mudar prazo</button>
            <button type="button" disabled={ocupado} className={PRIMARIO}
              onClick={() => setConverter(true)}>Converter em cliente</button>
          </div>
          {suspensa && <p className="text-xs" style={{ color: 'var(--k-suave)' }}>Mudar o prazo ou converter também reativa o acesso.</p>}
          {novoFim !== '' && novoFim < diaISODe(new Date()) && <p className="text-xs text-[var(--k-perigo)]">Escolha de hoje em diante.</p>}
          <ConfirmDialog open={converter} tone="primary" icon="verified" title={`Converter ${empresa.nome} em cliente?`} isSubmitting={ocupado}
            description="O teste acaba e a empresa passa a contar como cliente ativa, sem prazo para terminar." confirmLabel="Converter" cancelLabel="Cancelar" onClose={() => setConverter(false)}
            onConfirm={async () => { await mudarTeste({ status: 'ativa', trialAte: null }, 'Teste convertido: a empresa agora é cliente ativa.'); setConverter(false); }} />
        </section>
      )}
      <section className="border border-[var(--k-perigo)] rounded-lg p-4 space-y-3" aria-labelledby="zona-perigo">
        <h3 id="zona-perigo" className="font-bold text-[var(--k-perigo)]">Zona de perigo · Excluir empresa</h3>
        {protegida ? (
          <p className="text-sm" style={{ color: 'var(--k-suave)' }}>A empresa padrão da instalação é protegida e não pode ser excluída.</p>
        ) : !suspensa ? (
          <p className="text-sm" style={{ color: 'var(--k-suave)' }}>Para excluir, suspenda a empresa primeiro.</p>
        ) : (
          <>
            <p className="text-sm">Apaga <strong>todos</strong> os dados desta empresa (equipe, clientes, agenda, fichas e histórico). Não tem volta. Use para contas de teste.</p>
            <label className="block text-sm font-semibold">Digite <code className="font-mono bg-[var(--k-hover)] px-1 rounded">{empresa.slug}</code> para confirmar
              <input className={`${CAMPO} mt-1 font-mono`} value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} autoComplete="off" />
            </label>
            <button type="button" disabled={ocupado || confirmacao !== empresa.slug} className={PERIGO} onClick={excluir}>Excluir empresa definitivamente</button>
          </>
        )}
      </section>
    </div>
  );
}

const ABAS_GERENCIAR = [['dados', 'Dados & Aparência'], ['usuarios', 'Usuários'], ['plano', 'Plano & Módulos'], ['status', 'Status & Zona de perigo']] as const;
export type AbaGerenciar = (typeof ABAS_GERENCIAR)[number][0];

export function GerenciarEmpresaModal({ empresa, catalogo, onClose, onMudou, onExcluida, abaInicial = 'dados' }: {
  empresa: EmpresaMaster; catalogo: CatalogoMaster; onClose: () => void; onMudou: () => void; onExcluida: () => void; abaInicial?: AbaGerenciar;
}) {
  const [aba, setAba] = useState<AbaGerenciar>(abaInicial);
  return (
    <Modal titulo={`Gerenciar ${empresa.nome}`} onClose={onClose} largo>
      <div role="tablist" aria-label="Seções da empresa" className="flex gap-1 overflow-x-auto border-b border-[var(--k-borda)] -mx-1 px-1">
        {ABAS_GERENCIAR.map(([id, rotulo]) => (
          <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => setAba(id)}
            className={`min-h-[44px] px-3 text-sm font-semibold whitespace-nowrap border-b -mb-px ${aba === id ? 'border-[var(--k-acento)] text-[var(--k-texto)]' : 'border-transparent text-[var(--k-suave)] hover:text-[var(--k-texto)]'}`}>
            {rotulo}
          </button>
        ))}
      </div>
      <div key={aba} className="entrar-suave" role="tabpanel" aria-label={ABAS_GERENCIAR.find(([id]) => id === aba)?.[1]}>
        {aba === 'dados' && <AbaDados empresa={empresa} catalogo={catalogo} onSalva={onMudou} />}
        {aba === 'usuarios' && <AbaUsuarios empresa={empresa} onMudou={onMudou} criarDono={abaInicial === 'usuarios' && !empresa.proprietario} />}
        {aba === 'plano' && <AbaPlano empresa={empresa} catalogo={catalogo} onSalva={onMudou} />}
        {aba === 'status' && <AbaStatus empresa={empresa} onMudou={onMudou} onExcluida={onExcluida} />}
      </div>
    </Modal>
  );
}
