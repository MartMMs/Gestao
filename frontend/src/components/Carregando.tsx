// Carregamento padrão: barras com brilho (shimmer, ver .skeleton no index.css) no lugar de "Carregando..." solto
export function Carregando({ rotulo = 'Carregando', linhas = 3, className = '' }: { rotulo?: string; linhas?: number; className?: string }) {
  return (
    <div role="status" aria-label={rotulo} className={`space-y-2.5 py-2 ${className}`}>
      <span className="sr-only">{rotulo}</span>
      {Array.from({ length: linhas }, (_, i) => <div key={i} className="skeleton h-4" style={{ width: `${[92, 75, 84, 60][i % 4]}%` }} />)}
    </div>
  );
}

// Lista vazia padrão: ícone sutil + mensagem objetiva + ação sugerida (opcional)
export function EstadoVazio({ icone = 'inbox', mensagem, acao }: { icone?: string; mensagem: string; acao?: React.ReactNode }) {
  return (
    <div className="entrar-suave flex flex-col items-center justify-center gap-2 py-10 text-center text-on-surface-variant">
      <span className="material-symbols-outlined text-3xl opacity-50" aria-hidden="true">{icone}</span>
      <p className="text-sm">{mensagem}</p>
      {acao}
    </div>
  );
}
