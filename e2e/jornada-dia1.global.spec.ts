import { test, expect, type APIRequestContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { apiBase, loginPelaTela, postLogin } from './credenciais';

// Jornada completa do cliente novo (Dia 1): teste grátis (plano start) -> 2 funcionários + escala -> agendamento pela
// recepção -> conclusão -> relatório e CSV -> funcionário barrado no financeiro. Global (em série, no fim): no fim a
// empresa é suspensa e excluída pelo /master. A API não conclui atendimento que ainda não começou: o horário é
// recuado no banco de testes (E2E_DATABASE_URL), como em api-relatorio-financeiro.spec.ts
const MASTER_EMAIL = process.env.MASTER_EMAIL ?? 'master@kore.test';
const MASTER_SENHA = process.env.MASTER_SENHA ?? '';
const urlBanco = process.env.E2E_DATABASE_URL;
const sufixo = Date.now().toString(36);
const DONO = { email: `dono.dia1.${sufixo}@kore.test`, senha: `SenhaDono-${sufixo}` };
const PROF = { nome: `Ana Profissional ${sufixo}`, email: `ana.dia1.${sufixo}@kore.test`, provisoria: `Provisoria-${sufixo}`, senha: `SenhaAna-${sufixo}` };
const RECEP = { nome: `Bia Recepcao ${sufixo}`, email: `bia.dia1.${sufixo}@kore.test`, provisoria: `Provisoria2-${sufixo}`, senha: `SenhaBia-${sufixo}` };
const ROTAS_FINANCEIRAS = ['/relatorios/financeiro', '/relatorios/financeiro/atendimentos', '/plano'];

let cookieMaster = '';
let empresa: { id: string; slug: string } | null = null;
let agendamentoId = '';

test.describe.configure({ mode: 'serial' });
test.skip(!MASTER_SENHA || !urlBanco, 'Defina MASTER_SENHA e E2E_DATABASE_URL (banco de testes da API).');

const bearer = async (request: APIRequestContext, email: string, senha: string) => {
  // postLogin resolve o desafio anti-robô quando a suíte inteira já errou senhas deste IP
  const r = await postLogin(request, { data: { email, senha }, headers: { 'X-Auth-Mode': 'token' } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return { Authorization: `Bearer ${(await r.json()).token}` };
};
// Dia útil daqui a 2 a 4 dias (segunda a sábado: fora do domingo, que a empresa nova não abre)
const diaUtil = () => {
  for (let d = 2; ; d++) {
    const data = new Date(Date.now() + d * 86_400_000);
    if (data.getUTCDay() !== 0) return data.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  }
};
const hojeBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

test.beforeAll(async ({ request }) => {
  const login = await request.post(`${apiBase()}/master/login`, { data: { email: MASTER_EMAIL, senha: MASTER_SENHA } });
  expect(login.ok(), await login.text()).toBeTruthy();
  cookieMaster = (login.headers()['set-cookie'] ?? '').split(';')[0];
});

test.afterAll(async ({ request }) => {
  if (!empresa || !cookieMaster) return;
  const headers = { Cookie: cookieMaster, 'X-Requested-With': 'XMLHttpRequest' };
  await request.post(`${apiBase()}/master/empresas/${empresa.id}/suspender`, { headers });
  const r = await request.delete(`${apiBase()}/master/empresas/${empresa.id}`, { headers, data: { confirmacao: empresa.slug } });
  expect(r.status(), await r.text()).toBe(204);
});

test('1. cria a conta pelo teste grátis (plano start)', async ({ request }) => {
  const r = await request.post(`${apiBase()}/publico/trial`, {
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
    data: { nomeEmpresa: `Clínica Dia 1 ${sufixo}`, segmento: 'clinica_saude', nomeProprietario: 'Dona Dia Um', email: DONO.email, whatsapp: '(62) 98234-5678', senha: DONO.senha, aceiteTermos: true },
  });
  expect(r.status(), await r.text()).toBe(201);
  const { slug } = await r.json() as { slug: string };
  const lista = await (await request.get(`${apiBase()}/master/empresas`, { headers: { Cookie: cookieMaster } })).json() as Array<{ id: string; slug: string; planoCodigo: string; status: string }>;
  const achada = lista.find((e) => e.slug === slug);
  expect(achada).toMatchObject({ planoCodigo: 'start', status: 'trial' });
  empresa = { id: achada!.id, slug: achada!.slug };
});

test('2. cadastra 2 funcionários (profissional e recepção) e configura a escala do dia', async ({ request }) => {
  const dono = await bearer(request, DONO.email, DONO.senha);
  for (const [f, papel] of [[PROF, 'collaborator'], [RECEP, 'receptionist']] as const) {
    const r = await request.post(`${apiBase()}/colaboradores`, { headers: dono, data: { nome: f.nome, email: f.email, papel, senha: f.provisoria, cargo: papel === 'collaborator' ? 'Esteticista' : 'Recepção' } });
    expect(r.status(), await r.text()).toBe(201);
  }
  const equipe = await (await request.get(`${apiBase()}/colaboradores`, { headers: dono })).json() as Array<{ id: string; email: string }>;
  const ana = equipe.find((c) => c.email === PROF.email)!;
  const escala = await request.post(`${apiBase()}/escala/override`, { headers: dono, data: { colaboradorId: ana.id, data: diaUtil(), tipo: 'trabalho', turno: '08:00-18:00' } });
  expect(escala.status(), await escala.text()).toBe(200);
  // Primeiro acesso dos dois: trocam a senha provisória
  for (const f of [PROF, RECEP]) {
    const h = await bearer(request, f.email, f.provisoria);
    const t = await request.post(`${apiBase()}/minha-senha`, { headers: h, data: { senhaAtual: f.provisoria, senha: f.senha } });
    expect(t.status(), await t.text()).toBe(200);
  }
});

test('3. agenda pela recepção e conclui o atendimento', async ({ request }) => {
  const recep = await bearer(request, RECEP.email, RECEP.senha);
  const equipe = await (await request.get(`${apiBase()}/colaboradores`, { headers: recep })).json() as Array<{ id: string; email: string }>;
  const ana = equipe.find((c) => c.email === PROF.email)!;
  const r = await request.post(`${apiBase()}/agendamentos`, {
    headers: recep, data: { collaboratorId: ana.id, date: diaUtil(), time: '10:00', serviceNames: ['Consulta'], clientName: `Cliente Dia Um ${sufixo}`, contact: '(62) 99876-5432' },
  });
  expect(r.status(), await r.text()).toBe(201);
  agendamentoId = (await r.json()).id;

  // O cliente veio: o horário passa a ser de agora há pouco (a API só conclui o que já começou)
  const banco = new PrismaClient({ datasourceUrl: urlBanco });
  let versao = '';
  try {
    const ag = await banco.agendamento.update({ where: { id: agendamentoId }, data: { data: new Date(Date.now() - 5 * 60_000) } });
    versao = ag.atualizadoEm.toISOString();
  } finally {
    await banco.$disconnect();
  }
  const concluido = await request.patch(`${apiBase()}/agendamentos/${agendamentoId}/concluir`, { headers: recep, data: { version: versao } });
  expect(concluido.status(), await concluido.text()).toBe(200);
  expect((await concluido.json()).status).toBe('completed');
});

test('4. dono confere o valor no relatório financeiro e exporta o CSV', async ({ page, request }) => {
  const dono = await bearer(request, DONO.email, DONO.senha);
  const rel = await (await request.get(`${apiBase()}/relatorios/financeiro?de=${hojeBR()}&ate=${hojeBR()}`, { headers: dono })).json() as {
    totais: { faturamento: number; concluidos: number }; profissionais: Array<{ nome: string; faturamento: number; concluidos: number }>;
  };
  expect(rel.totais).toMatchObject({ faturamento: 200, concluidos: 1 });
  expect(rel.profissionais.find((p) => p.nome === PROF.nome)).toMatchObject({ faturamento: 200, concluidos: 1 });

  await page.goto('/');
  await loginPelaTela(page, DONO.email, DONO.senha);
  await page.getByRole('button', { name: /Relatórios$/ }).first().click();
  const exportar = page.getByRole('button', { name: /Exportar planilha/ });
  await expect(exportar).toBeEnabled({ timeout: 30_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), exportar.click()]);
  const csv = readFileSync((await download.path())!, 'utf8');
  expect(csv.charCodeAt(0), 'BOM UTF-8 para o Excel').toBe(0xfeff);
  expect(csv).toContain('"Profissional";"Atendimentos concluídos";"Faturamento"');
  expect(csv).toContain(`"${PROF.nome}";"1";"200,00"`);
});

test('5. funcionários não veem o financeiro: 403 na API e sem a aba na tela', async ({ page, request }) => {
  for (const f of [PROF, RECEP]) {
    const h = await bearer(request, f.email, f.senha);
    for (const rota of ROTAS_FINANCEIRAS) {
      const r = await request.get(`${apiBase()}${rota}${rota.startsWith('/relatorios') ? `?de=${hojeBR()}&ate=${hojeBR()}` : ''}`, { headers: h });
      expect(r.status(), `${f.email} em ${rota}`).toBe(403);
      expect(JSON.stringify(await r.json())).not.toMatch(/faturamento|200/);
    }
  }
  await page.goto('/');
  await loginPelaTela(page, PROF.email, PROF.senha);
  await expect(page.getByText(PROF.nome.split(' ')[0]).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /Relatórios/ })).toHaveCount(0);
  await expect(page.getByText(/Exportar planilha|Faturamento/)).toHaveCount(0);
});
