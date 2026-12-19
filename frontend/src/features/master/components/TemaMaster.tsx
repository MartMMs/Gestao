import React, { useEffect, useState } from 'react';

// Tema do console: claro/escuro salvo no aparelho; no 1º acesso segue o sistema
export type Tema = 'claro' | 'escuro';
const CHAVE_TEMA = 'kore-master-theme';
// Paleta Kore (Chili Spice): mesmos valores dos tokens --kore-* do index.css
const PALETAS: Record<Tema, Record<string, string>> = {
  escuro: {
    '--k-bg': '#0C090A', '--k-surf': '#151012', '--k-hover': '#1E1619', '--k-borda': '#2A1F22', '--k-texto': '#F5F5F4', '--k-suave': '#A8A29E',
    '--k-acento': '#CD1C18', '--k-perigo': '#F87171', '--k-anel': 'rgba(255,168,150,0.2)',
    '--k-sec': '#1A1315', '--k-sec-borda-hover': 'rgba(255,168,150,0.35)', '--k-sec-hover': 'rgba(56,0,10,0.6)', '--k-sec-texto-hover': '#F5F5F4',
  },
  claro: {
    '--k-bg': '#FAFAFA', '--k-surf': '#FFFFFF', '--k-hover': '#F5F5F4', '--k-borda': '#E7E5E4', '--k-texto': '#1C1917', '--k-suave': '#57534E',
    '--k-acento': '#9B1313', '--k-perigo': '#B91C1C', '--k-anel': 'rgba(155,19,19,0.2)',
    '--k-sec': '#FFFFFF', '--k-sec-borda-hover': 'rgba(155,19,19,0.35)', '--k-sec-hover': 'rgba(255,168,150,0.12)', '--k-sec-texto-hover': '#38000A',
  },
};
const temaInicial = (): Tema => {
  try {
    const salvo = localStorage.getItem(CHAVE_TEMA);
    if (salvo === 'claro' || salvo === 'escuro') return salvo;
  } catch { /* sem localStorage */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro';
};
// Tema só dentro do container do console (.kore-master-scope): nada vai para o <html>/<body>, então
// login, painel e totem das empresas nunca herdam cores, fontes ou o modo escuro da Central
type EstiloTema = React.CSSProperties & Record<string, string>;
export const useTemaKore = () => {
  const [tema, setTema] = useState<Tema>(temaInicial);
  useEffect(() => {
    try { localStorage.setItem(CHAVE_TEMA, tema); } catch { /* sem localStorage */ }
  }, [tema]);
  useEffect(() => {
    const titulo = document.title;
    document.title = 'Kore · Central Master';
    return () => { document.title = titulo; };
  }, []);
  const p = PALETAS[tema];
  const estilo = {
    ...p, colorScheme: tema === 'escuro' ? 'dark' : 'light',
    '--color-primary': p['--k-texto'], '--color-on-primary': p['--k-bg'], '--color-error': p['--k-perigo'],
    '--color-surface': p['--k-surf'], '--color-surface-container': p['--k-hover'], '--color-surface-container-low': p['--k-surf'],
    '--color-surface-container-lowest': p['--k-surf'], '--color-surface-container-high': p['--k-hover'],
    '--color-on-surface': p['--k-texto'], '--color-on-surface-variant': p['--k-suave'], '--color-outline-variant': p['--k-borda'],
  } as EstiloTema;
  return [tema, () => setTema((t) => (t === 'escuro' ? 'claro' : 'escuro')), estilo] as const;
};

export function BotaoTema({ tema, alternar, compacto = false }: { tema: Tema; alternar: () => void; compacto?: boolean }) {
  const proximo = tema === 'escuro' ? 'claro' : 'escuro';
  return (
    <button type="button" onClick={alternar} aria-label={`Alternar tema (usar ${proximo})`} title={`Usar tema ${proximo}`}
      className={`${compacto ? 'h-10 w-10' : 'min-h-[36px] w-full px-2.5 gap-2 justify-start'} inline-flex items-center justify-center rounded-md text-sm text-[var(--k-suave)] hover:text-[var(--k-texto)] hover:bg-[var(--k-hover)]`}>
      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{tema === 'escuro' ? 'light_mode' : 'dark_mode'}</span>
      {!compacto && <span>Tema {proximo}</span>}
    </button>
  );
}
