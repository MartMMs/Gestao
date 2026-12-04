// Assinatura discreta da plataforma: pequena e apagada, para não competir com a marca da empresa cliente
export function ByKoreBadge({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[10px] font-medium normal-case tracking-normal text-on-surface-variant/60 select-none ${className}`}>
      <img src={`${import.meta.env.BASE_URL}kore-icone.png`} alt="" width={12} height={14} className="h-3.5 w-auto opacity-70" />
      by Kore
    </span>
  );
}
