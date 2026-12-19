import { slugDoNome, slugValido } from '@shared/slug';
import { EMAIL_REGEX } from '@shared/validadores';
import { useState } from 'react';
import { chamarMaster, type CatalogoMaster } from '../masterApi';
import { reais, BOTAO, CAMPO, MODULOS, type CampoModulo, linkAgendamento, copiar, Modal } from './comum';

type NovaEmpresa = {
  nome: string; slug: string; segmento: string; planoCodigo: string; descontoPercentual: number;
  modulos: Record<CampoModulo, boolean>; usuario: { nome: string; email: string };
};

export function CriarEmpresaModal({ catalogo, onClose, onCriada }: { catalogo: CatalogoMaster; onClose: () => void; onCriada: () => void }) {
  const [passo, setPasso] = useState(0);
  const [dados, setDados] = useState<NovaEmpresa>({
    nome: '', slug: '', segmento: 'geral', planoCodigo: 'start', descontoPercentual: 0,
    modulos: { moduloAutoatendimento: true, moduloWhatsapp: true, moduloAnamnese: true, moduloRh: true }, usuario: { nome: '', email: '' },
  });
  const [slugEditado, setSlugEditado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [criada, setCriada] = useState<{ senhaProvisoria: string; email: string; slug: string; nome: string } | null>(null);
  const [copiado, setCopiado] = useState(false);

  const passosValidos = [dados.nome.trim().length >= 2 && slugValido(dados.slug), true,
    dados.usuario.nome.trim().length >= 3 && EMAIL_REGEX.test(dados.usuario.email)];

  const criar = async () => {
    setErro(null);
    setEnviando(true);
    try {
      const r = await chamarMaster<{ senhaProvisoria: string; empresa: { slug: string; nome: string }; proprietario: { email: string } }>('/empresas', {
        method: 'POST', body: { nome: dados.nome, slug: dados.slug, segmento: dados.segmento, planoCodigo: dados.planoCodigo, descontoPercentual: dados.descontoPercentual, ...dados.modulos, usuario: dados.usuario },
      });
      setCriada({ senhaProvisoria: r.senhaProvisoria, email: r.proprietario.email, slug: r.empresa.slug, nome: r.empresa.nome });
      onCriada();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao criar.');
    } finally {
      setEnviando(false);
    }
  };

  if (criada) {
    const boasVindas = `Olá, ${dados.usuario.nome.split(' ')[0]}! Sua conta no Kore está pronta.\n\nAcesso: ${window.location.origin}\nE-mail: ${criada.email}\nSenha provisória: ${criada.senhaProvisoria}\n(no primeiro acesso você cria a sua senha)\n\nLink de agendamento para seus clientes: ${linkAgendamento(criada.slug)}`;
    return (
      <Modal titulo="Empresa criada" onClose={onClose}>
        <p className="text-sm">Anote a senha provisória: ela <strong>não aparece de novo</strong>.</p>
        <p className="text-sm">E-mail: <strong>{criada.email}</strong></p>
        <p className="text-sm">Senha provisória: <code data-testid="senha-provisoria" className="font-mono text-base font-bold bg-surface-container px-2 py-1 rounded">{criada.senhaProvisoria}</code></p>
        <button type="button" className={`${BOTAO} w-full bg-[var(--k-texto)] text-[var(--k-bg)]`} onClick={async () => setCopiado(await copiar(boasVindas))}>
          <span className="material-symbols-outlined" aria-hidden="true">content_copy</span>
          {copiado ? 'Copiado!' : 'Copiar boas-vindas pro WhatsApp'}
        </button>
      </Modal>
    );
  }

  const plano = catalogo.planos[dados.planoCodigo];
  return (
    <Modal titulo="Criar Nova Empresa" onClose={onClose}>
      <ol className="flex gap-2 text-xs font-bold" aria-label="Etapas">
        {['Empresa', 'Plano', 'Usuário Primário'].map((n, i) => (
          <li key={n} aria-current={i === passo ? 'step' : undefined} className={`flex-1 text-center py-2 rounded ${i === passo ? 'bg-[var(--k-texto)] text-[var(--k-bg)]' : 'bg-[var(--k-hover)] text-[var(--k-suave)]'}`}>{i + 1}. {n}</li>
        ))}
      </ol>
      {passo === 0 && (
        <div className="space-y-3">
          <label className="block text-sm">Nome da empresa<input autoComplete="off" className={CAMPO} value={dados.nome} onChange={(e) => setDados({ ...dados, nome: e.target.value, ...(slugEditado ? {} : { slug: e.target.value.trim() ? slugDoNome(e.target.value) : '' }) })} /></label>
          <label className="block text-sm">Link (slug)<input className={CAMPO} value={dados.slug} onChange={(e) => { setSlugEditado(true); setDados({ ...dados, slug: e.target.value.toLowerCase() }); }} /></label>
          <p className="text-xs text-on-surface-variant break-all">{linkAgendamento(dados.slug || 'seu-link')}</p>
          {dados.slug && !slugValido(dados.slug) && <p role="alert" className="text-xs font-bold text-error">Este link não pode ser usado: só letras minúsculas, números e hífen, e não um nome reservado (ex.: equipe, login).</p>}
          <label className="block text-sm">Segmento
            <select className={CAMPO} value={dados.segmento} onChange={(e) => setDados({ ...dados, segmento: e.target.value })}>
              {Object.entries(catalogo.segmentos).map(([id, s]) => <option key={id} value={id}>{s.nome}</option>)}
            </select>
          </label>
        </div>
      )}
      {passo === 1 && (
        <div className="space-y-3">
          <label className="block text-sm">Plano
            <select className={CAMPO} value={dados.planoCodigo} onChange={(e) => setDados({ ...dados, planoCodigo: e.target.value })}>
              {Object.entries(catalogo.planos).map(([id, p]) => <option key={id} value={id}>{p.nome} · {reais(p.valorBaseCentavos)}</option>)}
            </select>
          </label>
          {plano && <p className="text-xs text-on-surface-variant">{plano.profissionaisInclusos} profissional(is) inclusos{plano.limiteProfissionais ? ` (limite ${plano.limiteProfissionais})` : ''}{plano.valorPorProfissionalExtraCentavos ? `, ${reais(plano.valorPorProfissionalExtraCentavos)} por extra` : ''}.</p>}
          <label className="block text-sm">Desconto (%)<input className={CAMPO} type="number" min={0} max={100} value={dados.descontoPercentual} onChange={(e) => setDados({ ...dados, descontoPercentual: Math.max(0, Math.min(100, Math.trunc(Number(e.target.value) || 0))) })} /></label>
          <fieldset className="grid grid-cols-2 gap-2"><legend className="text-sm mb-1">Módulos</legend>
            {MODULOS.map(([campo, nome]) => (
              <label key={campo} className="min-h-[44px] flex items-center gap-2 text-sm">
                <input type="checkbox" className="w-5 h-5" checked={dados.modulos[campo]} onChange={(e) => setDados({ ...dados, modulos: { ...dados.modulos, [campo]: e.target.checked } })} />{nome}
              </label>
            ))}
          </fieldset>
        </div>
      )}
      {passo === 2 && (
        <div className="space-y-3">
          <label className="block text-sm">Nome do proprietário<input className={CAMPO} value={dados.usuario.nome} onChange={(e) => setDados({ ...dados, usuario: { ...dados.usuario, nome: e.target.value } })} /></label>
          <label className="block text-sm">E-mail de acesso<input autoComplete="off" className={CAMPO} type="email" value={dados.usuario.email} onChange={(e) => setDados({ ...dados, usuario: { ...dados.usuario, email: e.target.value.trim() } })} /></label>
          <p className="text-xs text-on-surface-variant">Uma senha provisória é gerada; no primeiro acesso a pessoa cria a dela.</p>
        </div>
      )}
      {erro && <p role="alert" className="text-sm font-bold text-error">{erro}</p>}
      <div className="flex justify-between gap-2">
        <button type="button" className={`${BOTAO} border border-[var(--k-borda)] bg-[var(--k-surf)]`} onClick={() => (passo === 0 ? onClose() : setPasso(passo - 1))}>{passo === 0 ? 'Cancelar' : 'Voltar'}</button>
        {passo < 2
          ? <button type="button" disabled={!passosValidos[passo]} className={`${BOTAO} bg-[var(--k-texto)] text-[var(--k-bg)]`} onClick={() => setPasso(passo + 1)}>Avançar</button>
          : <button type="button" disabled={!passosValidos[2] || enviando} className={`${BOTAO} bg-[var(--k-texto)] text-[var(--k-bg)]`} onClick={criar}>{enviando ? 'Criando...' : 'Criar empresa'}</button>}
      </div>
    </Modal>
  );
}
