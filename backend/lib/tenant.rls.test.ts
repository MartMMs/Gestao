import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { comTenant, EMPRESA_PADRAO_ID } from './tenant';

/**
 * RLS fail-closed contra o Postgres de verdade (gestao_ci). Roda só com E2E_DATABASE_URL (banco de testes, com
 * superusuário): cria a role kore_app_teste (NOSUPERUSER NOBYPASSRLS) e confere o isolamento entrando por ela.
 */
const urlAdmin = process.env.E2E_DATABASE_URL;
const EMPRESA_B = '00000000-0000-4000-8000-0000000000b2';
const SENHA = 'rls_teste_local';

describe.skipIf(!urlAdmin)('RLS fail-closed (Postgres real)', () => {
  let admin: PrismaClient;
  let app: PrismaClient;

  beforeAll(async () => {
    admin = new PrismaClient({ datasourceUrl: urlAdmin });
    await admin.$executeRawUnsafe(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kore_app_teste') THEN
        CREATE ROLE kore_app_teste LOGIN PASSWORD '${SENHA}' NOSUPERUSER NOBYPASSRLS;
      END IF; END $$`);
    await admin.$executeRawUnsafe('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO kore_app_teste');
    await admin.$executeRawUnsafe('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO kore_app_teste');
    await admin.empresa.upsert({ where: { id: EMPRESA_B }, update: {}, create: { id: EMPRESA_B, nome: 'Empresa B (RLS)', slug: 'rls-teste-b' } });
    const url = new URL(urlAdmin!);
    url.username = 'kore_app_teste';
    url.password = SENHA;
    app = new PrismaClient({ datasourceUrl: url.toString() });
  });

  afterAll(async () => {
    await admin?.servico.deleteMany({ where: { empresaId: EMPRESA_B } });
    await admin?.empresa.deleteMany({ where: { id: EMPRESA_B } });
    await app?.$disconnect();
    await admin?.$disconnect();
  });

  it('sem app.empresa_id: não lê nada e não grava', async () => {
    expect(await admin.cliente.count()).toBeGreaterThan(0);
    expect(await app.cliente.count()).toBe(0);
    expect(await app.agendamento.count()).toBe(0);
    await expect(app.servico.create({ data: { nome: `RLS sem empresa ${Date.now()}`, preco: 0, duracao: 30, empresaId: EMPRESA_B } })).rejects.toThrow();
  });

  it('com a empresa padrão vê os dados dela; a configuração não vaza para a próxima transação', async () => {
    const total = await admin.cliente.count({ where: { empresaId: EMPRESA_PADRAO_ID } });
    expect(await comTenant(EMPRESA_PADRAO_ID, (tx) => tx.cliente.count(), app)).toBe(total);
    expect(await app.cliente.count()).toBe(0);
  });

  it('empresa B não vê clientes, fichas nem agendamentos da padrão e não grava em nome dela', async () => {
    const visto = await comTenant(EMPRESA_B, async (tx) => ({
      clientes: await tx.cliente.count(), fichas: await tx.fichaPreenchida.count(), agendamentos: await tx.agendamento.count(),
      editados: (await tx.cliente.updateMany({ data: { nome: 'invadido' } })).count,
      apagados: (await tx.agendamento.deleteMany({})).count,
    }), app);
    expect(visto).toEqual({ clientes: 0, fichas: 0, agendamentos: 0, editados: 0, apagados: 0 });
    await expect(comTenant(EMPRESA_B, (tx) => tx.servico.create({ data: { nome: `RLS invasor ${Date.now()}`, preco: 0, duracao: 30, empresaId: EMPRESA_PADRAO_ID } }), app)).rejects.toThrow();
  });

  it('nome de serviço repete entre empresas (unicidade por empresa)', async () => {
    const criado = await comTenant(EMPRESA_B, (tx) => tx.servico.create({ data: { nome: 'E2E Massagem', preco: 0, duracao: 30 } }), app);
    expect(criado.empresaId).toBe(EMPRESA_B);
  });
});
