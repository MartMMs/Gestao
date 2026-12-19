import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { CONTAS, apagarClienteDeTeste, apiBase, authHeaders, diaFuturo, loginPelaTela, nomeClienteTeste } from './credenciais';

// Mudam a config global da empresa: projeto configuracao-global, em série
test.describe.configure({ mode: 'serial' });
type ClienteApi = { id: string; nome: string; observacao: string | null; temAnamnese: boolean };

const ligarRegra = async (request: APIRequestContext, ligada: boolean) => {
  const r = await request.put(`${apiBase()}/empresa/config`, { headers: await authHeaders(request, CONTAS.admin), data: { exigirAnamnese: ligada } });
  expect(r.ok(), await r.text()).toBeTruthy();
};

test.describe('ficha obrigatória pela tela', () => {
  test.beforeAll(async ({ request }) => ligarRegra(request, true));
  test.afterAll(async ({ request }) => ligarRegra(request, false));

  test('recepção agenda cliente existente sem ficha: preenche pela tela e o agendamento grava a ficha sem apagar a nota', async ({ page, request }) => {
    test.setTimeout(120_000);
    const nome = nomeClienteTeste('BancaTeste Obrig');
    const sup = await authHeaders(request, CONTAS.supervisor);
    expect((await request.post(`${apiBase()}/clientes/importar`, { headers: sup, data: { linhas: [{ nome }], confirmar: true } })).status()).toBe(201);
    const c = ((await (await request.get(`${apiBase()}/clientes`, { headers: sup })).json()) as ClienteApi[]).find((x) => x.nome === nome)!;
    expect((await request.put(`${apiBase()}/clientes/${c.id}`, { headers: sup, data: { observacao: 'Prefere a sala 2' } })).status()).toBe(200);
    try {
      await page.goto('/');
      await loginPelaTela(page, CONTAS.recepcao);
      await page.getByRole('button', { name: /Nova Reserva/i }).click();
      const modal = page.getByRole('dialog', { name: /Novo Agendamento/i });
      await modal.getByPlaceholder('Digite nome, telefone ou CPF').fill(nome);
      await modal.getByRole('button', { name: new RegExp(nome) }).first().click();

      // "Ver ficha" do card: com a ficha obrigatória faltando, a recepção pode preencher
      await modal.getByRole('button', { name: 'Ver ficha', exact: true }).click();
      const resumo = page.getByRole('dialog', { name: /Resumo da ficha de anamnese/i });
      await expect(resumo.getByText(/exige a ficha para agendar/)).toBeVisible();
      await resumo.getByRole('button', { name: 'Preencher ficha', exact: true }).click();
      // Recepção grava ficha nova às cegas no formulário configurável
      const ficha = page.getByRole('dialog', { name: 'Nova ficha de anamnese' });
      await ficha.locator('button[aria-pressed]').first().click();
      await ficha.getByRole('button', { name: 'Concluir ficha' }).click();
      await expect(ficha).toBeHidden();

      let salvo = false;
      for (const d of [30, 31, 32, 33]) {
        await modal.locator('input[type="date"]').first().fill(diaFuturo(d));
        const servico = modal.getByRole('button', { name: /E2E Massagem/ }).first();
        if (!(await servico.textContent())?.includes('Selecionado')) await servico.click();
        const profissional = modal.locator('select').first();
        const opcoes = await profissional.locator('option:not([disabled])').all();
        if (opcoes.length && !(await profissional.inputValue())) await profissional.selectOption({ index: 1 });
        for (const h of ['09:00', '11:00', '14:00', '16:00']) {
          await modal.locator('input[type="time"]').first().fill(h);
          await modal.getByRole('button', { name: /Confirmar Agendamento/i }).click();
          try { await expect(modal).toBeHidden({ timeout: 5_000 }); salvo = true; break; } catch {
            const entendi = page.getByRole('button', { name: /Entendi/i });
            if (await entendi.count()) await entendi.first().click();
          }
        }
        if (salvo) break;
      }
      expect(salvo, 'agendamento não salvo').toBe(true);
      const gravado = ((await (await request.get(`${apiBase()}/clientes`, { headers: sup })).json()) as ClienteApi[]).find((x) => x.id === c.id)!;
      expect(gravado.temAnamnese).toBe(true);
      expect(gravado.observacao).toContain('Prefere a sala 2');
      const fichas = (await (await request.get(`${apiBase()}/clientes/${c.id}/fichas`, { headers: sup })).json()) as Array<{ canal: string }>;
      expect(fichas[0]?.canal).toBe('recepcao');
    } finally {
      await apagarClienteDeTeste(request, nome);
    }
  });
});

const abrirEmpresa = async (page: Page) => {
  await page.goto('/');
  await loginPelaTela(page, CONTAS.admin);
  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  await page.getByRole('button', { name: 'Regras de atendimento' }).click();
};
// Campos que seguem no formulário do Supervisor (nome, slogan e endereço ficaram no /master)
const comissao = (page: Page) => page.getByRole('checkbox', { name: /Trabalhar com comissão/ });
const exigencia = (page: Page) => page.locator('input[name="exigenciaHabilidades"]:checked');
const outraExigencia = (atual: string) => (atual === 'sempre' ? 'apenas_totem' : 'sempre');

test.describe('Empresa não sobrescreve o que foi digitado', () => {
  test.describe.configure({ mode: 'serial' });

  test('edição local + config nova de fora: aviso, edição mantida; "Descartar" carrega a nova', async ({ page, request }) => {
    const admin = await authHeaders(request, CONTAS.admin);
    const atual = await (await request.get(`${apiBase()}/empresa/config`, { headers: admin })).json();
    const exigenciaAtual = atual.exigenciaHabilidades ?? 'sempre';
    try {
      await abrirEmpresa(page);
      await expect(exigencia(page)).toHaveValue(exigenciaAtual);
      const comissaoAntes = await comissao(page).isChecked();
      await comissao(page).click();
      const nova = outraExigencia(exigenciaAtual);
      expect((await request.put(`${apiBase()}/empresa/config`, { headers: admin, data: { exigenciaHabilidades: nova } })).status()).toBe(200);
      const aviso = page.getByRole('status').filter({ hasText: /alterada em outra tela ou aparelho/ });
      await expect(aviso).toBeVisible({ timeout: 10_000 });
      await expect(comissao(page)).toBeChecked({ checked: !comissaoAntes });
      await expect(exigencia(page)).toHaveValue(exigenciaAtual);
      await aviso.getByRole('button', { name: /Descartar/ }).click();
      await expect(exigencia(page)).toHaveValue(nova);
      await expect(comissao(page)).toBeChecked({ checked: comissaoAntes });
      await expect(aviso).toHaveCount(0);
    } finally {
      await request.put(`${apiBase()}/empresa/config`, { headers: admin, data: { exigenciaHabilidades: exigenciaAtual, usarComissao: atual.usarComissao } });
    }
  });

  test('sem edição local, config de fora entra calada', async ({ page, request }) => {
    const admin = await authHeaders(request, CONTAS.admin);
    const atual = await (await request.get(`${apiBase()}/empresa/config`, { headers: admin })).json();
    const exigenciaAtual = atual.exigenciaHabilidades ?? 'sempre';
    try {
      await abrirEmpresa(page);
      await expect(exigencia(page)).toHaveValue(exigenciaAtual);
      const nova = outraExigencia(exigenciaAtual);
      expect((await request.put(`${apiBase()}/empresa/config`, { headers: admin, data: { exigenciaHabilidades: nova } })).status()).toBe(200);
      await expect(exigencia(page)).toHaveValue(nova, { timeout: 10_000 });
      await expect(page.getByText(/alterada em outra tela ou aparelho/)).toHaveCount(0);
    } finally {
      await request.put(`${apiBase()}/empresa/config`, { headers: admin, data: { exigenciaHabilidades: exigenciaAtual } });
    }
  });

  test('depois de "Salvar" sem mudança, editar e receber config de fora ainda mostra o aviso', async ({ page, request }) => {
    const admin = await authHeaders(request, CONTAS.admin);
    const atual = await (await request.get(`${apiBase()}/empresa/config`, { headers: admin })).json();
    const exigenciaAtual = atual.exigenciaHabilidades ?? 'sempre';
    try {
      await abrirEmpresa(page);
      await expect(exigencia(page)).toHaveValue(exigenciaAtual);
      const salvo = page.waitForResponse((r) => r.url().endsWith('/api/empresa/config') && r.request().method() === 'PUT');
      await page.getByRole('button', { name: /Salvar regras/ }).click();
      const resposta = await salvo;
      expect(resposta.status(), await resposta.text()).toBe(200);
      await page.waitForTimeout(1500);
      const comissaoAntes = await comissao(page).isChecked();
      await comissao(page).click();
      expect((await request.put(`${apiBase()}/empresa/config`, { headers: admin, data: { exigenciaHabilidades: outraExigencia(exigenciaAtual) } })).status()).toBe(200);
      await page.waitForTimeout(3000);
      await expect(comissao(page), 'o que foi editado foi apagado pela config de fora').toBeChecked({ checked: !comissaoAntes });
      await expect(page.getByText(/alterada em outra tela ou aparelho/)).toBeVisible();
    } finally {
      await request.put(`${apiBase()}/empresa/config`, { headers: admin, data: { exigenciaHabilidades: exigenciaAtual, usarComissao: atual.usarComissao } });
    }
  });
});

