import { urlImagem } from '../features/company/loginAparenciaApi';

/** Marca da empresa (login, agendamento público, painel interno, Painel TV): a logo enviada no /master, sem cortar e sem
 * caixa branca chapada; sem logo, um monograma com as iniciais. Nunca o símbolo da Kore no lugar da logo da clínica */
export function iniciais(nome: string) {
  const partes = nome.trim().split(/\s+/).filter((p) => /^[\p{L}\p{N}]/u.test(p));
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase() || '•';
}

export function MarcaEmpresa({ nome, logoUrl, tamanho = 'md', escuro = false }: { nome: string; logoUrl?: string | null; tamanho?: 'sm' | 'md' | 'lg'; escuro?: boolean }) {
  const caixa = { sm: 'h-10 w-10 text-sm', md: 'h-11 w-11 text-base', lg: 'h-20 w-20 text-3xl' }[tamanho];
  const logo = urlImagem(logoUrl);
  const borda = escuro ? 'bg-white/5 border-white/10' : 'bg-surface-container-low border-outline-variant/40 dark:bg-white/5 dark:border-white/10';
  return (
    <span className={`${caixa} shrink-0 grid place-items-center rounded-xl border overflow-hidden ${logo ? 'p-1' : ''} ${borda}`}>
      {logo
        ? <img src={logo} alt="" className="max-h-full max-w-full object-contain" />
        : <span aria-hidden="true" className={`font-semibold tracking-tight ${escuro ? 'text-white/90' : 'text-primary dark:text-on-surface'}`}>{iniciais(nome)}</span>}
    </span>
  );
}
