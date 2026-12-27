import { useQuery } from '@tanstack/react-query';
import { fetchApi } from '../../api';
import { getApiUrl } from '../../config/api';
import type { TelaLoginEmpresa } from '@shared/loginAparencia';

export type AparenciaLogin = {
  loginCapaModo: TelaLoginEmpresa['capaModo']; loginCapaUrl: string | null; loginTitulo: string | null; loginSubtitulo: string | null; logoUrl: string | null;
};
export type TipoImagemLogin = 'capa' | 'logo';

/** As imagens vêm como /api/uploads/...: no desenvolvimento a API está em outra porta */
export const urlImagem = (url: string | null | undefined) =>
  url?.startsWith('/api/') ? `${getApiUrl().replace(/\/api\/?$/, '')}${url}` : url ?? null;

export const TIPOS_ACEITOS = ['image/jpeg', 'image/png', 'image/webp'];
/** Conferência rápida na tela (a valer é a do servidor, pelos bytes) */
export const erroDoArquivo = (arquivo: File) => {
  if (!TIPOS_ACEITOS.includes(arquivo.type)) return 'Use uma imagem JPG, PNG ou WebP.';
  if (arquivo.size > 2 * 1024 * 1024) return 'A imagem passa de 2 MB.';
  return null;
};

/** Marca da tela de login: do link /login/<slug>, do último slug usado no aparelho ou da instalação (null = Kore) */
export const useTelaLogin = (slug: string | null, ativo: boolean) => useQuery<{ empresa: TelaLoginEmpresa | null; suporte?: string | null }>({
  queryKey: ['login-tela', slug ?? ''],
  queryFn: () => fetchApi(`/empresa/login-tela${slug ? `?slug=${encodeURIComponent(slug)}` : ''}`, null),
  enabled: ativo,
  retry: false,
  staleTime: 60_000,
});
