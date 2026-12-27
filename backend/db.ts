import { Prisma, PrismaClient } from '@prisma/client';
import { config } from './env';
import { empresaAtual } from './lib/contexto';

// O hash da senha e a versão do token (que invalida sessões) nunca saem do banco por padrão; só o login pede
// explicitamente com `omit: { senha: false, versaoToken: false }` (e a checagem do token, com `select`).
// As listas de habilidades em texto (antes da tabela Habilidade) ficam no banco só para voltar de versão: não saem
const omit = {
  colaborador: { senha: true, versaoToken: true, habilidadesLegado: true },
  servico: { habilidadesPermitidasLegado: true },
} as const;

/**
 * Cliente de sistema (DATABASE_URL: migrador com BYPASSRLS). Só para o que acontece antes de saber a empresa ou acima
 * dela: conferir sessão e login (e-mail é único na plataforma), achar a empresa pelo slug, Super Admin, e listar as
 * empresas nas tarefas em segundo plano. Nunca para dados de uma empresa em rota comum.
 */
export const prismaSistema = new PrismaClient({ omit });

// Conexão da aplicação (DATABASE_APP_URL: kore_app, NOBYPASSRLS)
export const prismaBase = new PrismaClient({ datasourceUrl: config.databaseAppUrl, omit });

// '' = nenhuma empresa: a política compara com NULL e nada passa
const definirNaTransacao = (db: Pick<PrismaClient, '$executeRaw'> | Prisma.TransactionClient) =>
  db.$executeRaw`SELECT set_config('app.empresa_id', ${empresaAtual() ?? ''}, true)`;

/**
 * Cliente da aplicação: cada operação vai numa transação curta com a empresa do contexto (set_config local, nunca na
 * sessão do pool). Dentro de transacaoComTravas a empresa já foi definida no começo da transação.
 */
const prismaComEmpresa = prismaBase.$extends({
  query: {
    // SQL cru também roda na empresa do contexto (sem isso o RLS devolve zero linhas)
    async $queryRaw({ args, query }) {
      const [, resultado] = await prismaBase.$transaction([definirNaTransacao(prismaBase) as never, query(args)]);
      return resultado;
    },
    async $executeRaw({ args, query }) {
      const [, resultado] = await prismaBase.$transaction([definirNaTransacao(prismaBase) as never, query(args)]);
      return resultado;
    },
    $allModels: {
      async $allOperations({ args, query }) {
        const [, resultado] = await prismaBase.$transaction([definirNaTransacao(prismaBase) as never, query(args)]);
        return resultado;
      },
    },
  },
  // Mesma API do cliente base (a extensão só envolve cada operação): o resto do código continua tipado como antes
}) as unknown as typeof prismaBase;

// $transaction do cliente da aplicação também começa definindo a empresa (só a forma interativa).
// Sem isso, uma transação aberta direto no prisma rodaria sem app.empresa_id e o RLS devolveria zero linhas
const transacao = ((arg: unknown, opcoes?: Parameters<typeof prismaBase.$transaction>[1]) => {
  if (typeof arg === 'function') return transacaoNaEmpresa(arg as (tx: Prisma.TransactionClient) => Promise<unknown>, opcoes as never);
  // Em lote, cada consulta do cliente da aplicação já abre a própria transação: use a forma interativa
  throw new Error('prisma.$transaction([...]) não é suportado no cliente da aplicação; use prisma.$transaction(async (tx) => ...).');
}) as typeof prismaBase.$transaction;
export const prisma = new Proxy(prismaComEmpresa, {
  get: (alvo, prop, receptor) => (prop === '$transaction' ? transacao : Reflect.get(alvo, prop, receptor)),
});

/** Transação interativa presa à empresa do contexto (a usada por transacaoComTravas) */
export const transacaoNaEmpresa = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, opcoes?: { isolationLevel?: Prisma.TransactionIsolationLevel; timeout?: number; maxWait?: number }) =>
  prismaBase.$transaction(async (tx) => {
    await definirNaTransacao(tx);
    return fn(tx);
  }, opcoes);

/** O contrário vale para a conexão de sistema (login e Super Admin): ela precisa enxergar todas as empresas */
export const erroDaRoleDeSistema = async () => {
  const [role] = await prismaSistema.$queryRaw<{ nome: string; ignora: boolean }[]>`
    SELECT rolname::text AS nome, (rolsuper OR rolbypassrls) AS ignora FROM pg_roles WHERE rolname = current_user`;
  // Sem BYPASSRLS o login não enxerga ninguém (RLS FORCE): a API subiria "saudável" e ninguém entraria
  return role?.ignora ? null : `DATABASE_URL usa a role "${role?.nome ?? '?'}" sem BYPASSRLS: ninguém conseguiria entrar. Rode: ALTER ROLE "${role?.nome ?? '?'}" BYPASSRLS;`;
};

/**
 * Erro se a conexão da aplicação consegue ignorar o RLS (superusuário ou BYPASSRLS): o isolamento entre empresas não
 * existiria. A produção confere antes de subir; não basta a variável estar definida.
 */
export const erroDaRoleDaAplicacao = async (cliente: Pick<PrismaClient, '$queryRaw'> = prismaBase): Promise<string | null> => {
  const [role] = await cliente.$queryRaw<{ nome: string; ignora: boolean }[]>`
    SELECT rolname::text AS nome, (rolsuper OR rolbypassrls) AS ignora FROM pg_roles WHERE rolname = current_user`;
  return role && !role.ignora ? null : `DATABASE_APP_URL usa a role "${role?.nome ?? '?'}", que ignora o RLS: use uma role NOSUPERUSER NOBYPASSRLS (kore_app).`;
};
