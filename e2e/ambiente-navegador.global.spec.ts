import { expect, test, type Page } from '@playwright/test';
import { apagarClienteDeTeste, apiBase, nomeClienteTeste, reservarHorarioNoTotem } from './credenciais';

/**
 * Interferências do navegador/celular: tradutor, modo escuro forçado, zoom do iPhone, rolagem lateral, autopreenchimento
 * e verificação anti-robô (Turnstile) bloqueada por AdBlock/Brave. A parte do Turnstile só roda com a chave
 * configurada na API de testes (ex.: chaves públicas de teste da Cloudflare); sem ela o link público não pede desafio.
 */
const MOBILE = { width: 375, height: 812 };
const DESKTOP = { width: 1440, height: 900 };
const CLOUDFLARE = '**/challenges.cloudflare.com/**';

const conferirPagina = async (page: Page, onde: string, mobile: boolean) => {
  const r = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    translate: document.documentElement.getAttribute('translate'),
    notranslate: Boolean(document.querySelector('meta[name="google"][content="notranslate"]')),
    sobra: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    pequenos: [...document.querySelectorAll('input, select, textarea')]
      .filter((e) => (e as HTMLElement).offsetParent && !['checkbox', 'radio', 'range', 'hidden', 'file'].includes((e as HTMLInputElement).type))
      .map((e) => ({ id: e.id || (e as HTMLInputElement).name || (e as HTMLInputElement).placeholder, px: parseFloat(getComputedStyle(e).fontSize) }))
      .filter((c) => c.px < 16),
  }));
  expect(r.lang, onde).toBe('pt-BR');
  expect(r.translate, onde).toBe('no');
  expect(r.notranslate, onde).toBe(true);
  expect(r.sobra, `${onde}: rolagem lateral`).toBeLessThanOrEqual(0);
  if (mobile) expect(r.pequenos, `${onde}: campo com fonte < 16px (zoom no iPhone)`).toEqual([]);
};

test.describe('ambiente do navegador', () => {
  for (const [nome, vp] of [['desktop', DESKTOP], ['mobile', MOBILE]] as const) {
    test(`tradutor, fonte dos campos e rolagem lateral (${nome})`, async ({ browser }) => {
      for (const esquema of ['light', 'dark'] as const) {
        const ctx = await browser.newContext({ viewport: vp, colorScheme: esquema });
        const page = await ctx.newPage();
        for (const url of ['/kore', '/login', '/login/padrao', '/totem/padrao', '/master']) {
          await page.goto(url);
          await page.waitForLoadState('networkidle');
          await conferirPagina(page, `${url} ${nome} ${esquema}`, vp === MOBILE);
        }
        await ctx.close();
      }
    });
  }

  test('autopreenchimento: login, master, trial e buscas com autocomplete certo', async ({ page }) => {
    const ac = (seletor: string) => page.locator(seletor).first().getAttribute('autocomplete');
    await page.goto('/login');
    expect(await ac('#login')).toBe('username');
    expect(await ac('#password')).toBe('current-password');
    await page.goto('/master');
    expect(await ac('input[type="email"]')).toBe('username');
    expect(await ac('#master-senha')).toBe('current-password');
    await page.goto('/kore');
    await page.getByRole('button', { name: /Começar/i }).first().click();
    expect(await ac('input[type="email"]')).toBe('email');
    expect(await ac('input[type="password"]')).toBe('new-password');
    await page.goto('/totem/padrao');
    expect(await ac('input[placeholder*="Buscar"]')).toBe('off');
  });
});

test.describe('verificação anti-robô bloqueada (AdBlock/Brave)', () => {
  test.beforeEach(async ({ request }) => {
    const info = await (await request.get(`${apiBase()}/publico/info`)).json();
    test.skip(!info.turnstileSiteKey, 'API de testes sem TURNSTILE_SITE_KEY: o desafio não aparece');
  });

  test('landing /kore: aviso amigável, envio travado e "Tentar novamente" busca o script de novo', async ({ page }) => {
    const erros: string[] = [];
    page.on('pageerror', (e) => erros.push(e.message));
    await page.route(CLOUDFLARE, (r) => r.abort());
    await page.goto('/kore');
    await page.getByRole('button', { name: /Começar/i }).first().click();
    const aviso = page.getByRole('alert').filter({ hasText: 'A verificação de segurança não carregou' });
    await expect(aviso).toBeVisible({ timeout: 12_000 });
    await expect(aviso).toContainText('bloqueador de anúncios');
    await expect(aviso).not.toContainText(/Turnstile|CSP/);
    await expect(page.getByRole('button', { name: 'Criar conta e entrar' })).toBeDisabled();
    expect(erros).toEqual([]);

    await page.unroute(CLOUDFLARE);
    const pedido = page.waitForRequest((r) => r.url().includes('challenges.cloudflare.com'));
    await aviso.getByRole('button', { name: 'Tentar novamente' }).click();
    await pedido;
    await expect(aviso).toBeHidden();
  });

  test('totem: aviso com WhatsApp da empresa e confirmação travada', async ({ page, request }) => {
    test.setTimeout(120_000);
    const nome = nomeClienteTeste('Turnstile bloqueado');
    const erros: string[] = [];
    page.on('pageerror', (e) => erros.push(e.message));
    await page.route(CLOUDFLARE, (r) => r.abort());
    try {
      await page.goto('/totem/padrao');
      await page.getByRole('button', { name: /Massagem/i }).first().click();
      await page.getByRole('button', { name: /Escolher Horário/i }).click();
      await reservarHorarioNoTotem(page);
      await page.locator('input[placeholder*="Mariana" i]').fill(nome);
      await page.locator('input[placeholder*="98765" i]').fill('(11) 96543-2109');
      await page.getByRole('checkbox', { name: /Autorizo .* a usar meus dados pessoais/i }).check();
      await page.getByRole('button', { name: /Ir para Pagamento|Revisar e Confirmar/i }).click();
      const aviso = page.getByRole('alert').filter({ hasText: 'A verificação de segurança não carregou' });
      await expect(aviso).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('button', { name: /Confirmar Agendamento/i })).toBeDisabled();
      const telefone = (await (await request.get(`${apiBase()}/empresa/config`)).json()).telefoneContato as string | null;
      if (telefone && telefone.replace(/\D/g, '').length >= 10) await expect(aviso.getByRole('link', { name: 'Agendar pelo WhatsApp' })).toBeVisible();
      expect(erros).toEqual([]);
    } finally {
      await apagarClienteDeTeste(request, nome);
    }
  });
});
