import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { apiBase, authHeaders } from './credenciais';

// Página pública /kore e teste grátis de 14 dias. Global (em série, no fim): cria uma empresa nova; no fim ela é
// suspensa e excluída pelo /master, para a plataforma voltar a ter uma empresa só (o login dos outros specs depende disso)
const MASTER_EMAIL = process.env.MASTER_EMAIL ?? 'master@kore.test';
const MASTER_SENHA = process.env.MASTER_SENHA ?? '';
const PRINTS = process.env.PRINTS_LANDING ?? '/tmp/prints-landing';
const sufixo = Date.now().toString(36);
const NOME = `Clínica Trial ${sufixo}`;
const EMAIL = `dona.trial.${sufixo}@kore.test`;
const SENHA = `SenhaTrial-${sufixo}`;
const WHATS = '(62) 98234-5678';

let cookieMaster = '';
let empresa: { id: string; slug: string } | null = null;

test.describe.configure({ mode: 'serial' });
test.skip(!MASTER_SENHA, 'Defina MASTER_SENHA (Super Admin de teste criado por scripts/criar-super-admin.ts).');

const semCorteHorizontal = async (page: Page) => {
  const { scroll, cliente } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, cliente: document.documentElement.clientWidth }));
  expect(scroll, 'sem scroll horizontal').toBeLessThanOrEqual(cliente);
};

test.beforeAll(async ({ request }) => {
  mkdirSync(PRINTS, { recursive: true });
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

test('1. API: sem aceite dos termos ou sem X-Requested-With o teste grátis é recusado', async ({ request }) => {
  const corpo = { nomeEmpresa: NOME, segmento: 'clinica_saude', nomeProprietario: 'Dona Trial', email: EMAIL, whatsapp: WHATS, senha: SENHA };
  const semCabecalho = await request.post(`${apiBase()}/publico/trial`, { data: { ...corpo, aceiteTermos: true } });
  expect(semCabecalho.status()).toBe(403);
  for (const aceiteTermos of [undefined, false, 'true']) {
    const r = await request.post(`${apiBase()}/publico/trial`, { data: { ...corpo, aceiteTermos }, headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    expect(r.status(), String(aceiteTermos)).toBe(400);
    expect((await r.json()).erro).toMatch(/aceite os Termos/);
  }
});

test('2. visitante abre /kore, cria a conta de teste e cai no painel com serviços e link prontos', async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/kore');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('sem horário duplicado');
  await expect(page.getByRole('heading', { name: 'Planos sem letra miúda' })).toBeVisible();
  for (const plano of ['Solo', 'Start', 'Pro', 'Scale']) await expect(page.getByRole('heading', { name: plano, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /Ver agendamento ao vivo/ })).toHaveAttribute('target', '_blank');
  // WhatsApp é argumento de upgrade: só aparece nos cartões Pro e Scale
  const cartao = (nome: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: nome, exact: true }) });
  for (const nome of ['Pro', 'Scale']) await expect(cartao(nome)).toContainText('Lembretes automáticos por WhatsApp');
  for (const nome of ['Solo', 'Start']) await expect(cartao(nome)).not.toContainText('WhatsApp');
  await semCorteHorizontal(page);
  await page.screenshot({ path: `${PRINTS}/landing-desktop.png`, fullPage: true });

  await page.getByRole('button', { name: /Começar 14 dias grátis/ }).click();
  const form = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Crie sua conta de teste' }) });
  await form.getByLabel('Nome da empresa').fill(NOME);
  await form.getByLabel('Segmento').selectOption('clinica_saude');
  await form.getByLabel('Seu nome').fill('Dona Trial');
  await form.getByLabel(/E-mail/).fill(EMAIL);
  await form.getByLabel('WhatsApp com DDD').fill(WHATS);
  await form.getByLabel('Crie uma senha').fill(SENHA);
  // Sem o aceite, a tela nem envia
  await form.getByRole('button', { name: 'Criar conta e entrar' }).click();
  await expect(form.getByRole('alert')).toContainText('aceite os Termos');
  await form.getByRole('button', { name: 'Ler os termos' }).click();
  await expect(form.getByText('2. Papéis na LGPD')).toBeVisible();
  await form.getByRole('checkbox', { name: /Li e aceito os Termos/ }).check();
  await form.getByRole('button', { name: 'Criar conta e entrar' }).click();

  // Já logado: termos aceitos no cadastro (sem o modal de aceite) e o cartão de primeiros passos
  const passos = page.getByRole('region', { name: /Primeiros passos/ });
  await expect(passos).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('dialog', { name: 'Termos de Uso e Privacidade' })).toHaveCount(0);
  await expect(passos).toContainText(/clinica-trial-/);
  await passos.getByRole('button', { name: 'Recolher' }).click();
  await expect(passos.getByText('Ajuste os serviços')).toHaveCount(0);
  await passos.getByRole('button', { name: 'Mostrar' }).click();

  const servicos = await request.get(`${apiBase()}/servicos`, { headers: await authHeaders(request, EMAIL, SENHA) });
  expect(servicos.status()).toBe(200);
  expect(((await servicos.json()) as Array<{ nome: string }>).map((s) => s.nome).sort()).toEqual(['Consulta', 'Retorno']);
});

test('3. a empresa aparece no filtro Trial do /master com o WhatsApp, 14 dias e WhatsApp desligado', async ({ page, request }) => {
  const lista = await request.get(`${apiBase()}/master/empresas`, { headers: { Cookie: cookieMaster } });
  const achada = ((await lista.json()) as Array<Record<string, unknown>>).find((e) => e.nome === NOME);
  expect(achada).toMatchObject({ status: 'trial', moduloWhatsapp: false, planoCodigo: 'start', contatoWhatsapp: '62982345678', termosVersao: expect.any(String) });
  empresa = { id: String(achada!.id), slug: String(achada!.slug) };
  const dias = (new Date(String(achada!.trialAte)).getTime() - Date.now()) / 86_400_000;
  expect(dias).toBeGreaterThan(13.9);
  expect(dias).toBeLessThanOrEqual(14);

  await page.goto('/master');
  await page.getByLabel('E-mail').fill(MASTER_EMAIL);
  await page.getByLabel('Senha', { exact: true }).fill(MASTER_SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('tab', { name: /^Trial/ }).click();
  const linha = page.getByTestId(`empresa-${empresa.slug}`);
  await expect(linha).toBeVisible();
  await expect(linha.getByTestId('contato-whatsapp')).toHaveText('WhatsApp (62) 98234-5678');
  await expect(linha.getByTestId('contato-whatsapp')).toHaveAttribute('href', 'https://wa.me/5562982345678');
});

test('4. landing no celular (375x812) sem corte; selo "by Kore" do totem leva à landing', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/kore');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await semCorteHorizontal(page);
  await page.screenshot({ path: `${PRINTS}/landing-mobile-375x812.png`, fullPage: true });

  await page.goto('/totem');
  const selo = page.getByRole('link', { name: /by Kore/ });
  await expect(selo).toBeVisible({ timeout: 20_000 });
  await expect(selo).toHaveAttribute('href', '/kore');
  await expect(selo).toHaveAttribute('target', '_blank');
  await expect(selo).toHaveAttribute('rel', /noopener/);
});
