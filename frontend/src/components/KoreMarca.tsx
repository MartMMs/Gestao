// Marca da plataforma: símbolo K + wordmark "Kore", em um só componente (login, cabeçalhos, Central Master)
// Cores da marca Kore: lidas dos tokens --kore-* (index.css), única fonte da paleta
export const KORE = { fundo: 'var(--kore-bg)', borda: 'var(--kore-border)', texto: 'var(--kore-text)', suave: 'var(--kore-muted)', vermelho: 'var(--kore-accent)', vermelhoEscuro: 'var(--kore-deep)' } as const;

export const KORE_ICONE = `${import.meta.env.BASE_URL}kore-icone.png`;

/** variant mark: só o símbolo. theme dark: para fundo escuro (vinho) — wordmark branco e o símbolo sobre uma placa clara, para o vermelho não sumir */
export function KoreLogo({ tamanho = 'md', sufixo, variant = 'full', theme = 'light' }: { tamanho?: 'sm' | 'md' | 'lg'; sufixo?: string; variant?: 'full' | 'mark'; theme?: 'light' | 'dark' }) {
  const claro = theme === 'dark';
  const icone = { sm: 'h-6', md: 'h-8', lg: 'h-11' }[tamanho];
  const texto = { sm: 'text-base', md: 'text-xl', lg: 'text-3xl' }[tamanho];
  const simbolo = <img src={KORE_ICONE} alt="" className={`${icone} w-auto`} />;
  return (
    <span className="inline-flex items-center gap-2.5 select-none" role="img" aria-label="Kore">
      {claro ? <span className="rounded-xl bg-white/5 border border-white/10 p-1.5">{simbolo}</span> : simbolo}
      {variant === 'full' && <span aria-hidden="true" className={`${texto} font-bold tracking-tight`} style={{ color: claro ? '#FFFFFF' : `var(--k-texto, ${KORE.texto})` }}>
        Kore{sufixo && <span className="font-medium" style={{ color: claro ? '#A8A29E' : `var(--k-suave, ${KORE.suave})` }}> · {sufixo}</span>}
      </span>}
    </span>
  );
}
