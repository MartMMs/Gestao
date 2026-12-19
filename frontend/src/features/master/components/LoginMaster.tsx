import React, { useState } from 'react';
import { KoreLogo } from '../../../components/KoreMarca';
import { ErroMaster, entrarMaster } from '../masterApi';
import { BOTAO, CAMPO, CARTAO, NUM, mensagem, Aviso } from './comum';
import { type Tema, BotaoTema } from './TemaMaster';

export function LoginMaster({ onEntrar, tema, alternarTema }: { onEntrar: () => void; tema: Tema; alternarTema: () => void }) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [pedeCodigo, setPedeCodigo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      await entrarMaster(email, senha, pedeCodigo ? codigo : undefined);
      onEntrar();
    } catch (err) {
      if (err instanceof ErroMaster && err.code === 'TOTP_NECESSARIO') {
        // Primeira vez: só pede o código (não é erro); depois, mostra o motivo (código errado ou já usado)
        if (pedeCodigo) setErro(err.message);
        setPedeCodigo(true);
      } else setErro(mensagem(err, 'Falha no login.'));
    } finally {
      setEnviando(false);
    }
  };
  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-[var(--k-bg)] text-[var(--k-texto)]">
      <div className="absolute top-3 right-3"><BotaoTema tema={tema} alternar={alternarTema} compacto /></div>
      <form onSubmit={enviar} className={`${CARTAO} w-full max-w-sm p-7 space-y-5`} aria-labelledby="master-titulo">
        <div className="space-y-4">
          <KoreLogo tamanho="md" />
          <div>
            <h1 id="master-titulo" className="text-lg font-semibold tracking-tight">Kore · Central Master</h1>
            <p className="text-sm text-[var(--k-suave)]">Acesso restrito à equipe da plataforma.</p>
          </div>
        </div>
        <label className="block text-sm font-medium">E-mail
          <input className={`${CAMPO} mt-1.5`} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <div>
          <label htmlFor="master-senha" className="block text-sm font-medium">Senha</label>
          <div className="relative mt-1.5">
            <input id="master-senha" className={`${CAMPO} pr-11`} type={verSenha ? 'text' : 'password'} autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
            <button type="button" onClick={() => setVerSenha((v) => !v)} aria-label={verSenha ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={verSenha}
              className="absolute right-0.5 top-1/2 -translate-y-1/2 h-9 w-10 grid place-items-center rounded-md text-[var(--k-suave)] hover:text-[var(--k-texto)]">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{verSenha ? 'visibility_off' : 'visibility'}</span>
            </button>
          </div>
        </div>
        {pedeCodigo && (
          <div className="space-y-1.5">
            <label className="block text-sm font-medium">Código do autenticador
              <input className={`${CAMPO} mt-1.5 tracking-[0.4em] ${NUM}`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} required autoFocus />
            </label>
            <p className="text-xs text-[var(--k-suave)]">Abra o app autenticador e digite os 6 números.</p>
          </div>
        )}
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        <button type="submit" disabled={enviando} className={`${BOTAO} w-full text-white bg-[var(--k-acento)] hover:opacity-90`}>{enviando ? 'Entrando...' : 'Entrar'}</button>
      </form>
    </main>
  );
}
