// Assinatura discreta da plataforma: pequena e apagada, para não competir com a marca da empresa cliente.
// Com href vira link (nova aba) para a página pública da Kore
export function ByKoreBadge({ className = '', href }: { className?: string; href?: string }) {
  const conteudo = (
    <>
      <img src={`${import.meta.env.BASE_URL}kore-icone.png`} alt="" width={18} height={21} className="h-5 w-auto opacity-90" />
      by Kore
    </>
  );
  const classes = `inline-flex items-center gap-2 text-sm font-semibold normal-case tracking-normal text-on-surface-variant/80 select-none ${className}`;
  return href
    ? <a href={href} target="_blank" rel="noopener" className={`${classes} min-h-11 hover:text-on-surface-variant`} aria-label="by Kore (abre a página da Kore em nova aba)">{conteudo}</a>
    : <span className={classes}>{conteudo}</span>;
}
