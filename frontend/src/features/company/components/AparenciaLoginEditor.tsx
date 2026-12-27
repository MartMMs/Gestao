import { useEffect, useRef, useState } from 'react';
import { CapaLogin } from '../../../components/CapaLogin';
import { PRESETS_LOGIN, ehPresetLogin, type ModoCapaLogin, type PresetLogin } from '@shared/loginAparencia';
import { erroDoArquivo, urlImagem, type AparenciaLogin, type TipoImagemLogin } from '../loginAparenciaApi';

type Props = {
  valor: AparenciaLogin;
  /** Nome que aparece quando o título fica vazio */
  nomeEmpresa: string;
  salvar: (dados: Partial<AparenciaLogin>) => Promise<AparenciaLogin>;
  enviar: (tipo: TipoImagemLogin, arquivo: File) => Promise<AparenciaLogin>;
  remover: (tipo: TipoImagemLogin) => Promise<AparenciaLogin>;
  /** Link da tela de login da empresa, para abrir em outra aba */
  linkLogin?: string;
};

const MODOS: { id: ModoCapaLogin; nome: string; descricao: string }[] = [
  { id: 'padrao_kore', nome: 'Visual limpo', descricao: 'Fundo claro, sem foto' },
  { id: 'preset', nome: 'Capa pronta', descricao: 'Escolha um estilo' },
  { id: 'imagem_custom', nome: 'Sua imagem', descricao: 'JPG, PNG ou WebP até 2 MB' },
  { id: 'sem_imagem', nome: 'Sem capa', descricao: 'Só o formulário' },
];

// Aparência da tela de login: modo da capa, capas prontas, imagem própria, logo e textos, com prévia ao lado
export function AparenciaLoginEditor({ valor, nomeEmpresa, salvar, enviar, remover, linkLogin }: Props) {
  const [atual, setAtual] = useState(valor);
  const [titulo, setTitulo] = useState(valor.loginTitulo ?? '');
  const [subtitulo, setSubtitulo] = useState(valor.loginSubtitulo ?? '');
  const [modo, setModo] = useState<ModoCapaLogin>(valor.loginCapaModo);
  const [preset, setPreset] = useState<PresetLogin>(valor.loginCapaModo === 'preset' && valor.loginCapaUrl && valor.loginCapaUrl in PRESETS_LOGIN ? valor.loginCapaUrl as PresetLogin : 'kore_limpo');
  const [aviso, setAviso] = useState<{ tom: 'ok' | 'erro'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const capaRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);

  const executar = async (acao: () => Promise<AparenciaLogin>, ok: string) => {
    setOcupado(true);
    setAviso(null);
    try {
      const salvo = await acao();
      setAtual(salvo);
      setModo(salvo.loginCapaModo);
      setAviso({ tom: 'ok', texto: ok });
    } catch (e) {
      setAviso({ tom: 'erro', texto: e instanceof Error ? e.message : 'Não foi possível salvar.' });
    } finally {
      setOcupado(false);
    }
  };

  const escolherArquivo = (tipo: TipoImagemLogin, arquivo: File | undefined) => {
    if (!arquivo) return;
    const erro = erroDoArquivo(arquivo);
    if (erro) return setAviso({ tom: 'erro', texto: erro });
    void executar(() => enviar(tipo, arquivo), tipo === 'capa' ? 'Imagem de capa enviada.' : 'Logo enviada.');
  };

  const salvarTudo = () => executar(() => salvar({
    loginTitulo: titulo.trim() || null, loginSubtitulo: subtitulo.trim() || null,
    // Imagem própria só fica escolhida depois do envio (o botão de envio já grava o modo)
    ...(modo === 'imagem_custom' ? {} : { loginCapaModo: modo, ...(modo === 'preset' ? { loginCapaUrl: preset } : {}) }),
  }), 'Tela de login atualizada.');

  const temImagemPropria = atual.loginCapaModo === 'imagem_custom' && Boolean(atual.loginCapaUrl);
  const previaModo = modo === 'imagem_custom' && !temImagemPropria ? 'padrao_kore' : modo;
  const previaUrl = modo === 'preset' ? preset : modo === 'imagem_custom' ? atual.loginCapaUrl : null;
  const botao = 'min-h-[44px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60';

  return (
    <section aria-labelledby="aparencia-login-titulo" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="aparencia-login-titulo" className="text-base font-semibold">Tela de login</h3>
          <p className="text-sm text-on-surface-variant">O que a sua equipe vê antes de entrar no sistema.</p>
        </div>
        {linkLogin && <a href={linkLogin} target="_blank" rel="noreferrer" className="min-h-[44px] inline-flex items-center text-sm font-semibold underline underline-offset-4">Abrir a tela de login</a>}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <fieldset>
            <legend className="text-sm font-semibold mb-2">Capa</legend>
            <div role="radiogroup" aria-label="Modo da capa" className="grid grid-cols-2 gap-2">
              {MODOS.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={modo === m.id} onClick={() => setModo(m.id)}
                  className={`min-h-[56px] rounded-xl border p-3 text-left ${modo === m.id ? 'border-on-surface bg-surface-container ring-1 ring-on-surface' : 'border-outline-variant/40'}`}>
                  <span className="block text-sm font-semibold">{m.nome}</span>
                  <span className="block text-xs text-on-surface-variant">{m.descricao}</span>
                </button>
              ))}
            </div>
          </fieldset>

          {modo === 'preset' && (
            <div role="radiogroup" aria-label="Capas prontas" className="grid grid-cols-2 gap-2">
              {(Object.keys(PRESETS_LOGIN) as PresetLogin[]).map((id) => (
                <button key={id} type="button" role="radio" aria-checked={preset === id} onClick={() => setPreset(id)}
                  className={`min-h-[64px] rounded-xl border p-3 text-left text-sm font-semibold ${preset === id ? 'ring-2 ring-on-surface' : 'border-outline-variant/40'}`}
                  style={{ background: PRESETS_LOGIN[id].fundo, color: PRESETS_LOGIN[id].texto }}>
                  {PRESETS_LOGIN[id].nome}
                </button>
              ))}
            </div>
          )}

          {modo === 'imagem_custom' && (
            <div className="flex flex-wrap gap-2">
              <input ref={capaRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Arquivo da imagem de capa"
                onChange={(e) => { escolherArquivo('capa', e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" disabled={ocupado} onClick={() => capaRef.current?.click()} className={`${botao} bg-on-surface text-surface`}>
                <span className="material-symbols-outlined text-lg" aria-hidden="true">upload</span>{temImagemPropria ? 'Trocar imagem' : 'Enviar imagem'}
              </button>
              {temImagemPropria && (
                <button type="button" disabled={ocupado} onClick={() => executar(() => remover('capa'), 'Imagem removida: voltou ao visual limpo.')} className={`${botao} border border-outline-variant/50`}>
                  Remover imagem
                </button>
              )}
            </div>
          )}

          <div>
            <span className="block text-sm font-semibold mb-2">Logo</span>
            <div className="flex flex-wrap items-center gap-3">
              {atual.logoUrl && <img src={urlImagem(atual.logoUrl) ?? undefined} alt="Logo atual" className="h-10 w-auto max-w-[140px] object-contain rounded border border-outline-variant/30 bg-white p-1" />}
              <input ref={logoRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Arquivo da logo"
                onChange={(e) => { escolherArquivo('logo', e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" disabled={ocupado} onClick={() => logoRef.current?.click()} className={`${botao} border border-outline-variant/50`}>
                {atual.logoUrl ? 'Trocar logo' : 'Enviar logo'}
              </button>
              {atual.logoUrl && (
                <button type="button" disabled={ocupado} onClick={() => executar(() => remover('logo'), 'Logo removida.')} className={`${botao} text-error`}>Remover logo</button>
              )}
            </div>
          </div>

          <div className="grid gap-3">
            <label className="block">
              <span className="block text-sm font-semibold mb-1">Título</span>
              <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={80} placeholder={nomeEmpresa}
                className="w-full min-h-[44px] rounded-xl border border-outline-variant/50 bg-surface px-3 text-sm" />
            </label>
            <label className="block">
              <span className="block text-sm font-semibold mb-1">Subtítulo</span>
              <input value={subtitulo} onChange={(e) => setSubtitulo(e.target.value)} maxLength={160} placeholder="Uma frase curta (opcional)"
                className="w-full min-h-[44px] rounded-xl border border-outline-variant/50 bg-surface px-3 text-sm" />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={ocupado} onClick={salvarTudo} className={`${botao} bg-primary text-on-primary`}>Salvar tela de login</button>
            {aviso && <p role={aviso.tom === 'erro' ? 'alert' : 'status'} className={`text-sm ${aviso.tom === 'erro' ? 'text-error' : 'text-on-surface-variant'}`}>{aviso.texto}</p>}
          </div>
        </div>

        <PreviaLogin modo={modo === 'sem_imagem' ? 'sem_imagem' : previaModo} capaUrl={previaUrl}
          nome={titulo.trim() || nomeEmpresa} subtitulo={subtitulo.trim() || null} logoUrl={atual.logoUrl} />
      </div>
    </section>
  );
}

// Prévia na escala real: a tela de login (1280x800) desenhada inteira e reduzida ao espaço disponível
function PreviaLogin({ modo, capaUrl, nome, subtitulo, logoUrl }: { modo: ModoCapaLogin; capaUrl: string | null; nome: string; subtitulo: string | null; logoUrl: string | null }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [escala, setEscala] = useState(0.35);
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) => setEscala(e.contentRect.width / 1280));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const logo = urlImagem(logoUrl);
  // Mesma regra do login: só foto real divide a tela
  const comFoto = Boolean((modo === 'imagem_custom' && capaUrl) || (modo === 'preset' && ehPresetLogin(capaUrl)));
  return (
    <div ref={caixa} aria-label="Prévia da tela de login" className="relative w-full aspect-[16/10] overflow-hidden rounded-lg border border-outline-variant/40 self-start">
      <div className="absolute left-0 top-0 w-[1280px] h-[800px] flex bg-white text-[#111827] origin-top-left pointer-events-none select-none" style={{ transform: `scale(${escala})` }} aria-hidden="true">
        {comFoto && <CapaLogin className="w-1/2 h-full" modo={modo} capaUrl={capaUrl} nome={nome} />}
        <div className={`${comFoto ? 'w-1/2' : 'w-full bg-[#F6F5F4]'} h-full grid place-items-center`}>
          <div className="w-[384px] space-y-5">
            {logo && <img src={logo} alt="" className="h-12 w-auto" />}
            <p className="text-2xl font-semibold leading-snug">{nome}</p>
            <p className="text-sm text-[#6B7280]">Entre para continuar.</p>
            {['Usuário ou e-mail', 'Senha'].map((r) => (
              <div key={r} className="space-y-2"><p className="text-sm font-semibold">{r}</p><div className="h-12 rounded-xl border border-[#E5E7EB]" /></div>
            ))}
            <div className="h-12 rounded-xl bg-[#111827] text-white grid place-items-center font-semibold">Entrar</div>
          </div>
        </div>
      </div>
    </div>
  );
}
