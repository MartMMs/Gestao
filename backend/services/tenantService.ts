import { formatoDeSlug } from '../../shared/slug';
import type { Empresa } from '@prisma/client';
import { prismaSistema } from '../db';
import { config } from '../env';
import { redisService } from './redisService';

/** O que a API precisa saber da empresa em toda requisição: situação, módulos e limite (nunca sai em rota pública) */
export type MetaEmpresa = Pick<Empresa,
  'id' | 'slug' | 'nome' | 'status' | 'trialAte' | 'limiteProfissionais' | 'moduloAutoatendimento' | 'moduloWhatsapp' | 'moduloAnamnese' | 'moduloRh'>;

const CAMPOS = {
  id: true, slug: true, nome: true, status: true, trialAte: true, limiteProfissionais: true,
  moduloAutoatendimento: true, moduloWhatsapp: true, moduloAnamnese: true, moduloRh: true,
} as const;
// Cache curto: uma suspensão no Super Admin invalida na hora; sem invalidar (outra instância), vale em até 30 s
const TTL_SEGUNDOS = 30;
const chaveMeta = (id: string) => `tenant:meta:${id}`;
const chaveSlug = (slug: string) => `tenant:slug:${slug}`;

const guardar = async (meta: MetaEmpresa) => {
  // Só cache: com o Redis fora, vale o que veio do banco
  await Promise.all([
    redisService.set(chaveMeta(meta.id), JSON.stringify(meta), TTL_SEGUNDOS),
    redisService.set(chaveSlug(meta.slug), meta.id, TTL_SEGUNDOS),
  ]).catch(() => undefined);
  return meta;
};
const ler = (bruto: string | null): MetaEmpresa | null => {
  if (!bruto) return null;
  const meta = JSON.parse(bruto) as MetaEmpresa;
  return { ...meta, trialAte: meta.trialAte ? new Date(meta.trialAte) : null };
};

export const metaDaEmpresa = async (empresaId: string): Promise<MetaEmpresa | null> => {
  const emCache = ler(await redisService.get(chaveMeta(empresaId)).catch(() => null));
  if (emCache) return emCache;
  const meta = await prismaSistema.empresa.findUnique({ where: { id: empresaId }, select: CAMPOS });
  return meta ? guardar(meta) : null;
};

export const metaPorSlug = async (slug: string): Promise<MetaEmpresa | null> => {
  const normalizado = slug.toLowerCase();
  if (!formatoDeSlug(normalizado)) return null;
  const id = await redisService.get(chaveSlug(normalizado)).catch(() => null);
  if (id) return metaDaEmpresa(id);
  const meta = await prismaSistema.empresa.findUnique({ where: { slug: normalizado }, select: CAMPOS });
  return meta ? guardar(meta) : null;
};

/** Trial vencido conta como suspensa */
export const empresaSuspensa = (meta: Pick<MetaEmpresa, 'status' | 'trialAte'>, agora = new Date()) =>
  meta.status === 'suspensa' || (meta.status === 'trial' && meta.trialAte !== null && meta.trialAte.getTime() < agora.getTime());

/** Por que a empresa não entra e com quem falar (só para quem já provou a senha ou a sessão) */
export const mensagemSuspensa = (meta: Pick<MetaEmpresa, 'status'> | null) => {
  const contato = config.whatsappSuporte ? `Fale com o suporte pelo WhatsApp +${config.whatsappSuporte}` : 'Fale com o suporte da plataforma';
  return meta?.status === 'trial' ? `O teste grátis desta empresa terminou. ${contato} para continuar; os dados estão guardados.` : `O acesso desta empresa está suspenso. ${contato}.`;
};

/** Empresa que atende pelo link público: existe, não está suspensa e tem o autoatendimento ligado */
export const empresaPublicaPorSlug = async (slug: string) => {
  const meta = await metaPorSlug(slug);
  return meta && !empresaSuspensa(meta) && meta.moduloAutoatendimento ? meta : null;
};

/** Plataforma com uma empresa ativa só (instalação própria): slug dela, para o login sem link mostrar a marca da casa.
 *  Com várias empresas: null (o login sem link é o da Kore). Cache de 60 s ('-' = várias ou nenhuma) */
export const slugDaEmpresaUnica = async (): Promise<string | null> => {
  const emCache = await redisService.get('tenant:unica').catch(() => null);
  if (emCache) return emCache === '-' ? null : emCache;
  const ativas = await prismaSistema.empresa.findMany({ where: { status: { in: ['ativa', 'trial'] } }, select: { slug: true }, take: 2 });
  const slug = ativas.length === 1 ? ativas[0].slug : null;
  await redisService.set('tenant:unica', slug ?? '-', 60).catch(() => undefined);
  return slug;
};

export const invalidarEmpresa = async (empresa: { id: string; slug?: string }) => {
  await redisService.deleteKey('tenant:unica').catch(() => 0);
  await redisService.deleteKey(chaveMeta(empresa.id)).catch(() => 0);
  if (empresa.slug) await redisService.deleteKey(chaveSlug(empresa.slug)).catch(() => 0);
};

// Caminhos do autoatendimento que não podem virar slug (/api/autoatendimento/<slug>/... convive com as rotas sem slug)
export { slugValido } from '../../shared/slug';
