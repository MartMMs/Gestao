// Assinatura discreta da plataforma: pequena e apagada, para não competir com a marca da empresa cliente
export function ByKoreBadge({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 text-sm font-semibold normal-case tracking-normal text-on-surface-variant/80 select-none ${className}`}>
      <img src={`${import.meta.env.BASE_URL}kore-icone.png`} alt="" width={18} height={21} className="h-5 w-auto opacity-90" />
      by Kore
    </span>
  );
}
