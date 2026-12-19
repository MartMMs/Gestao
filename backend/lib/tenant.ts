import type { Prisma, PrismaClient } from '@prisma/client';
import { prismaBase } from '../db';

/** Empresa que recebeu os dados de antes da multiempresa (migration 20261215120000_multiempresa) */
export const EMPRESA_PADRAO_ID = '00000000-0000-4000-8000-000000000001';
export { EMPRESA_PADRAO_SLUG } from '../../shared/loginAparencia';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Roda `fn` numa transação presa a uma empresa: o set_config é local (vale só nesta transação, nunca na sessão do
 * pool), então outra requisição na mesma conexão não herda a empresa. Sem empresaId válido não roda nada.
 * As rotas usam o contexto da requisição (db.ts); isto é para quem precisa da empresa explícita (testes, Super Admin).
 */
export const comTenant = <T>(empresaId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>, cliente: Pick<PrismaClient, '$transaction'> = prismaBase) => {
  if (!UUID.test(empresaId)) throw new Error('comTenant: empresaId inválido.');
  return cliente.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.empresa_id', ${empresaId}, true)`;
    return fn(tx);
  });
};
