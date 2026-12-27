import { request as playwrightRequest, test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { io, type Socket } from 'socket.io-client';
import { PrismaClient } from '@prisma/client';
import { CONTAS, apagarClienteDeTeste, apiBase, authHeaders, diaFuturo, loginPelaTela, nomeClienteTeste, postLogin } from './credenciais';

/**
 * SaaS multiempresa de ponta a ponta. Global (série): cria a Empresa B pelo painel do Super Admin e a suspende no fim.
 * Precisa do Super Admin criado por scripts/criar-super-admin.ts (MASTER_EMAIL / MASTER_SENHA) e, para o isolamento
 * valer de verdade, da API em DATABASE_APP_URL com uma role NOBYPASSRLS.
 */
const MASTER_EMAIL = process.env.MASTER_EMAIL ?? 'master@kore.test';
const MASTER_SENHA = process.env.MASTER_SENHA ?? '';
const PRINTS = '/tmp/prints-saas';
const sufixo = Date.now().toString(36);
const SLUG_B = `saas-b-${sufixo}`;
const NOME_B = `Estúdio B ${sufixo}`;
const DONO_B = `dono.b.${sufixo}@kore.test`;
const SENHA_DONO = `SenhaDonoB-${sufixo}`;
const socketUrl = () => apiBase().replace(/\/api$/, '');

let senhaProvisoria = '';
// Cookie HttpOnly do painel (o login não devolve token no corpo); o request do Playwright é novo a cada teste
let cookieMaster = '';
let empresaBId = '';

test.describe.configure({ mode: 'serial' });
test.skip(!MASTER_SENHA, 'Defina MASTER_SENHA (Super Admin de teste criado por scripts/criar-super-admin.ts).');

const semCorteHorizontal = async (page: Page) => {
  const { scroll, cliente } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, cliente: document.documentElement.clientWidth }));
  expect(scroll, 'sem scroll horizontal').toBeLessThanOrEqual(cliente);
};
const alvosMinimos = async (page: Page, escopo: string) => {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
  for (const el of await page.locator(`${escopo} button, ${escopo} a[href]`).all()) {
    if (!(await el.isVisible())) continue;
    const caixa = await el.boundingBox();
    expect(caixa!.height, `toque em "${(await el.textContent())?.trim()}"`).toBeGreaterThanOrEqual(44);
  }
};
const bearerDono = (request: APIRequestContext) => authHeaders(request, DONO_B, SENHA_DONO);
const master = (request: APIRequestContext) => ({
  post: (caminho: string, data: unknown = {}) => request.post(`${apiBase()}/master${caminho}`, { data, headers: { Cookie: cookieMaster, 'X-Requested-With': 'XMLHttpRequest' } }),
  get: (caminho: string) => request.get(`${apiBase()}/master${caminho}`, { headers: { Cookie: cookieMaster } }),
  delete: (caminho: string, data: unknown = {}) => request.delete(`${apiBase()}/master${caminho}`, { data, headers: { Cookie: cookieMaster, 'X-Requested-With': 'XMLHttpRequest' } }),
});
const conectar = (token: string) => new Promise<{ s: Socket; eventos: unknown[] }>((ok, falha) => {
  const s = io(socketUrl(), { auth: { token }, transports: ['websocket'], forceNew: true });
  const eventos: unknown[] = [];
  s.on('db_updated', (p: unknown) => eventos.push(p));
  s.on('connect', () => ok({ s, eventos }));
  s.on('connect_error', falha);
});

test.beforeAll(() => mkdirSync(PRINTS, { recursive: true }));
// Mesmo se algum teste falhar, a B termina suspensa: com ela ativa a plataforma teria 2 empresas e o login dos outros
// specs (que testam a instalação de uma empresa só) ficaria neutro
test.afterAll(async ({ request }) => {
  if (empresaBId && cookieMaster) await master(request).post(`/empresas/${empresaBId}/suspender`);
});

test('1. Super Admin entra no /master e cria a Empresa B (Solo, 1 profissional, sem RH) com proprietário', async ({ page, request }) => {
  const login = await request.post(`${apiBase()}/master/login`, { data: { email: MASTER_EMAIL, senha: MASTER_SENHA } });
  expect(login.ok(), await login.text()).toBeTruthy();
  expect(await login.json()).not.toHaveProperty('token');
  cookieMaster = (login.headers()['set-cookie'] ?? '').split(';')[0];
  expect(cookieMaster).toMatch(/^kore_master=./);
  expect(login.headers()['set-cookie']).toMatch(/HttpOnly/i);
  // O login grava o cookie HttpOnly do painel: com ele abre; escrita por cookie sem X-Requested-With é recusada
  expect((await request.get(`${apiBase()}/master/resumo`)).status()).toBe(200);
  expect((await request.post(`${apiBase()}/master/empresas/x/suspender`)).status()).toBe(403);
  const limpo = await playwrightRequest.newContext();
  try {
    expect((await limpo.get(`${apiBase()}/master/resumo`)).status()).toBe(401);
    const deEmpresa = await authHeaders(limpo, CONTAS.admin);
    expect((await limpo.get(`${apiBase()}/master/resumo`, { headers: deEmpresa })).status()).toBe(401);
  } finally {
    await limpo.dispose();
  }

  await page.goto('/master');
  await page.getByLabel('E-mail').fill(MASTER_EMAIL);
  await page.getByLabel('Senha', { exact: true }).fill(MASTER_SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByText('MRR estimado')).toBeVisible();
  await page.getByRole('button', { name: /Criar Nova Empresa/ }).click();
  const modal = page.getByRole('dialog', { name: 'Criar Nova Empresa' });
  await modal.getByLabel('Nome da empresa').fill(NOME_B);
  await modal.getByLabel('Link (slug)').fill(SLUG_B);
  await modal.getByLabel('Segmento').selectOption('beleza_barbearia');
  await modal.getByRole('button', { name: 'Avançar' }).click();
  await modal.getByLabel('Plano').selectOption('solo');
  await modal.getByLabel('RH').uncheck();
  await modal.getByRole('button', { name: 'Avançar' }).click();
  await modal.getByLabel('Nome do proprietário').fill('Dona da Empresa B');
  await modal.getByLabel('E-mail de acesso').fill(DONO_B);
  await modal.getByRole('button', { name: 'Criar empresa' }).click();
  const criada = page.getByRole('dialog', { name: 'Empresa criada' });
  await expect(criada).toBeVisible();
  senhaProvisoria = (await criada.getByTestId('senha-provisoria').textContent())!.trim();
  expect(senhaProvisoria).toMatch(/^[A-Za-z0-9]{12}$/);
  await expect(criada.getByRole('button', { name: /Copiar boas-vindas pro WhatsApp/ })).toBeVisible();
  await page.screenshot({ path: `${PRINTS}/master-empresa-criada.png` });
  await criada.getByRole('button', { name: 'Fechar' }).click();
  await expect(page.getByTestId(`empresa-${SLUG_B}`)).toContainText('Solo');

  const lista = await (await master(request).get('/empresas')).json() as { id: string; slug: string; moduloRh: boolean; limiteProfissionais: number }[];
  const b = lista.find((e) => e.slug === SLUG_B)!;
  expect(b).toMatchObject({ moduloRh: false, limiteProfissionais: 1 });
  empresaBId = b.id;
  // Slug repetido é recusado
  expect((await master(request).post('/empresas', { nome: 'Outra', slug: SLUG_B, usuario: { nome: 'Fulana Tal', email: `x.${sufixo}@kore.test` } })).status()).toBe(409);
});

test('2. proprietário entra, troca a senha provisória, vê Meu Plano e o menu sem RH (375x812 sem corte)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  // Com 2 empresas ativas o login é neutro: sem a marca da empresa padrão e sem o atalho do totem dela
  await expect(page.getByRole('heading', { name: /^Kore/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Autoatendimento/i })).toHaveCount(0);
  await loginPelaTela(page, DONO_B, senhaProvisoria);
  await page.getByLabel('Senha provisória').fill(senhaProvisoria);
  await page.getByLabel('Nova senha', { exact: true }).fill(SENHA_DONO);
  await page.getByLabel('Repita a nova senha').fill(SENHA_DONO);
  await page.getByRole('button', { name: /Salvar|Trocar|Continuar/i }).click();
  // 1º acesso do proprietário de empresa criada pelo /master: aceita os Termos (data e versão gravadas na empresa)
  const aceite = page.getByRole('dialog', { name: 'Termos de Uso e Privacidade' });
  await expect(aceite).toBeVisible({ timeout: 30_000 });
  await aceite.getByRole('button', { name: 'Li e aceito' }).click();
  await expect(aceite).toHaveCount(0);
  // O proprietário é Supervisor: a gestão da empresa fica na aba Configurações, sem "Painel Administrador"
  await expect(page.getByText(/Painel Administrador|Modo Administrador Geral/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  // Regras do agendamento online ficam na seção padrão (Horários e agendamento); o plano, na seção própria
  await expect(page.getByRole('region', { name: 'Agendamento online' })).toBeVisible({ timeout: 30_000 });
  await alvosMinimos(page, 'section[aria-labelledby="regras-online-titulo"]');
  await page.getByRole('button', { name: 'Meu plano' }).click();
  const plano = page.getByRole('region', { name: 'Meu Plano & Uso' });
  await expect(plano).toBeVisible({ timeout: 30_000 });
  await expect(plano).toContainText('Solo');
  // A configuração vista é a da B (nada da empresa padrão carregada na tela de login)
  await expect(page.locator('header').first()).toContainText(NOME_B);
  await expect(plano.getByTestId('plano-valor')).toContainText('69,00');
  await expect(plano.getByTestId('plano-profissionais')).toHaveText('0 de 1');
  await plano.getByRole('button', { name: /composição do valor/ }).click();
  await expect(plano).toContainText('Plano base');
  await expect(plano.getByText(/RH \(planejamento da escala\)/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Acessar Módulo RH/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Grade de Escalas/ })).toHaveCount(0);
  await semCorteHorizontal(page);
  await alvosMinimos(page, 'section[aria-labelledby="meu-plano-titulo"]');
  await page.screenshot({ path: `${PRINTS}/mobile-meu-plano.png`, fullPage: true });
});

test('3. trava do plano: 2º profissional barrado pelo limite; módulo RH desligado = 403; proprietário protegido', async ({ request }) => {
  const h = await bearerDono(request);
  const criar = (n: number) => request.post(`${apiBase()}/colaboradores`, { headers: h, data: { nome: `Profissional B ${n}`, email: `prof${n}.${sufixo}@kore.test`, senha: 'SenhaProf123', papel: 'collaborator' } });
  // Duas criações ao mesmo tempo (clique duplo) com 1 vaga: exatamente uma entra
  const respostas = await Promise.all([criar(1), criar(2)]);
  expect(respostas.map((r) => r.status()).sort()).toEqual([201, 403]);
  const recusada = respostas.find((r) => r.status() === 403)!;
  expect((await recusada.json()).code).toBe('LIMITE_PROFISSIONAIS_ATINGIDO');
  expect((await criar(3)).status()).toBe(403);
  const plano = await (await request.get(`${apiBase()}/plano`, { headers: h })).json();
  expect(plano.profissionais).toMatchObject({ ativos: 1, limite: 1 });
  expect(plano.simulacaoMaisUm.permitido).toBe(false);
  const rh = await request.post(`${apiBase()}/escala/gerar-mes`, { headers: h, data: {} });
  expect(rh.status()).toBe(403);
  expect((await rh.json()).code).toBe('MODULO_INATIVO');
  // O proprietário não é excluído nem rebaixado (nem por outro admin da mesma empresa)
  const equipe = await (await request.get(`${apiBase()}/colaboradores`, { headers: h })).json() as { id: string; email: string }[];
  const dono = equipe.find((c) => c.email === DONO_B)!;
  // Outro admin da mesma empresa não exclui o proprietário nem troca a senha ou o e-mail dele (tomada de conta)
  const emailAdmin = `admin2.${sufixo}@kore.test`;
  // O papel `admin` não se cria mais pela empresa (só existe legado); o máximo é Supervisor
  expect((await request.post(`${apiBase()}/colaboradores`, { headers: h, data: { nome: 'Admin Proibido B', email: `adm.${sufixo}@kore.test`, senha: 'Provisoria123', papel: 'admin' } })).status()).toBe(403);
  const admin2 = await request.post(`${apiBase()}/colaboradores`, { headers: h, data: { nome: 'Segunda Admin B', email: emailAdmin, senha: 'Provisoria123', papel: 'supervisor' } });
  expect(admin2.status(), await admin2.text()).toBe(201);
  const hProv = await authHeaders(request, emailAdmin, 'Provisoria123');
  expect((await request.post(`${apiBase()}/minha-senha`, { headers: hProv, data: { senhaAtual: 'Provisoria123', senha: 'Admin2Definitiva123' } })).ok()).toBeTruthy();
  const h2 = await authHeaders(request, emailAdmin, 'Admin2Definitiva123');
  for (const data of [{ senha: 'Tomada12345' }, { email: `invasor.${sufixo}@kore.test` }]) {
    const tentativa = await request.put(`${apiBase()}/colaboradores/${dono.id}`, { headers: h2, data });
    expect(tentativa.status(), JSON.stringify(data)).toBe(403);
    expect((await tentativa.json()).code).toBe('PROPRIETARIO_PROTEGIDO');
  }
  expect((await request.delete(`${apiBase()}/colaboradores/${dono.id}`, { headers: h2 })).status()).toBe(403);
  // A dona continua entrando com a senha dela
  await bearerDono(request);
  // Rebaixar outro admin roda numa transação com trava: precisa enxergar a empresa (com RLS, antes dava "única conta")
  const admin2Id = ((await admin2.json()) as { id: string }).id;
  const rebaixa = await request.put(`${apiBase()}/colaboradores/${admin2Id}`, { headers: h, data: { papel: 'receptionist' } });
  expect(rebaixa.status(), await rebaixa.text()).toBe(200);
});

test('4. isolamento A × B: IDOR em clientes, fichas e agendamentos dá 404/403; listas e sockets não vazam', async ({ request }) => {
  const hA = await authHeaders(request, CONTAS.admin);
  const hB = await bearerDono(request);
  // Autossuficiente: cria na empresa padrão o cliente e o agendamento que a B vai tentar acessar (banco limpo não tem)
  const nomeA = nomeClienteTeste('Isolamento A');
  const equipeA = await (await request.get(`${apiBase()}/colaboradores`, { headers: hA })).json() as Array<{ id: string; email: string }>;
  const helena = equipeA.find((c) => c.email === CONTAS.colaboradora)!;
  const servicoA = (await (await request.get(`${apiBase()}/servicos`, { headers: hA })).json() as Array<{ nome: string; ativo: boolean }>).find((sv) => sv.ativo)!;
  let criado: { id: string; clientId?: string; clienteId?: string } | null = null;
  // Primeiro horário livre (outros specs podem ocupar a Helena em alguns dias)
  for (let dia = 40; !criado && dia < 60; dia++) {
    const r = await request.post(`${apiBase()}/agendamentos`, {
      headers: { ...hA, 'X-Requested-With': 'XMLHttpRequest' },
      data: { collaboratorId: helena.id, date: diaFuturo(dia), time: '10:00', serviceNames: [servicoA.nome], clientName: nomeA, contact: '(11) 97654-3210' },
    });
    if (r.status() === 201) criado = await r.json();
  }
  expect(criado, 'agendamento da empresa padrão criado').not.toBeNull();
  const clientesA = await (await request.get(`${apiBase()}/clientes`, { headers: hA })).json() as { id: string; nome: string }[];
  const clienteA = clientesA.find((c) => c.nome === nomeA)!.id;
  const agendamentoA = criado!.id;
  try {

  // Listas da B vêm vazias de dados da A
  const clientesB = await (await request.get(`${apiBase()}/clientes`, { headers: hB })).json() as { id: string }[];
  expect(clientesB.map((c) => c.id)).not.toContain(clienteA);
  const agendaB = await (await request.get(`${apiBase()}/agendamentos`, { headers: hB })).json() as { id: string }[];
  expect(agendaB.map((a) => a.id)).not.toContain(agendamentoA);
  // IDOR: ids da A pela sessão da B
  for (const [metodo, caminho] of [
    ['get', `/clientes/${clienteA}/fichas`], ['put', `/clientes/${clienteA}`], ['delete', `/clientes/${clienteA}`],
    ['put', `/agendamentos/${agendamentoA}`], ['delete', `/agendamentos/${agendamentoA}`], ['patch', `/agendamentos/${agendamentoA}/status`],
  ] as const) {
    const res = await request[metodo](`${apiBase()}${caminho}`, { headers: { ...hB, 'X-Requested-With': 'XMLHttpRequest' }, data: { nome: 'Invasão', status: 'cancelled' } });
    expect([403, 404], `${metodo.toUpperCase()} ${caminho} → ${res.status()}`).toContain(res.status());
  }
  // A continua íntegra
  expect(((await (await request.get(`${apiBase()}/clientes`, { headers: hA })).json()) as { id: string }[]).map((c) => c.id)).toContain(clienteA);
  // empresaId no body/query não muda a empresa da sessão
  const disfarce = await request.get(`${apiBase()}/clientes?empresaId=00000000-0000-4000-8000-000000000001`, { headers: hB });
  expect(((await disfarce.json()) as { id: string }[]).map((c) => c.id)).not.toContain(clienteA);

  // Totem público: catálogo do slug B não traz serviços da A; slug inexistente = 404 (igual a suspensa)
  const servicosA = await (await request.get(`${apiBase()}/autoatendimento/servicos`)).json() as { nome: string }[];
  const servicosB = await (await request.get(`${apiBase()}/autoatendimento/${SLUG_B}/servicos`)).json() as { nome: string; empresaId?: string }[];
  expect(servicosA.length).toBeGreaterThan(0);
  expect(servicosB.map((s) => s.nome)).not.toEqual(expect.arrayContaining([servicosA[0].nome]));
  expect(servicosA.every((s) => !('empresaId' in s))).toBeTruthy();
  expect((await request.get(`${apiBase()}/autoatendimento/nao-existe-${sufixo}/servicos`)).status()).toBe(404);
  // Plano (preço, limites) nunca sai em rota pública
  const empresaPublica = await (await request.get(`${apiBase()}/autoatendimento/${SLUG_B}/empresa`)).json();
  expect(JSON.stringify(empresaPublica)).not.toMatch(/Centavos|limiteProfissionais|planoCodigo|status/);

  // Socket: mudança na A chega à equipe da A e não à da B
  const tokenA = hA.Authorization.replace('Bearer ', '');
  const tokenB = hB.Authorization.replace('Bearer ', '');
  const [a, b] = await Promise.all([conectar(tokenA), conectar(tokenB)]);
  try {
    const nome = `Isolamento Socket ${sufixo}`;
    const criado = await request.post(`${apiBase()}/clientes`, { headers: hA, data: { nome, telefone: `119${String(Date.now()).slice(-8)}` } });
    expect(criado.status(), await criado.text()).toBe(201);
    await expect.poll(() => a.eventos.length, { timeout: 5000 }).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 500));
    expect(b.eventos).toHaveLength(0);
    await request.delete(`${apiBase()}/clientes/${(await criado.json()).id}`, { headers: hA });
  } finally {
    a.s.disconnect();
    b.s.disconnect();
  }
  } finally {
    // Limpa o que este teste criou na empresa padrão
    await request.delete(`${apiBase()}/agendamentos/${agendamentoA}`, { headers: { ...hA, 'X-Requested-With': 'XMLHttpRequest' } });
    await apagarClienteDeTeste(request, nomeA);
  }
});

test('5. reserva em /:slug respeita o último encaixe e a antecedência mínima; o totem /totem/:slug mostra a B', async ({ request, browser }) => {
  const h = await bearerDono(request);
  const servico = await request.post(`${apiBase()}/servicos`, { headers: h, data: { nome: 'Corte B', preco: 50, duracao: 60, modoElegibilidade: 'livre' } });
  expect(servico.status(), await servico.text()).toBe(201);
  const servicoId = (await servico.json()).id as string;
  const dia = (aberto: boolean) => ({ aberto, inicio: '09:00', fim: '18:00', almocoInicio: null, almocoFim: null });
  const cfg = await request.put(`${apiBase()}/empresa/config`, {
    headers: h,
    data: { modoSolo: true, meuHorario: Array.from({ length: 7 }, () => dia(true)), antecedenciaMinimaMinutos: 120, permitirPassarFechamento: false, confirmarComImpactados: true },
  });
  expect(cfg.ok(), await cfg.text()).toBeTruthy();

  const base = `${apiBase()}/autoatendimento/${SLUG_B}`;
  const amanha = diaFuturo(2);
  const livres = async (data: string) => ((await (await request.get(`${base}/disponibilidade?data=${data}&servicoIds=${servicoId}`)).json()).slots ?? [])
    .filter((s: { disponivel: boolean }) => s.disponivel).map((s: { horario: string }) => s.horario) as string[];
  let horarios = await livres(amanha);
  // Respeitando o fechamento: o último início é 17:00 (60 min antes das 18:00)
  expect(horarios.at(-1)).toBe('17:00');
  const tarde = await request.post(`${base}/reservar-slot`, { data: { data: amanha, horario: '17:30', servicoIds: [servicoId] } });
  // Termina depois do fechamento: recusado na validação do horário (400)
  expect([400, 409]).toContain(tarde.status());
  expect((await tarde.json()).erro).toMatch(/hor[aá]rio|fechamento|funcionamento/i);
  const ok = await request.post(`${base}/reservar-slot`, { data: { data: amanha, horario: '17:00', servicoIds: [servicoId] } });
  expect(ok.status(), await ok.text()).toBe(201);
  await request.post(`${base}/cancelar-reserva`, { data: { sessionToken: (await ok.json()).sessionToken } });

  // Liberando o fechamento: o último encaixe pode começar até antes das 18:00
  await request.put(`${apiBase()}/empresa/config`, { headers: h, data: { permitirPassarFechamento: true } });
  horarios = await livres(amanha);
  expect(horarios.at(-1)! > '17:00').toBeTruthy();

  // Antecedência de 2h: nada hoje antes de agora + 2h (fuso de Brasília)
  const agora = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  const [hh, mm] = agora.split(':').map(Number);
  const limite = hh * 60 + mm + 120;
  for (const h2 of await livres(diaFuturo(0))) {
    const [a, b] = h2.split(':').map(Number);
    expect(a * 60 + b, `horário ${h2} de hoje antes da antecedência`).toBeGreaterThanOrEqual(limite);
  }

  const totem = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
  await totem.goto(`/totem/${SLUG_B}`);
  await expect(totem.getByRole('button', { name: /Corte B/ }).first()).toBeVisible({ timeout: 30_000 });
  await semCorteHorizontal(totem);
  await totem.screenshot({ path: `${PRINTS}/totem-slug-b.png` });
  await totem.context().close();
});

const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const NOME_B2 = `Studio B Renomeado ${sufixo}`;
const entrarMasterUI = async (page: Page) => {
  await page.goto('/master');
  await page.getByLabel('E-mail').fill(MASTER_EMAIL);
  await page.getByLabel('Senha', { exact: true }).fill(MASTER_SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByText('MRR estimado')).toBeVisible();
};

test('5a. master renomeia a B e sobe a capa do login: /login/:slug mostra nome e imagem', async ({ page, request, browser }) => {
  await entrarMasterUI(page);
  await page.getByTestId(`empresa-${SLUG_B}`).getByRole('button', { name: 'Gerenciar' }).click();
  const modal = page.getByRole('dialog', { name: new RegExp(`Gerenciar`) });
  await modal.getByLabel('Nome da empresa').fill(NOME_B2);
  await modal.getByRole('button', { name: 'Salvar dados' }).click();
  await expect(modal.getByText('Dados salvos.')).toBeVisible();
  await modal.getByRole('radio', { name: /Sua imagem/ }).click();
  // SVG é recusado no servidor (magic bytes), mesmo com tipo de imagem
  const svg = await request.post(`${apiBase()}/master/empresas/${empresaBId}/imagem/capa`, { data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), headers: { Cookie: cookieMaster, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'image/png' } });
  expect(svg.status()).toBe(415);
  await modal.getByLabel('Arquivo da imagem de capa').setInputFiles({ name: 'capa.png', mimeType: 'image/png', buffer: PNG_1PX });
  await expect(modal.getByText('Imagem de capa enviada.')).toBeVisible();

  const tela = await (await request.get(`${apiBase()}/empresa/login-tela?slug=${SLUG_B}`)).json();
  expect(tela.empresa).toMatchObject({ slug: SLUG_B, nome: NOME_B2, capaModo: 'imagem_custom' });
  const img = await request.get(`${apiBase().replace(/\/api$/, '')}${tela.empresa.capaUrl}`);
  expect(img.status()).toBe(200);
  expect(img.headers()['x-content-type-options']).toBe('nosniff');
  expect(img.headers()['content-disposition']).toBe('inline');

  const visitante = await (await browser.newContext()).newPage();
  await visitante.goto(`/login/${SLUG_B}`);
  await expect(visitante.getByRole('heading', { name: NOME_B2 })).toBeVisible({ timeout: 30_000 });
  await expect(visitante.locator(`[style*="${tela.empresa.capaUrl.split('/').pop()}"], img[src*="${tela.empresa.capaUrl.split('/').pop()}"]`).first()).toBeAttached();
  await visitante.context().close();
});

test('5b. master cria usuário na B, troca o papel e redefine a senha: a pessoa entra', async ({ page, request }) => {
  const email = `recep.b.${sufixo}@kore.test`;
  await entrarMasterUI(page);
  await page.getByTestId(`empresa-${SLUG_B}`).getByRole('button', { name: 'Gerenciar' }).click();
  const modal = page.getByRole('dialog', { name: /Gerenciar/ });
  await modal.getByRole('tab', { name: 'Usuários' }).click();
  const novo = modal.getByRole('group', { name: 'Novo usuário' });
  await novo.getByLabel('Nome').fill('Recepção da B');
  await novo.getByLabel('E-mail').fill(email);
  await novo.getByLabel('Papel').selectOption('collaborator');
  await novo.getByRole('button', { name: 'Criar usuário' }).click();
  let senha = page.getByRole('dialog', { name: 'Senha provisória gerada' });
  await expect(senha).toBeVisible();
  await senha.getByRole('button', { name: 'Fechar' }).click();

  const linha = modal.getByTestId(`usuario-${email}`);
  await linha.getByRole('button', { name: 'Editar' }).click();
  await linha.getByLabel('Papel').selectOption('receptionist');
  await linha.getByRole('button', { name: 'Salvar usuário' }).click();
  await expect(linha).toContainText('Recepção');

  await linha.getByRole('button', { name: 'Redefinir senha' }).click();
  senha = page.getByRole('dialog', { name: 'Senha provisória gerada' });
  const provisoria = (await senha.getByTestId('senha-provisoria').textContent())!.trim();
  await page.screenshot({ path: `${PRINTS}/master-usuarios.png` });
  await senha.getByRole('button', { name: 'Fechar' }).click();

  const login = await postLogin(request, { data: { email, senha: provisoria }, headers: { 'X-Auth-Mode': 'token' } });
  expect(login.status(), await login.text()).toBe(200);
  const usuarios = await (await master(request).get(`/empresas/${empresaBId}/usuarios`)).json() as { email: string; papel: string }[];
  expect(usuarios.find((u) => u.email === email)?.papel).toBe('receptionist');
});

test('6. Super Admin suspende a B: login bloqueado, sessão aberta cai e /:slug dá 404', async ({ page, request, browser }) => {
  const h = await bearerDono(request);
  // Aba nova: o token do painel fica só na aba (sessionStorage), então sempre pede login
  await page.goto('/master');
  await page.getByLabel('E-mail').fill(MASTER_EMAIL);
  await page.getByLabel('Senha', { exact: true }).fill(MASTER_SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  const cartao = page.getByTestId(`empresa-${SLUG_B}`);
  await cartao.getByRole('button', { name: /Mais ações/ }).click();
  await page.getByRole('menuitem', { name: 'Suspender' }).click();
  const confirmar = page.getByRole('dialog', { name: new RegExp(`Suspender ${NOME_B2}`) });
  await confirmar.getByRole('button', { name: 'Suspender' }).click();
  // Filtro padrão (Ativas) esconde a suspensa; ela aparece em Suspensas
  await expect(cartao).toBeHidden();
  await page.getByRole('tab', { name: /^Suspensas/ }).click();
  await expect(cartao).toContainText('Suspensa');

  const sessaoAberta = await request.get(`${apiBase()}/clientes`, { headers: h });
  expect(sessaoAberta.status()).toBe(403);
  expect((await sessaoAberta.json()).code).toBe('EMPRESA_SUSPENSA');
  const login = await postLogin(request, { data: { email: DONO_B, senha: SENHA_DONO }, headers: { 'X-Auth-Mode': 'token' } });
  expect(login.status()).toBe(403);
  expect((await login.json()).code).toBe('EMPRESA_SUSPENSA');
  expect((await request.get(`${apiBase()}/autoatendimento/${SLUG_B}/servicos`)).status()).toBe(404);
  expect((await request.get(`${apiBase()}/autoatendimento/${SLUG_B}/empresa`)).status()).toBe(404);

  const totem = await (await browser.newContext()).newPage();
  await totem.goto(`/totem/${SLUG_B}`);
  await expect(totem.getByText(/Página não encontrada/)).toBeVisible({ timeout: 30_000 });
  await totem.context().close();

  await page.goto('/');
  await loginPelaTela(page, DONO_B, SENHA_DONO);
  await expect(page.getByText(/acesso desta empresa está suspenso/)).toBeVisible();
  expect((await (await master(request).get('/resumo')).json()).suspensas).toBeGreaterThanOrEqual(1);
  expect(empresaBId).toBeTruthy();
  // A suspensão (e a criação) ficaram no histórico de auditoria da própria B
  const banco = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
  try {
    const acoes = (await banco.registroAuditoria.findMany({ where: { empresaId: empresaBId, acao: { startsWith: 'plataforma.' } }, select: { acao: true } })).map((r) => r.acao);
    expect(acoes).toEqual(expect.arrayContaining(['plataforma.criar_empresa', 'plataforma.suspender']));
  } finally {
    await banco.$disconnect();
  }
});

test('7. empresa suspensa sai do filtro padrão e é excluída digitando o slug', async ({ page, request }) => {
  await entrarMasterUI(page);
  await expect(page.getByTestId(`empresa-${SLUG_B}`)).toBeHidden();
  await page.getByRole('searchbox').fill(SLUG_B);
  await page.getByRole('tab', { name: /^Suspensas/ }).click();
  await page.getByTestId(`empresa-${SLUG_B}`).getByRole('button', { name: 'Gerenciar' }).click();
  const modal = page.getByRole('dialog', { name: /Gerenciar/ });
  await modal.getByRole('tab', { name: /Status/ }).click();
  const excluir = modal.getByRole('button', { name: 'Excluir empresa definitivamente' });
  await expect(excluir).toBeDisabled();
  // Confirmação errada também é barrada no servidor
  expect((await master(request).delete(`/empresas/${empresaBId}`, { data: { confirmacao: 'outra' } })).status()).toBe(400);
  await modal.getByLabel(/para confirmar/).fill(SLUG_B);
  await excluir.click();
  await expect(page.getByText(/foi excluída/)).toBeVisible();
  const lista = await (await master(request).get('/empresas')).json() as { slug: string }[];
  expect(lista.some((e) => e.slug === SLUG_B)).toBe(false);
  expect((await request.get(`${apiBase()}/empresa/login-tela?slug=${SLUG_B}`)).status()).toBe(404);
  // A empresa padrão nunca é excluída
  const padrao = lista.find((e) => e.slug === 'padrao') as unknown as { id: string };
  expect((await master(request).delete(`/empresas/${padrao.id}`, { data: { confirmacao: 'padrao' } })).status()).toBe(403);
  empresaBId = '';
  // Atividade e saúde do sistema: só com a sessão do master
  // (a exclusão apaga o histórico da B junto; aqui vale o formato e a ordem, do mais recente para o mais antigo)
  const atividade = await (await master(request).get('/atividade')).json() as { acao: string; criadoEm: string }[];
  expect(atividade.length).toBeGreaterThan(0);
  expect(atividade.length).toBeLessThanOrEqual(100);
  expect(atividade.every((x, i) => !x.acao.startsWith('plataforma.') && (i === 0 || x.criadoEm <= atividade[i - 1].criadoEm))).toBe(true);
  const sistema = await (await master(request).get('/sistema')).json();
  expect(sistema).toMatchObject({ banco: 'ok' });
  expect((await request.get(`${apiBase()}/master/sistema`)).status()).toBe(401);
  expect((await request.get(`${apiBase()}/master/atividade`)).status()).toBe(401);
});
