// Aparência da tela de login da empresa (/login/<slug>). Mesma lista na API (valida) e na tela (desenha)
export const MODOS_CAPA_LOGIN = ['padrao_kore', 'preset', 'imagem_custom', 'sem_imagem'] as const;
export type ModoCapaLogin = (typeof MODOS_CAPA_LOGIN)[number];

// Capas prontas para quem não quer subir foto: só CSS (nada de imagem de terceiros)
export const PRESETS_LOGIN = {
  kore_limpo: { nome: 'Visual limpo Kore', fundo: 'linear-gradient(160deg, #F8F9FA 0%, #E5E7EB 100%)', texto: '#111827' },
  minimalista_escuro: { nome: 'Minimalista escuro', fundo: 'linear-gradient(160deg, #111827 0%, #1F2937 60%, #374151 100%)', texto: '#F9FAFB' },
  clinica_estetica: { nome: 'Clínica / Estética', fundo: 'linear-gradient(150deg, #FDF2F8 0%, #FCE7F3 45%, #E0F2FE 100%)', texto: '#1F2937' },
  barbearia: { nome: 'Barbearia', fundo: 'linear-gradient(150deg, #1C1917 0%, #44403C 55%, #78350F 100%)', texto: '#FAFAF9' },
} as const;
export type PresetLogin = keyof typeof PRESETS_LOGIN;
export const ehPresetLogin = (v: unknown): v is PresetLogin => typeof v === 'string' && Object.hasOwn(PRESETS_LOGIN, v);
export const ehModoCapaLogin = (v: unknown): v is ModoCapaLogin => typeof v === 'string' && (MODOS_CAPA_LOGIN as readonly string[]).includes(v);

/** O que a tela de login de uma empresa recebe (rota pública: nada além da marca) */
export type TelaLoginEmpresa = {
  slug: string; nome: string; subtitulo: string | null; logoUrl: string | null;
  capaModo: ModoCapaLogin; capaUrl: string | null; totem: boolean;
};

/** Empresa da instalação (a da própria Kore): link sem slug e, sem logo enviada, a marca da Kore */
export const EMPRESA_PADRAO_SLUG = 'padrao';
/** Sem empresa, ou a empresa padrão sem logo: mostra a marca da Kore (login e Painel TV) */
export const usaMarcaKore = (empresa: Pick<TelaLoginEmpresa, 'slug' | 'logoUrl'> | null | undefined) =>
  !empresa || (empresa.slug === EMPRESA_PADRAO_SLUG && !empresa.logoUrl);
