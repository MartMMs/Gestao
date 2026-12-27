import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { erroDaRoleDaAplicacao } from '../db';
import { comTenant, EMPRESA_PADRAO_ID } from './tenant';

/**
 * RLS fail-closed contra o Postgres de verdade (gestao_ci). Roda só com E2E_DATABASE_URL (banco de testes, com
 * superusuário): cria a role kore_app_teste (NOSUPERUSER NOBYPASSRLS) e confere o isolamento entrando por ela.
 */
const urlAdmin = process.env.E2E_DATABASE_URL;
const EMPRESA_B = '00000000-0000-4000-8000-0000000000b2';
const SENHA = 'rls_teste_local';
const NOME_CLIENTE = `RLS cliente ${Date.now()}`;

describe.skipIf(!urlAdmin)('RLS fail-closed (Postgres real)', () => {
  let admin: PrismaClient;
  let app: PrismaClient;

  beforeAll(async () => {
    admin = new PrismaClient({ datasourceUrl: urlAdmin });
    await admin.$executeRawUnsafe(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kore_app_teste') THEN
        CREATE ROLE kore_app_teste;
      END IF; END $$`);
    await admin.$executeRawUnsafe(`ALTER ROLE kore_app_teste LOGIN PASSWORD '${SENHA}' NOSUPERUSER NOBYPASSRLS`);
    await admin.$executeRawUnsafe('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO kore_app_teste');
    await admin.$executeRawUnsafe('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO kore_app_teste');
    await admin.empresa.upsert({ where: { id: EMPRESA_B }, update: {}, create: { id: EMPRESA_B, nome: 'Empresa B (RLS)', slug: 'rls-teste-b' } });
    // Banco recém-criado (CI) não tem cliente: sem este, "não lê nada" passaria sem provar nada
    const cliente = await admin.cliente.create({ data: { nome: NOME_CLIENTE, empresaId: EMPRESA_PADRAO_ID } });
    // Sem um atendimento de verdade, "a empresa B vê 0" passaria até sem RLS
    const colaborador = await admin.colaborador.findFirstOrThrow({ where: { empresaId: EMPRESA_PADRAO_ID }, select: { id: true } });
    await admin.agendamento.create({ data: { data: new Date('2020-01-01T12:00:00Z'), status: 'completed', clienteId: cliente.id, colaboradorId: colaborador.id, empresaId: EMPRESA_PADRAO_ID } });
    const url = new URL(urlAdmin!);
    url.username = 'kore_app_teste';
    url.password = SENHA;
    app = new PrismaClient({ datasourceUrl: url.toString() });
  });

  afterAll(async () => {
    await admin?.agendamento.deleteMany({ where: { cliente: { nome: NOME_CLIENTE } } });
    await admin?.cliente.deleteMany({ where: { nome: NOME_CLIENTE } });
    await admin?.servico.deleteMany({ where: { empresaId: EMPRESA_B } });
    await admin?.empresa.deleteMany({ where: { id: EMPRESA_B } });
    await app?.$disconnect();
    await admin?.$disconnect();
  });

  it('sem app.empresa_id: não lê nada e não grava', async () => {
    expect(await admin.cliente.count()).toBeGreaterThan(0);
    expect(await app.cliente.count()).toBe(0);
    expect(await admin.agendamento.count()).toBeGreaterThan(0);
    expect(await app.agendamento.count()).toBe(0);
    await expect(app.servico.create({ data: { nome: `RLS sem empresa ${Date.now()}`, preco: 0, duracao: 30, empresaId: EMPRESA_B } })).rejects.toThrow(/row-level security/);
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
    await expect(comTenant(EMPRESA_B, (tx) => tx.servico.create({ data: { nome: `RLS invasor ${Date.now()}`, preco: 0, duracao: 30, empresaId: EMPRESA_PADRAO_ID } }), app)).rejects.toThrow(/row-level security/);
  });

  it('nome de serviço repete entre empresas (unicidade por empresa)', async () => {
    const criado = await comTenant(EMPRESA_B, (tx) => tx.servico.create({ data: { nome: 'E2E Massagem', preco: 0, duracao: 30 } }), app);
    expect(criado.empresaId).toBe(EMPRESA_B);
  });

  it('toda tabela com empresaId tem RLS ligado, forçado e com política (uma tabela nova sem isso vazaria)', async () => {
    const tabelas = await admin.$queryRaw<{ nome: string; ligado: boolean; forcado: boolean; politicas: bigint }[]>`
      SELECT c.relname::text AS nome, c.relrowsecurity AS ligado, c.relforcerowsecurity AS forcado,
             (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) AS politicas
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'empresaId' AND NOT a.attisdropped
      WHERE n.nspname = 'public' AND c.relkind = 'r'`;
    expect(tabelas.length).toBeGreaterThanOrEqual(16);
    expect(tabelas.filter((t) => !t.ligado || !t.forcado || t.politicas === 0n).map((t) => t.nome)).toEqual([]);
  });

  it('a produção recusa a role que ignora o RLS e aceita a da aplicação', async () => {
    expect(await erroDaRoleDaAplicacao(admin)).toMatch(/ignora o RLS/);
    expect(await erroDaRoleDaAplicacao(app)).toBeNull();
  });
});
