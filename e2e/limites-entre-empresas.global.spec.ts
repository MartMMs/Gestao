import { request as playwrightRequest, test, expect, type APIRequestContext } from '@playwright/test';
import { CONTAS, apiBase, authHeaders, loginPelaTela } from './credenciais';

/**
 * Onde uma empresa poderia encostar na outra (ou na plataforma): link do totem, módulo fora do plano, IDs alheios,
 * sessão de suporte e teste vencido. Global (série): cria uma empresa em teste e a exclui no fim.
 */
const MASTER_EMAIL = process.env.MASTER_EMAIL ?? 'master@kore.test';
const MASTER_SENHA = process.env.MASTER_SENHA ?? '';
const sufixo = Date.now().toString(36);
const EMAIL = `dona.limites.${sufixo}@kore.test`;
const SENHA = `SenhaLimites-${sufixo}`;
const XRW = { 'X-Requested-With': 'XMLHttpRequest' };

let cookie = '';
let empresa = { id: '', slug: '' };

test.describe.configure({ mode: 'serial' });
test.skip(!MASTER_SENHA, 'Defina MASTER_SENHA (Super Admin de teste criado por scripts/criar-super-admin.ts).');

const entrarMaster = async (request: APIRequestContext) => {
  const r = await request.post(`${apiBase()}/master/login`, { data: { email: MASTER_EMAIL, senha: MASTER_SENHA } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return (r.headers()['set-cookie'] ?? '').split(';')[0];
};
const editar = (request: APIRequestContext, data: unknown, id = empresa.id) =>
  request.patch(`${apiBase()}/master/empresas/${id}`, { data, headers: { Cookie: cookie, ...XRW } });

test.beforeAll(async ({ request }) => {
  cookie = await entrarMaster(request);
  const criada = await request.post(`${apiBase()}/publico/trial`, {
    headers: XRW, data: { nomeEmpresa: `Limites ${sufixo}`, segmento: 'geral', nomeProprietario: 'Dona Limites', email: EMAIL, whatsapp: '(62) 98234-5678', senha: SENHA, aceiteTermos: true },
  });
  expect(criada.status(), await criada.text()).toBe(201);
  const { slug } = await criada.json();
  const lista = (await (await request.get(`${apiBase()}/master/empresas`, { headers: { Cookie: cookie } })).json()) as { id: string; slug: string }[];
  empresa = { id: lista.find((e) => e.slug === slug)!.id, slug };
});

test.afterAll(async ({ request }) => {
  if (!empresa.id) return;
  const headers = { Cookie: await entrarMaster(request), ...XRW };
  await request.post(`${apiBase()}/master/empresas/${empresa.id}/suspender`, { headers });
  const r = await request.delete(`${apiBase()}/master/empresas/${empresa.id}`, { headers, data: { confirmacao: empresa.slug } });
  expect(r.status(), await r.text()).toBe(204);
});

test('IDs de outra empresa: não lista, não altera e não apaga', async ({ request }) => {
  const daA = await authHeaders(request, CONTAS.supervisor);
  const daB = await authHeaders(request, EMAIL, SENHA);
  const ler = async (caminho: string, headers: Record<string, string>) => (await (await request.get(`${apiBase()}${caminho}`, { headers })).json()) as { id: string; nome?: string; name?: string }[];
  for (const caminho of ['/servicos', '/colaboradores', '/clientes', '/habilidades']) {
    const [a, b] = [await ler(caminho, daA), await ler(caminho, daB)];
    const idsA = new Set(a.map((x) => x.id));
    expect(b.filter((x) => idsA.has(x.id)), caminho).toEqual([]);
  }
  const servicoA = (await ler('/servicos', daA))[0];
  const pessoaA = (await ler('/colaboradores', daA))[0];
  const tentativas = [
    await request.put(`${apiBase()}/servicos/${servicoA.id}`, { headers: daB, data: { nome: 'Invadido', preco: 1, duracao: 30 } }),
    await request.delete(`${apiBase()}/servicos/${servicoA.id}`, { headers: daB }),
    await request.put(`${apiBase()}/colaboradores/${pessoaA.id}`, { headers: daB, data: { nome: 'Invadido' } }),
    await request.delete(`${apiBase()}/colaboradores/${pessoaA.id}`, { headers: daB }),
  ];
  expect(tentativas.map((r) => r.status())).toEqual([404, 404, 404, 404]);
  expect(JSON.stringify(await ler('/servicos', daA))).toContain(servicoA.id);
  expect(JSON.stringify(await ler('/colaboradores', daA))).not.toContain('Invadido');
});

test('módulo fora do plano: maiúscula ou barra repetida na URL não libera', async ({ request }) => {
  const headers = await authHeaders(request, EMAIL, SENHA);
  for (const caminho of ['/whatsapp/qr', '/WhatsApp/qr', '//whatsapp/qr', '/whatsapp/qr/']) {
    const r = await request.get(`${apiBase()}${caminho}`, { headers });
    expect(r.status(), caminho).toBe(403);
    expect((await r.json()).code, caminho).toBe('MODULO_INATIVO');
  }
});

test('link do totem: maiúscula abre a empresa certa; nome impossível ou reservado nunca abre a padrão', async ({ page, baseURL }) => {
  const url = new URL(baseURL!);
  url.hostname = 'autoatendimento.localhost';
  const pedidos: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/autoatendimento')) pedidos.push(new URL(r.url()).pathname); });
  await page.goto(`${url.origin}/${empresa.slug.toUpperCase()}`);
  await expect(page.getByText('Atendimento', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  expect(pedidos.every((p) => p.startsWith(`/api/autoatendimento/${empresa.slug}/`)), pedidos.join()).toBe(true);
  for (const ruim of ['clinica_bela', 'equipe']) {
    await page.goto(`${url.origin}/${ruim}`);
    await expect(page.getByText(/Página não encontrada/).first(), ruim).toBeVisible({ timeout: 20_000 });
  }
});

test('totem aberto no portal continua sendo o da própria empresa depois de recarregar', async ({ page }) => {
  await page.goto('/');
  await loginPelaTela(page, EMAIL, SENHA);
  await expect(page.getByRole('button', { name: /Totem & Autoatendimento/ })).toBeVisible({ timeout: 20_000 });
  await page.reload();
  const pedidos: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/autoatendimento')) pedidos.push(new URL(r.url()).pathname); });
  await page.getByRole('button', { name: /Totem & Autoatendimento/ }).click();
  await expect.poll(() => pedidos.length).toBeGreaterThan(0);
  expect(pedidos.every((p) => p.startsWith(`/api/autoatendimento/${empresa.slug}/`)), pedidos.join()).toBe(true);
});

test('sessão de suporte: entra com a senha do dono ainda provisória, fica com o nome do suporte e não aceita os Termos', async ({ request }) => {
  const headers = { Cookie: cookie, ...XRW };
  const senhaNova = await request.post(`${apiBase()}/master/empresas/${empresa.id}/resetar-senha`, { headers });
  expect(senhaNova.status()).toBe(200);
  const acesso = await request.post(`${apiBase()}/master/empresas/${empresa.id}/acessar`, { headers });
  expect(acesso.status(), await acesso.text()).toBe(200);
  const { csrf } = await acesso.json();
  const limpo = await playwrightRequest.newContext();
  try {
    const sessao = { Cookie: (acesso.headers()['set-cookie'] ?? '').split(';')[0], 'X-CSRF-Token': csrf, ...XRW };
    expect((await limpo.get(`${apiBase()}/clientes`, { headers: sessao })).status()).toBe(200);
    expect((await limpo.post(`${apiBase()}/conta/termos`, { headers: sessao })).status()).toBe(403);
    expect((await limpo.post(`${apiBase()}/minha-senha`, { headers: sessao, data: { senhaAtual: 'x', senha: 'OutraSenha-123' } })).status()).toBe(403);
    // Pelo cadastro da equipe também não: conta criada fica no histórico, senha de outra pessoa é recusada
    const nova = await limpo.post(`${apiBase()}/colaboradores`, { headers: sessao, data: { nome: `Recepcao Limites`, email: `rec.${sufixo}@kore.test`, papel: 'receptionist', senha: 'SenhaRec-123' } });
    expect(nova.status(), await nova.text()).toBe(201);
    const { id: idNova } = await nova.json();
    expect((await limpo.put(`${apiBase()}/colaboradores/${idNova}`, { headers: sessao, data: { senha: 'SenhaRec-456' } })).status()).toBe(403);
    const servico = ((await (await limpo.get(`${apiBase()}/servicos`, { headers: sessao })).json()) as { id: string; nome: string; preco: number; duracao: number }[])[0];
    const mudou = await limpo.put(`${apiBase()}/servicos/${servico.id}`, { headers: sessao, data: { ...servico, preco: 123 } });
    expect(mudou.status(), await mudou.text()).toBe(200);
    const trilha = (await (await limpo.get(`${apiBase()}/auditoria`, { headers: sessao })).json()) as { acao: string; usuarioNome: string; depois: { suporte?: string } }[];
    expect(trilha.find((t) => t.acao === 'equipe.conta_criada')).toMatchObject({ usuarioNome: 'Suporte da plataforma' });
    expect(trilha.find((t) => t.acao === 'servico.alterado')).toMatchObject({ usuarioNome: 'Suporte da plataforma', depois: { suporte: MASTER_EMAIL } });
  } finally {
    await limpo.dispose();
  }
  // Devolve a senha da dona para os próximos testes
  const { senhaProvisoria } = await senhaNova.json();
  const dela = await authHeaders(request, EMAIL, senhaProvisoria);
  expect((await request.post(`${apiBase()}/minha-senha`, { headers: dela, data: { senhaAtual: senhaProvisoria, senha: SENHA } })).status()).toBe(200);
});

test('nome, link e palavras da empresa: palavra vazia salva, e link repetido não deixa nada pela metade', async ({ request }) => {
  const perfil = async () => (await request.get(`${apiBase()}/master/empresas/${empresa.id}/aparencia`, { headers: { Cookie: cookie } })).json();
  expect((await editar(request, { nome: `Limites ${sufixo}`, perfil: { slogan: 'Antes', termoEspaco: '' } })).status()).toBe(200);
  expect(await perfil()).toMatchObject({ slogan: 'Antes', termoEspaco: null });
  expect((await editar(request, { slug: 'padrao', perfil: { slogan: 'Depois' } })).status()).toBe(409);
  expect((await perfil()).slogan).toBe('Antes');
});

test('telefone antigo fora do formato não trava salvar as outras regras; trocar por letras é recusado', async ({ page, request }) => {
  const h = await authHeaders(request, EMAIL, SENHA);
  expect((await request.put(`${apiBase()}/empresa/config`, { headers: h, data: { telefoneContato: 'ligue já' } })).status()).toBe(400);
  // A tela recebe um telefone gravado antes da validação existir
  await page.route('**/api/empresa/config', async (rota) => {
    if (rota.request().method() !== 'GET') return rota.continue();
    const r = await rota.fetch();
    await rota.fulfill({ response: r, json: { ...(await r.json()), telefoneContato: '(62) 3333-4444 ramal 12' } });
  });
  await page.goto('/');
  await loginPelaTela(page, EMAIL, SENHA);
  await page.getByRole('button', { name: /Configurações/ }).first().click();
  await page.getByRole('button', { name: /Regras de atendimento/ }).click();
  const envio = page.waitForRequest((r) => r.url().endsWith('/api/empresa/config') && r.method() !== 'GET');
  await page.locator('form', { hasText: 'Endereço' }).locator('button[type="submit"]').click();
  const pedido = await envio;
  expect(pedido.postDataJSON()).not.toHaveProperty('telefoneContato');
  expect((await pedido.response())?.status()).toBe(200);
});

test('teste vencido: a tela diz o motivo e deixa sair; o master prorroga, e suspender e reativar continua sendo teste', async ({ page, request }) => {
  await page.goto('/');
  await loginPelaTela(page, EMAIL, SENHA);
  await expect(page.getByRole('button', { name: /Totem & Autoatendimento/ })).toBeVisible({ timeout: 20_000 });
  expect((await editar(request, { trialAte: '2026-01-01T00:00:00-03:00' })).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Acesso pausado' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/teste grátis desta empresa terminou/)).toBeVisible();
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();

  // Reativar um teste vencido não finge que voltou: manda mudar o prazo
  expect((await request.post(`${apiBase()}/master/empresas/${empresa.id}/suspender`, { headers: { Cookie: cookie, ...XRW } })).status()).toBe(200);
  const reativada = await request.post(`${apiBase()}/master/empresas/${empresa.id}/reativar`, { headers: { Cookie: cookie, ...XRW } });
  expect(reativada.status()).toBe(409);
  expect((await reativada.json()).erro).toMatch(/mude o prazo/);

  // Pela tela do master: mudar o prazo (a empresa está suspensa e volta)
  const [nome, valor] = cookie.split(/=(.*)/s);
  await page.context().addCookies([{ name: nome, value: valor, domain: new URL(apiBase()).hostname, path: '/api/master' }]);
  await page.evaluate(() => sessionStorage.setItem('kore-master-logado', '1'));
  await page.goto('/master');
  const linha = page.getByTestId(`empresa-${empresa.slug}`);
  await page.getByRole('searchbox').fill(empresa.slug);
  await page.getByRole('tab', { name: /^Todas/ }).click();
  await expect(linha).toContainText('Suspensa');
  await linha.getByRole('button', { name: /Gerenciar/ }).first().click();
  await page.getByRole('tab', { name: /Status & Zona/ }).click();
  await page.getByLabel('Novo fim do teste').fill('2030-12-31');
  await page.getByRole('button', { name: 'Mudar prazo' }).click();
  await expect(page.getByText('Termina em 31/12/2030.')).toBeVisible();
  // "1.200" já foi lido como R$ 1,20
  await page.getByRole('tab', { name: /Plano & Módulos/ }).click();
  await page.getByLabel(/Valor fixo/).fill('1.200');
  await page.getByRole('button', { name: 'Salvar plano' }).click();
  await expect(page.getByText('Plano salvo.')).toBeVisible();
  const lista = (await (await request.get(`${apiBase()}/master/empresas`, { headers: { Cookie: cookie } })).json()) as { id: string; valorMensalCustomCentavos: number }[];
  expect(lista.find((e) => e.id === empresa.id)!.valorMensalCustomCentavos).toBe(120000);

  const headers = { Cookie: cookie, ...XRW };
  expect((await (await request.post(`${apiBase()}/master/empresas/${empresa.id}/suspender`, { headers })).json()).status).toBe('suspensa');
  expect((await (await request.post(`${apiBase()}/master/empresas/${empresa.id}/reativar`, { headers })).json()).status).toBe('trial');
  await authHeaders(request, EMAIL, SENHA);

  // Convertida em cliente, suspender e reativar não a devolve ao teste
  await page.getByRole('tab', { name: /Status & Zona/ }).click();
  await page.getByRole('button', { name: 'Converter em cliente' }).click();
  await page.getByRole('button', { name: 'Converter', exact: true }).click();
  await expect(page.getByText(/agora é cliente ativa/)).toBeVisible();
  await request.post(`${apiBase()}/master/empresas/${empresa.id}/suspender`, { headers });
  expect((await (await request.post(`${apiBase()}/master/empresas/${empresa.id}/reativar`, { headers })).json()).status).toBe('ativa');
});

test('sair do /master encerra a sessão no servidor: o cookie copiado para de valer', async ({ request }) => {
  const copiado = await entrarMaster(request);
  const limpo = await playwrightRequest.newContext();
  try {
    expect((await limpo.get(`${apiBase()}/master/eu`, { headers: { Cookie: copiado } })).status()).toBe(200);
    for (const grafia of ['/Master/eu', '//master/eu']) expect((await limpo.get(`${apiBase()}${grafia}`, { headers: { Cookie: copiado } })).status(), grafia).toBe(404);
    expect((await limpo.post(`${apiBase()}/master/sair`, { headers: { Cookie: copiado, ...XRW } })).status()).toBe(204);
    expect((await limpo.get(`${apiBase()}/master/eu`, { headers: { Cookie: copiado } })).status()).toBe(401);
  } finally {
    await limpo.dispose();
  }
});
