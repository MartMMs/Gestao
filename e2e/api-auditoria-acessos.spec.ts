import { test, expect, type APIRequestContext } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { CONTAS, E2E_PASSWORD, apiBase, loginPelaTela, nomeClienteTeste, postLogin } from './credenciais';

async function auth(request: APIRequestContext, email: string) {
  const res = await postLogin(request, { data: { email, senha: E2E_PASSWORD }, headers: { 'X-Auth-Mode': 'token' } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return { Authorization: `Bearer ${(await res.json()).token}` };
}

const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

test.describe('API — trilha de acessos ao histórico de clientes', () => {
  test('supervisão vê quem abriu o histórico, com filtros; recepção e colaborador não', async ({ request }) => {
    const admin = await auth(request, CONTAS.admin);
    const colabs = (await (await request.get(`${apiBase()}/colaboradores`, { headers: admin })).json()) as Array<{ id: string; email?: string }>;
    const helena = colabs.find((c) => c.email === CONTAS.colaboradora);
    const adminId = colabs.find((c) => c.email === CONTAS.admin)?.id;
    test.skip(!helena || !adminId, 'Contas de teste não encontradas (rode o seed:ci).');

    const nome = `Auditoria Acesso ${Date.now()}`;
    const data = new Date(Date.now() + 300 * 86_400_000).toISOString().slice(0, 10);
    const criado = await request.post(`${apiBase()}/agendamentos`, {
      headers: admin, data: { collaboratorId: helena!.id, date: data, time: '11:00', serviceNames: ['E2E Massagem'], clientName: nome },
    });
    expect(criado.status(), await criado.text()).toBe(201);
    const ag = await criado.json();
    try {
      // Abrir o histórico do cliente grava o acesso
      expect((await request.get(`${apiBase()}/agendamentos?clienteId=${ag.clienteId}`, { headers: admin })).ok()).toBeTruthy();

      const supervisor = await auth(request, CONTAS.supervisor);
      const url = (q: Record<string, string>) => `${apiBase()}/auditoria/acessos-historico?${new URLSearchParams({ de: hoje(), ate: hoje(), ...q })}`;
      const res = await request.get(url({ cliente: nome.toLowerCase(), colaboradorId: adminId! }), { headers: supervisor });
      expect(res.status(), await res.text()).toBe(200);
      const pagina = await res.json();
      expect(pagina.total).toBe(1);
      expect(pagina.itens[0]).toMatchObject({ clienteNome: nome, registros: 1 });
      expect(typeof pagina.itens[0].colaboradorNome).toBe('string');

      // Abrir a ficha de saúde também grava; a recepção, que é recusada, não deixa registro
      expect((await request.get(`${apiBase()}/clientes/${ag.clienteId}/fichas`, { headers: await auth(request, CONTAS.recepcao) })).status()).toBe(403);
      expect((await request.get(`${apiBase()}/clientes/${ag.clienteId}/fichas`, { headers: admin })).status()).toBe(200);
      expect((await (await request.get(url({ cliente: nome }), { headers: supervisor })).json()).total).toBe(2);

      // Outro profissional no filtro: some
      expect((await (await request.get(url({ cliente: nome, colaboradorId: helena!.id }), { headers: supervisor })).json()).total).toBe(0);
      // Período sem o acesso: some
      expect((await (await request.get(url({ cliente: nome, de: '2020-01-01', ate: '2020-01-31' }), { headers: supervisor })).json()).total).toBe(0);
      // Período inválido: 400
      expect((await request.get(url({ de: '2026-13-01' }), { headers: supervisor })).status()).toBe(400);

      for (const conta of [CONTAS.recepcao, CONTAS.colaboradora]) {
        expect((await request.get(url({}), { headers: await auth(request, conta) })).status(), conta).toBe(403);
      }
    } finally {
      await request.delete(`${apiBase()}/agendamentos/${ag.id}`, { headers: admin, data: { version: ag.atualizadoEm } });
      await request.delete(`${apiBase()}/clientes/${ag.clienteId}`, { headers: admin });
    }
  });

  test('ficha aberta na tela conta uma vez, mesmo com a agenda mudando; as listas contam uma vez por dia', async ({ page, request }) => {
    const admin = await auth(request, CONTAS.admin);
    const nome = nomeClienteTeste('Trilha Ficha');
    const criar = async (nomeCliente: string) => {
      const r = await request.post(`${apiBase()}/clientes`, { headers: admin, data: { nome: nomeCliente, telefone: '11987654321', observacao: 'Prefere música baixa' } });
      expect(r.status(), await r.text()).toBe(201);
      return r.json();
    };
    const cliente = await criar(nome);
    const total = async (filtro: Record<string, string>) => {
      const r = await request.get(`${apiBase()}/auditoria/acessos-historico?${new URLSearchParams({ de: hoje(), ate: hoje(), ...filtro })}`, { headers: admin });
      expect(r.status(), await r.text()).toBe(200);
      return r.json();
    };
    try {
      await page.goto('/');
      await loginPelaTela(page, CONTAS.supervisor);
      await page.getByRole('button', { name: /Clientes$/ }).first().click();
      await page.getByLabel('Buscar cliente').fill(nome);
      await page.getByRole('row', { name: new RegExp(nome) }).getByRole('button', { name: nome, exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Resumo da ficha de anamnese' })).toBeVisible();
      await expect.poll(async () => (await total({ cliente: nome })).total).toBe(1);
      // Outros cadastros avisam a tela aberta (tempo real), que recarrega a lista de clientes; a ficha não é relida
      for (let i = 0; i < 2; i += 1) {
        const recarga = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/clientes') && r.request().method() === 'GET');
        const outro = await criar(nomeClienteTeste('Trilha Outro'));
        await (await recarga).finished();
        await request.delete(`${apiBase()}/clientes/${outro.id}`, { headers: admin });
      }
      expect((await total({ cliente: nome })).total).toBe(1);

      // Lista com observações: deixa registro, e recarregar no mesmo dia não repete
      const supervisor = await auth(request, CONTAS.supervisor);
      const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
      const eu = (await db.colaborador.findFirst({ where: { email: CONTAS.supervisor }, select: { id: true } }))!.id;
      const daLista = () => db.acessoHistoricoCliente.count({ where: { colaboradorId: eu, clienteId: 'lista:clientes' } });
      try {
        const antes = await daLista();
        expect(antes).toBeGreaterThan(0);
        for (let i = 0; i < 3; i += 1) expect((await request.get(`${apiBase()}/clientes`, { headers: supervisor })).ok()).toBeTruthy();
        expect(await daLista()).toBe(antes);
      } finally { await db.$disconnect(); }
      expect((await total({ colaboradorId: eu })).itens.map((a: { clienteNome: string }) => a.clienteNome)).toContain('Lista de clientes (observações)');

      // Id com byte nulo é erro de quem pediu, não falha do servidor
      expect((await request.get(`${apiBase()}/clientes/%00/fichas`, { headers: admin })).status()).toBe(400);
    } finally {
      await request.delete(`${apiBase()}/clientes/${cliente.id}`, { headers: admin });
    }
  });
});
