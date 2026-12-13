import { Prisma, PrismaClient } from '@prisma/client';
import { config } from '../env';

/** Empresa que recebeu os dados de antes da multiempresa (migration 20261215120000_multiempresa) */
export const EMPRESA_PADRAO_ID = '00000000-0000-4000-8000-000000000001';
export const EMPRESA_PADRAO_SLUG = 'padrao';

// Conexão da role da aplicação (kore_app, NOBYPASSRLS): aqui o RLS vale. Sem DATABASE_APP_URL (dev), usa a mesma
// do migrador, e o RLS fica sem efeito se ela for superusuário (aviso no env.ts)
const prismaApp = new PrismaClient({ datasourceUrl: config.databaseAppUrl });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Roda `fn` numa transação presa a uma empresa: o set_config é local (vale só nesta transação, nunca na sessão do
 * pool), então outra requisição na mesma conexão não herda a empresa. Sem empresaId válido não roda nada.
 */
export const comTenant = <T>(empresaId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>, cliente: PrismaClient = prismaApp) => {
  if (!UUID.test(empresaId)) throw new Error('comTenant: empresaId inválido.');
  return cliente.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.empresa_id', ${empresaId}, true)`;
    return fn(tx);
  });
};
