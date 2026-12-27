import { test, expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { CONTAS, apagarClienteDeTeste, apagarColaboradorDeTeste, apiBase, authHeaders, diaFuturo, loginPelaTela, modoSoloPeloMaster, nomeClienteTeste } from './credenciais';
import { VERSAO_CONSENTIMENTO_GERAL } from '../shared/consentimento';

/**
 * Modo Solo, Meu Horário, almoço do dia e dias fechados. Global (série, depois do chromium): mexe no horário da casa
 * inteira e precisa de um profissional só (a Ana fica inativa durante o spec, direto no banco de testes, e volta no fim).
 */
const urlBanco = process.env.E2E_DATABASE_URL;
const PRINTS = '/tmp/prints-modo-solo';
const dia = (aberto: boolean, inicio = '09:00', fim = '18:00', almoco: [string, string] | null = ['12:00', '13:00']) =>
  ({ aberto, inicio, fim, almocoInicio: almoco?.[0] ?? null, almocoFim: almoco?.[1] ?? null });
const SEMANA_ABERTA = Array.from({ length: 7 }, () => dia(true, '08:00', '23:00'));
const fone = () => `119${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const hojeBR = () => diaFuturo(0);
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

const semCorteHorizontal = async (page: Page) => {
  const { scroll, cliente } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, cliente: document.documentElement.clientWidth }));
  expect(scroll, 'sem scroll horizontal').toBeLessThanOrEqual(cliente);
};
// Modais entram com animação (escala/opacidade): mede e fotografa depois que ela termina
const semAnimacao = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
const alvoMinimo = async (page: Page, seletor: string) => {
  await semAnimacao(page);
  for (const el of await page.locator(seletor).all()) {
    if (!(await el.isVisible())) continue;
    const caixa = await el.boundingBox();
    expect(caixa!.height, `altura do toque em "${(await el.textContent())?.trim() || (await el.getAttribute('aria-label'))}"`).toBeGreaterThanOrEqual(44);
  }
};

// Totem como o cliente abre: navegador sem sessão, até a escolha de horário do serviço do seed
const abrirTotem = async (browser: Browser, viewport = { width: 1280, height: 800 }) => {
  const totem = await (await browser.newContext({ viewport })).newPage();
  await totem.goto('/');
  await totem.getByRole('button', { name: /Autoatendimento/i }).click();
  await totem.getByRole('button', { name: /E2E Massagem/i }).first().click();
  await totem.getByRole('button', { name: /Escolher Horário/i }).click();
  await expect(totem.getByText('Etapa 2 de 4')).toBeVisible({ timeout: 15_000 });
  return totem;
};

test.describe.serial('Modo Solo, Meu Horário e dias fechados', () => {
  test.skip(!urlBanco || !process.env.MASTER_SENHA, 'Defina E2E_DATABASE_URL e MASTER_SENHA (o Modo Solo só muda pelo /master).');
  const prisma = new PrismaClient({ datasourceUrl: urlBanco });
  const nomes: string[] = [];
  let anaId = '';
  let servicoId = '';
  let diaFechado = '';

  const admin = (request: APIRequestContext) => authHeaders(request, CONTAS.admin);
  const config = async (request: APIRequestContext) => (await request.get(`${apiBase()}/empresa/config`)).json();

  test.beforeAll(async ({ request }) => {
    mkdirSync(PRINTS, { recursive: true });
    anaId = (await prisma.colaborador.findFirstOrThrow({ where: { email: CONTAS.colaboradoraAlternativa } })).id;
    const servicos = await (await request.get(`${apiBase()}/autoatendimento/servicos`)).json() as { id: string; nome: string }[];
    servicoId = servicos.find((s) => s.nome === 'E2E Massagem')!.id;
  });

  test.afterAll(async ({ request }) => {
    const headers = await admin(request);
    await modoSoloPeloMaster(request, false);
    await request.put(`${apiBase()}/empresa/config`, { headers, data: { almocosDoDia: [], confirmarComImpactados: true } });
    // Reabre a janela inteira que o spec pode ter fechado (inclusive de execuções que caíram no meio)
    await request.delete(`${apiBase()}/empresa/dias-fechados?dataInicio=${diaFuturo(0)}&dataFim=${diaFuturo(14)}`, { headers });
    await prisma.colaborador.update({ where: { id: anaId }, data: { ativo: true } });
    if (nomes.length) await apagarClienteDeTeste(request, nomes);
    await prisma.$disconnect();
  });

  test('cenário 1: só o /master liga; com equipe recusa com orientação; solo esconde RH e o totem não mostra profissional', async ({ page, request, browser }) => {
    // Nenhum papel da empresa liga o Modo Solo pela API (nem o supervisor): só o /master
    for (const conta of [CONTAS.supervisor, CONTAS.admin]) {
      const r = await request.put(`${apiBase()}/empresa/config`, { headers: await authHeaders(request, conta), data: { modoSolo: true } });
      expect(r.status(), await r.text()).toBe(403);
    }
    for (const conta of [CONTAS.recepcao, CONTAS.colaboradora]) {
      const headers = await authHeaders(request, conta);
      expect((await request.put(`${apiBase()}/empresa/config`, { headers, data: { modoSolo: true } })).status()).toBe(403);
      expect((await request.post(`${apiBase()}/empresa/dias-fechados`, { headers, data: { dataInicio: diaFuturo(3) } })).status()).toBe(403);
      expect((await request.put(`${apiBase()}/empresa/almoco-do-dia`, { headers, data: { data: hojeBR(), inicio: null, fim: null } })).status()).toBe(403);
    }
    const headers = await admin(request);
    const comEquipe = (await modoSoloPeloMaster(request, true))!;
    expect(comEquipe.status()).toBe(409);
    expect((await comEquipe.json()).erro).toMatch(/atende sozinho.*Desative os outros/);

    await prisma.colaborador.update({ where: { id: anaId }, data: { ativo: false } });
    const ligou = (await modoSoloPeloMaster(request, true))!;
    expect(ligou.status(), await ligou.text()).toBe(200);
    const horario = await request.put(`${apiBase()}/empresa/config`, { headers, data: { meuHorario: SEMANA_ABERTA, confirmarComImpactados: true } });
    expect(horario.status(), await horario.text()).toBe(200);

    // Payload público: só o necessário (id e nome do profissional, avisos sem dados de clientes)
    const publico = await (await request.get(`${apiBase()}/autoatendimento/config`)).json();
    expect(publico.modoSolo).toBe(true);
    expect(Object.keys(publico.profissionalUnico).sort()).toEqual(['id', 'nome']);

    await page.goto('/');
    await loginPelaTela(page, CONTAS.supervisor);
    await expect(page.getByRole('button', { name: 'Meu Horário', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: /Acessar Módulo RH/i })).toHaveCount(0);
    // Configurações do Supervisor: sem Perfil da empresa e sem o interruptor do Modo Solo (são do /master)
    await page.getByRole('button', { name: 'Configurações', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Agendamento online' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Perfil da empresa' })).toHaveCount(0);
    await expect(page.getByRole('switch', { name: /Modo Solo/i })).toHaveCount(0);
    await expect(page.getByText('Modo Solo (trabalho sozinho)')).toHaveCount(0);

    // Totem: etapas sem número pulado e horários sem nome de profissional
    const totem = await abrirTotem(browser);
    await totem.locator(`button[data-date="${diaFuturo(2)}"]`).click();
    await expect(totem.locator('button:has(span:has-text(":"))').first()).toBeVisible({ timeout: 15_000 });
    await expect(totem.getByText(/Helena/)).toHaveCount(0);
    await totem.context().close();
  });

  test('cenário 2: Meu Horário com copiar seg–sex e almoço de hoje pelo atalho; o totem some com a faixa e recusa com 409', async ({ page, request, browser }) => {
    const agoraH = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
    test.skip(agoraH > 20, 'Sem tempo de sobra hoje para testar o almoço do dia.');
    const almocoIni = `${String(agoraH + 2).padStart(2, '0')}:00`;
    const almocoFim = `${String(agoraH + 3).padStart(2, '0')}:00`;

    await page.goto('/');
    await loginPelaTela(page, CONTAS.supervisor);
    await page.getByRole('button', { name: 'Meu Horário', exact: true }).click();
    const segunda = page.locator('[data-dia="1"]');
    await segunda.getByLabel('Início do expediente').fill('08:00');
    await segunda.getByLabel('Fim do expediente').fill('22:00');
    await page.getByRole('button', { name: 'Aplicar este horário para seg–sex' }).click();
    await page.getByRole('button', { name: 'Salvar Meu Horário' }).click();
    const salvou = page.getByRole('button', { name: 'Salvar mesmo assim' });
    const feito = page.getByText(/Meu Horário salvo/);
    await expect(salvou.or(feito)).toBeVisible({ timeout: 15_000 });
    if (await salvou.isVisible()) await salvou.click();
    await expect.poll(async () => (await config(request)).meuHorario?.[5]?.fim).toBe('22:00');
    const semana = (await config(request)).meuHorario;
    expect(semana.slice(1, 6).every((h: { inicio: string; fim: string }) => h.inicio === '08:00' && h.fim === '22:00')).toBe(true);
    // Validação inline: só o dia com erro fica marcado
    await segunda.getByLabel('Fim do expediente').fill('07:00');
    await expect(segunda.getByRole('alert')).toContainText('fim do expediente');
    await expect(page.locator('[data-dia="2"]').getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: 'Descartar' }).click();

    // Hoje aberto o dia todo (08–23), para o almoço caber
    const headers = await admin(request);
    expect((await request.put(`${apiBase()}/empresa/config`, { headers, data: { meuHorario: SEMANA_ABERTA, confirmarComImpactados: true } })).status()).toBe(200);

    await page.getByRole('button', { name: 'Agenda', exact: true }).click();
    await page.getByRole('button', { name: /^Almoço/ }).click();
    const modal = page.getByRole('dialog', { name: 'Pausa para almoço de hoje' });
    await modal.getByLabel('Início do almoço').fill(almocoIni);
    await modal.getByLabel('Fim do almoço').fill(almocoFim);
    await modal.getByRole('button', { name: /Salvar almoço/ }).click();
    const mesmoAssim = modal.getByRole('button', { name: 'Salvar mesmo assim' });
    await expect(mesmoAssim.or(page.getByText(/Almoço de hoje:/))).toBeVisible({ timeout: 15_000 });
    if (await mesmoAssim.isVisible()) await mesmoAssim.click();
    await expect(modal).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole('button', { name: new RegExp(`Almoço ${Number(almocoIni.slice(0, 2))}h`) })).toBeVisible();

    const disp = await (await request.get(`${apiBase()}/autoatendimento/disponibilidade?data=${hojeBR()}&servicoIds=${servicoId}`)).json();
    const horarios = (disp.slots ?? []).map((s: { horario: string }) => s.horario);
    expect(horarios).not.toContain(almocoIni);
    const reserva = await request.post(`${apiBase()}/autoatendimento/reservar-slot`, { data: { data: hojeBR(), horario: almocoIni, servicoIds: [servicoId] } });
    expect(reserva.status()).toBe(409);
    expect((await reserva.json()).erro).toMatch(/pausa para almoço/);
    await page.screenshot({ path: `${PRINTS}/desktop-agenda-atalhos.png`, fullPage: false });
  });

  test('cenário 3: fechar dia com agendamento → lista, WhatsApp, banner no totem, data desabilitada e agendamento intacto', async ({ page, request, browser }) => {
    // Dia dentro dos 14 do totem em que a Helena atende (a escala dela continua valendo no Modo Solo)
    let livre: string | undefined;
    for (let offset = 3; offset <= 12 && !livre; offset++) {
      diaFechado = diaFuturo(offset);
      const disp = await (await request.get(`${apiBase()}/autoatendimento/disponibilidade?data=${diaFechado}&servicoIds=${servicoId}`)).json();
      livre = (disp.slots ?? []).find((x: { disponivel: boolean }) => x.disponivel)?.horario;
    }
    expect(livre, 'um horário livre num dia que vai fechar').toBeTruthy();
    const nome = nomeClienteTeste('Solo Fechado');
    nomes.push(nome);
    const slot = await request.post(`${apiBase()}/autoatendimento/reservar-slot`, { data: { data: diaFechado, horario: livre, servicoIds: [servicoId] } });
    expect(slot.status(), await slot.text()).toBe(201);
    const { sessionToken } = await slot.json();
    const conf = await request.post(`${apiBase()}/autoatendimento/confirmar-pagamento`, {
      data: { sessionToken, cliente: { nome, telefone: fone(), observacoesSaude: '', consentimento: true, consentimentoVersao: VERSAO_CONSENTIMENTO_GERAL } },
    });
    expect(conf.status(), await conf.text()).toBeLessThan(300);

    await page.goto('/');
    await loginPelaTela(page, CONTAS.supervisor);
    await page.getByRole('button', { name: 'Agenda', exact: true }).click();
    await page.getByRole('button', { name: 'Fechar dias' }).click();
    const modal = page.getByRole('dialog', { name: 'Fechar agenda / Recesso' });
    await modal.getByLabel('Dia', { exact: true }).fill(diaFechado);
    await modal.getByRole('button', { name: 'Feriado' }).click();
    await expect(modal.getByText(`Fechado em ${ddmm(diaFechado)} — Feriado`)).toBeVisible();
    await expect(modal.getByText('7/160')).toBeVisible();
    await modal.getByRole('button', { name: 'Fechar agenda', exact: true }).click();
    await expect(modal.getByText(/Você tem \d+ agendamentos? nesse período/)).toBeVisible();
    await expect(modal.getByText(nome)).toBeVisible();
    const whats = modal.getByRole('listitem').filter({ hasText: nome }).getByRole('link', { name: /Avisar no WhatsApp/ });
    await expect(whats).toHaveAttribute('href', /^https:\/\/wa\.me\/55\d+\?text=/);
    await modal.getByRole('button', { name: 'Fechar agenda mesmo assim' }).click();
    await expect(modal).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Próximos dias fechados' })).toContainText(ddmm(diaFechado));

    // Payload público: período e aviso, nada do cliente
    const publico = await (await request.get(`${apiBase()}/autoatendimento/config`)).json();
    expect(publico.avisosFechados).toContainEqual({ dataInicio: diaFechado, dataFim: diaFechado, motivoPublico: 'Feriado' });
    expect(JSON.stringify(publico)).not.toContain(nome);
    const recusa = await request.post(`${apiBase()}/autoatendimento/reservar-slot`, { data: { data: diaFechado, horario: '14:00', servicoIds: [servicoId] } });
    expect(recusa.status()).toBe(409);

    // Nada cancelado
    const ag = await prisma.agendamento.findFirstOrThrow({ where: { cliente: { nome } } });
    expect(ag.status).toBe('scheduled');

    const totem = await abrirTotem(browser);
    await expect(totem.getByRole('note')).toContainText(`Fechado em ${ddmm(diaFechado)} — Feriado`, { timeout: 15_000 });
    await expect(totem.locator(`button[data-date="${diaFechado}"]`)).toBeDisabled();
    await expect(totem.locator(`button[data-date="${diaFechado}"]`)).toContainText('Fechado');
    await totem.screenshot({ path: `${PRINTS}/desktop-totem-banner.png` });
    await totem.context().close();
  });

  test('cenário 4: celular 375x812 sem corte horizontal, toques de 44px; prints desktop e celular', async ({ page, browser }) => {
    await page.goto('/');
    await loginPelaTela(page, CONTAS.supervisor);
    await page.getByRole('button', { name: 'Meu Horário', exact: true }).click();
    await expect(page.locator('[data-dia="1"]')).toBeVisible();
    await page.screenshot({ path: `${PRINTS}/desktop-meu-horario.png`, fullPage: true });

    await page.setViewportSize({ width: 375, height: 812 });
    await semCorteHorizontal(page);
    await alvoMinimo(page, '[role="switch"], [data-dia] input');
    await alvoMinimo(page, 'button:has-text("Aplicar este horário")');
    await page.screenshot({ path: `${PRINTS}/mobile-meu-horario.png`, fullPage: true });

    await page.getByRole('button', { name: 'Agenda', exact: true }).click();
    await alvoMinimo(page, 'button:has-text("Fechar dias"), button:has-text("Reabrir data")');
    await page.getByRole('button', { name: 'Fechar dias' }).click();
    const modal = page.getByRole('dialog', { name: 'Fechar agenda / Recesso' });
    await modal.getByRole('radio', { name: 'Vários dias (recesso)' }).click();
    await semCorteHorizontal(page);
    await alvoMinimo(page, '[role="dialog"] button, [role="dialog"] input');
    await semAnimacao(page);
    await page.screenshot({ path: `${PRINTS}/mobile-fechar-dias.png` });
    await modal.getByRole('button', { name: 'Cancelar' }).click();
    await page.getByRole('button', { name: /^Almoço/ }).click();
    await expect(page.getByRole('dialog', { name: 'Pausa para almoço de hoje' })).toBeVisible();
    await alvoMinimo(page, '[role="dialog"][aria-labelledby] button, [role="dialog"] input[type="time"]');
    await semAnimacao(page);
    await page.screenshot({ path: `${PRINTS}/mobile-almoco.png` });
    await page.keyboard.press('Escape');

    const totem = await abrirTotem(browser, { width: 375, height: 812 });
    await semCorteHorizontal(totem);
    await totem.screenshot({ path: `${PRINTS}/mobile-totem.png`, fullPage: true });
    await totem.context().close();
  });

  test('2º profissional ativo desliga o Modo Solo sozinho, sem apagar o Meu Horário', async ({ request }) => {
    const headers = await admin(request);
    const email = `solo.${Date.now()}@teste.com`;
    const criado = await request.post(`${apiBase()}/colaboradores`, { headers, data: { nome: `Solo Segundo ${Date.now()}`, email, senha: 'SenhaForte#2026', papel: 'collaborator' } });
    expect(criado.status(), await criado.text()).toBe(201);
    const cfg = await config(request);
    expect(cfg.modoSolo).toBe(false);
    expect(cfg.meuHorario).toHaveLength(7);
    await apagarColaboradorDeTeste(request, email);
  });
});
