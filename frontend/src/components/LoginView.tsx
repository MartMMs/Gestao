import React, { useState } from 'react';
import { motion } from 'motion/react';
import type { OpcoesLogin } from '../AuthContext';
import { LinksDocumentosLegais } from './DocumentosLegais';
import { EMAIL_REGEX, USUARIO_REGEX } from '@shared/validadores';

import { ByKoreBadge } from './ByKoreBadge';
import { CapaLogin } from './CapaLogin';
import { KoreLogo } from './KoreMarca';
import { urlImagem } from '../features/company/loginAparenciaApi';
import { iniciais } from './MarcaEmpresa';
import { ehPresetLogin, usaMarcaKore, type TelaLoginEmpresa } from '@shared/loginAparencia';

interface LoginViewProps {
  onLogin: (login: string, pass: string, opcoes?: OpcoesLogin) => Promise<void>;
  /** Marca da empresa do link (/login/<slug>); null = login global da Kore */
  empresa: TelaLoginEmpresa | null;
  // WhatsApp do suporte da plataforma (DDI + número), se configurado
  suporte?: string | null;
  /** Atalhos públicos da empresa (só no login dela): Painel TV e totem quando o módulo está no plano */
  onOpenTVPanel?: () => void;
  onOpenAutoatendimento?: () => void;
  error: string | null;
  /** Mesmo tema do painel (chave spa_theme): entrar não troca de claro para escuro */
  isDarkMode: boolean;
  onToggleTheme: () => void;
}

const loginValido = (valor: string) => {
  const v = valor.trim();
  // A API recebe em minúsculas: maiúscula digitada vale
  return v.includes('@') ? EMAIL_REGEX.test(v) : USUARIO_REGEX.test(v.toLowerCase());
};

export function LoginView({
  onLogin,
  empresa,
  suporte,
  onOpenTVPanel,
  onOpenAutoatendimento,
  error,
  isDarkMode: escuro,
  onToggleTheme,
}: LoginViewProps) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [verificandoRobo, setVerificandoRobo] = useState(false);
  // Campo-isca: invisível para pessoas, preenchido por robôs que completam todo campo do formulário
  const [site, setSite] = useState('');
  const [loginInvalido, setLoginInvalido] = useState(false);

  // Validação em tempo real: com "@" é e-mail; sem, usuário de acesso (mesmas regras da API)
  const validarLogin = (val: string) => {
    setLogin(val);
    // Remove o erro enquanto o usuário digita para melhorar a UX
    if (loginInvalido) {
      const isValid = loginValido(val);
      if (isValid) {
        setLoginInvalido(false);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Valida no momento do envio
    const isValid = loginValido(login);
    if (!isValid) {
      setLoginInvalido(true);
      return;
    }

    setIsLoading(true);
    await onLogin(login, password, { site, aoVerificarRobo: setVerificandoRobo });
    // Senha recusada não fica no campo (quem tenta de novo digita do zero; em tela compartilhada, ninguém a reaproveita)
    setPassword('');
    setIsLoading(false); // Desliga o spinner assim que a tentativa terminar (falhando ou não)
  };

  const logo = urlImagem(empresa?.logoUrl);
  // Login global e empresa padrão da instalação sem logo própria mostram a marca Kore (nunca o monograma "KG")
  const kore = usaMarcaKore(empresa);
  const nome = empresa?.nome ?? 'Kore';
  const t = escuro
    ? { fundo: 'bg-[#0C090A]', card: 'bg-[#151012] border-[#2A1F22]', texto: 'text-[#F5F5F4]', suave: 'text-[#A8A29E]', linha: 'bg-[#2A1F22]',
        campo: 'bg-[#1A1315] border-[#2A1F22] text-[#F5F5F4] placeholder:text-[#78716C]', cta: 'bg-[#CD1C18] hover:enabled:bg-[#9B1313]',
        mono: 'bg-[#1A1315] border-[#2A1F22] text-[#F5F5F4]', olho: 'text-[#A8A29E] hover:text-[#F5F5F4] hover:bg-white/5',
        erro: 'border-red-900/60 bg-red-950/40 text-red-200' }
    : { fundo: 'bg-[#F6F5F4]', card: 'bg-white border-[#E7E5E4]', texto: 'text-[#1C1917]', suave: 'text-[#57534E]', linha: 'bg-[#E7E5E4]',
        campo: 'bg-white border-[#D6D3D1] text-[#1C1917] placeholder:text-[#78716C]', cta: 'bg-[#9B1313] hover:enabled:bg-[#CD1C18]',
        mono: 'bg-[#F5F5F4] border-[#E7E5E4] text-[#9B1313]', olho: 'text-[#57534E] hover:text-[#1C1917] hover:bg-[#F5F5F4]',
        erro: 'border-red-200 bg-red-50 text-red-800' };
  // Botões secundários (kore-btn-sec) leem estas variáveis
  const varsEscuro = escuro ? { '--k-sec': '#1A1315', '--k-borda': '#2A1F22', '--k-texto': '#F5F5F4', '--k-sec-hover': 'rgb(205 28 24 / 0.10)', '--k-sec-texto-hover': '#F5F5F4', '--k-sec-borda-hover': 'rgb(205 28 24 / 0.45)' } : {};
  // Divide a tela só com foto real (imagem enviada ou preset); sem foto, um card único centralizado
  const comFoto = Boolean((empresa?.capaModo === 'imagem_custom' && empresa.capaUrl) || (empresa?.capaModo === 'preset' && ehPresetLogin(empresa.capaUrl)));
  const campo = `w-full rounded-md border ${t.campo} px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 transition-shadow`;
  // A marca aparece uma vez só: logo Kore no login global; logo (ou nome) da empresa no login dela
  // Título sempre sans (a regra global deixa h1 serifado: font-body vence aqui). Sem logo enviada, um monograma
  // neutro com a inicial da empresa (marca limpa, sem repetir o nome e sem "Kore")
  const cabecalho = (
    <div className="mb-8 font-body">
      {kore ? <h1 className="font-body"><KoreLogo tamanho="md" theme={escuro ? 'dark' : 'light'} /></h1> : (
        <>
          {logo
            ? <img src={logo} alt="" className="h-11 w-auto max-w-[180px] object-contain" />
            : <span aria-hidden="true" className={`grid h-11 w-11 place-items-center rounded-lg border ${t.mono} text-base font-semibold tracking-tight`}>{iniciais(nome)}</span>}
          <h1 className={`mt-5 font-body text-xl font-semibold tracking-tight ${t.texto} break-words line-clamp-2`}>{nome}</h1>
        </>
      )}
      <p className={`${kore ? 'mt-6' : 'mt-1.5'} text-sm ${t.suave}`}>Acesse sua conta</p>
    </div>
  );
  const rodape = (
    <div className={`mt-6 flex flex-col items-center gap-3 text-xs ${t.suave}`}>
      <LinksDocumentosLegais className="justify-center" />
      {/* Selo só quando o nome da empresa ainda não diz "Kore" (sem repetir a marca) */}
      {!kore && !/\bkore\b/i.test(nome) && <ByKoreBadge />}
    </div>
  );

  const formulario = (
    <>
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <motion.div role="alert" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}
                className={`rounded-md border ${t.erro} p-3 text-sm font-medium flex items-start gap-2`}>
                <span className="material-symbols-outlined text-lg" aria-hidden="true">error</span>
                {error}
              </motion.div>
            )}

            <div>
              <label htmlFor="login" className="block text-sm font-medium mb-1.5">Usuário ou e-mail</label>
              <input
                id="login" required type="text" autoComplete="username" autoCapitalize="none" spellCheck={false}
                value={login} onChange={e => validarLogin(e.target.value)}
                onBlur={() => { if (login && !loginValido(login)) setLoginInvalido(true); }}
                aria-invalid={loginInvalido}
                className={`${campo} ${loginInvalido ? '!border-red-400 focus:ring-red-200' : 'focus:ring-[#CD1C18]/20 focus:border-[#CD1C18]'}`}
                placeholder="seu.usuario ou seu@email.com"
              />
              {loginInvalido && <span className="block text-red-600 text-xs mt-1 font-medium">{login.trim() ? 'Usuário ou e-mail inválido' : 'Informe seu usuário ou e-mail'}</span>}
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium mb-1.5">Senha</label>
              <div className="relative">
                <input
                  id="password" required type={verSenha ? 'text' : 'password'} autoComplete="current-password"
                  value={password} onChange={e => setPassword(e.target.value)}
                  className={`${campo} pr-12 focus:ring-[#CD1C18]/20 focus:border-[#CD1C18]`}
                  placeholder="Digite sua senha"
                />
                <button type="button" onClick={() => setVerSenha((v) => !v)} aria-label={verSenha ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={verSenha}
                  className={`absolute right-1 top-1/2 -translate-y-1/2 h-11 w-11 grid place-items-center rounded-md ${t.olho}`}>
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{verSenha ? 'visibility_off' : 'visibility'}</span>
                </button>
              </div>
            </div>

            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <label htmlFor="campo_controle">Não preencha este campo</label>
              <input id="campo_controle" name="campo_controle" type="text" tabIndex={-1} autoComplete="off" value={site} onChange={(e) => setSite(e.target.value)} />
            </div>

            <button
              type="submit" disabled={isLoading || loginInvalido}
              className={`w-full min-h-[44px] rounded-md text-sm font-semibold text-white ${t.cta} transition-colors flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CD1C18]/40 focus-visible:ring-offset-2 ${escuro ? 'focus-visible:ring-offset-[#151012]' : ''}`}
            >
              {isLoading ? (
                <>
                  <span className="material-symbols-outlined text-lg animate-spin" aria-hidden="true">progress_activity</span>
                  {verificandoRobo ? 'Confirmando que você não é um robô...' : 'Entrando…'}
                </>
              ) : 'Entrar'}
            </button>
            <p className={`text-xs ${t.suave}`}>Esqueceu a senha? Solicite à supervisão da sua empresa.
              {suporte && <> <a className="font-semibold underline" href={`https://wa.me/${suporte}`} target="_blank" rel="noopener noreferrer">Falar com o suporte</a></>}
            </p>
          </form>

          {(onOpenTVPanel || onOpenAutoatendimento) && (
            <>
            <div className={`mt-7 mb-4 flex items-center gap-3 text-xs ${t.suave}`} role="separator" aria-label="Acesso rápido">
              <span className={`h-px flex-1 ${t.linha}`} /><span>Acesso rápido</span><span className={`h-px flex-1 ${t.linha}`} />
            </div>
            <div className={`grid gap-3 ${onOpenAutoatendimento && onOpenTVPanel ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
              {onOpenAutoatendimento && (
                <button type="button" onClick={onOpenAutoatendimento} title="Abrir o totem de autoatendimento"
                  className="kore-btn-sec min-h-[44px] px-4 rounded-md text-sm font-medium inline-flex items-center justify-center gap-2 min-w-0">
                  <span className="material-symbols-outlined text-lg" aria-hidden="true">touch_app</span>Autoatendimento
                </button>
              )}
              {onOpenTVPanel && (
                <button type="button" onClick={onOpenTVPanel} title="Abrir o Painel TV"
                  className="kore-btn-sec min-h-[44px] px-4 rounded-md text-sm font-medium inline-flex items-center justify-center gap-2 min-w-0">
                  <span className="material-symbols-outlined text-lg" aria-hidden="true">tv</span>Painel TV
                </button>
              )}
            </div>
            </>
          )}

    </>
  );

  return (
    <div className={`relative min-h-dvh w-full ${t.fundo} ${t.texto} antialiased font-body`}
      style={{ colorScheme: escuro ? 'dark' : 'light', ['--color-on-surface' as string]: escuro ? '#F5F5F4' : '#1C1917', ['--color-on-surface-variant' as string]: escuro ? '#A8A29E' : '#57534E', ...varsEscuro } as React.CSSProperties}>
      <button type="button" onClick={onToggleTheme} aria-label={escuro ? 'Mudar para modo claro' : 'Mudar para modo escuro'} title={escuro ? 'Modo claro' : 'Modo escuro'}
        className={`absolute right-3 top-3 z-10 h-11 w-11 grid place-items-center rounded-full ${t.olho}`}>
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{escuro ? 'light_mode' : 'dark_mode'}</span>
      </button>
      {comFoto ? (
        <div className="min-h-dvh flex flex-col lg:flex-row">
          <CapaLogin className="hidden lg:flex lg:w-1/2 min-h-dvh" modo={empresa!.capaModo} capaUrl={empresa!.capaUrl ?? null} nome={nome} />
          <main className={`w-full lg:w-1/2 flex flex-col justify-center ${escuro ? 'bg-[#151012]' : 'bg-white'} px-6 py-10 sm:px-12`}>
            <div className="w-full max-w-[360px] mx-auto">
              {cabecalho}
              {formulario}
              {rodape}
            </div>
          </main>
        </div>
      ) : (
        <main className="min-h-dvh flex flex-col items-center justify-center px-4 py-10">
          <div className={`w-full max-w-[440px] rounded-lg border ${t.card} p-6 sm:p-8 ${escuro ? '' : 'shadow-[0_1px_2px_rgb(28_25_23/0.04),0_8px_24px_-12px_rgb(28_25_23/0.12)]'}`}>
            {cabecalho}
            {formulario}
          </div>
          {rodape}
        </main>
      )}
    </div>
  );
}
