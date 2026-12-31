import { test, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { CONTAS, descartarAlteracoes, janelaDescartar, apagarColaboradorDeTeste, apiBase, authHeaders, loginPelaTela, postLogin } from './credenciais';

/**
 * Modal aberto bloqueia a página de fundo (clique no cabeçalho e rolagem) e fecha com Esc; e o cadastro de
 * profissional pela tela grava a conta, inclusive com e-mail digitado à mão.
 */
test.describe('Modais e cadastro de profissional', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await loginPelaTela(page, CONTAS.supervisor);
    await page.getByRole('button', { name: /Acessar Módulo RH/i }).click();
    await page.getByRole('button', { name: /Profissionais e Cargos/i }).click();
  });

  test('modal cobre o cabeçalho, trava a rolagem e só pergunta antes de sair se algo mudou', async ({ page }) => {
    await page.getByRole('button', { name: /Criar Usuário/i }).click();
    const dialogo = page.getByRole('dialog', { name: /Criar Usuário/i });
    await expect(dialogo).toBeVisible();

    // O ponto no meio do cabeçalho tem que cair no fundo do modal, não num botão do cabeçalho
    const noCabecalho = await page.evaluate(() => {
      const header = document.querySelector('header')!.getBoundingClientRect();
      const el = document.elementFromPoint(header.left + header.width / 2, header.top + header.height / 2);
      return !!el?.closest('header');
    });
    expect(noCabecalho).toBe(false);
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden');

    // Sem nada alterado, Esc fecha sem perguntar
    await dialogo.getByPlaceholder('Cargo (ex.: Massagista)').click();
    await page.keyboard.press('Escape');
    await expect(dialogo).toBeHidden();
    await expect(janelaDescartar(page)).toHaveCount(0);

    // Com um campo preenchido (ou um dia da semana alternado), Esc e clique fora perguntam: "Continuar editando" mantém aberto
    await page.getByRole('button', { name: /Criar Usuário/i }).click();
    await dialogo.getByRole('button', { name: 'DOM', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(janelaDescartar(page)).toBeVisible();
    await janelaDescartar(page).getByRole('button', { name: 'Continuar editando' }).click();
    await expect(janelaDescartar(page)).toHaveCount(0);
    await expect(dialogo).toBeVisible();
    await page.mouse.click(5, 5);
    await descartarAlteracoes(page);
    await expect(dialogo).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden');
  });

  test('X, Esc e clique fora fazem o mesmo: perguntam só com algo preenchido (digitar e apagar não conta)', async ({ page }) => {
    const dialogo = page.getByRole('dialog', { name: /Criar Usuário/i });
    // Preenchido pelo fill (sem tecla nem clique): a comparação vem do estado, não de uma foto da tela
    await page.getByRole('button', { name: /Criar Usuário/i }).click();
    await dialogo.getByPlaceholder('Cargo (ex.: Massagista)').fill('Massagem');
    await dialogo.getByRole('button', { name: 'Fechar' }).click();
    await expect(janelaDescartar(page)).toBeVisible();
    await janelaDescartar(page).getByRole('button', { name: 'Continuar editando' }).click();
    await expect(dialogo).toBeVisible();

    // Desfeito: volta a "não mudou" e o X fecha sem perguntar
    await dialogo.getByPlaceholder('Cargo (ex.: Massagista)').fill('');
    await dialogo.getByRole('button', { name: 'Fechar' }).click();
    await expect(dialogo).toBeHidden();
    await expect(janelaDescartar(page)).toHaveCount(0);
  });

  test('cadastra sem e-mail e a pessoa entra com o usuário de acesso', async ({ page, request }) => {
    const sufixo = Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
    const usuario = `sem.email.${sufixo}`;
    const admin = await authHeaders(request, CONTAS.admin);
    try {
      await page.getByRole('button', { name: /Criar Usuário/i }).click();
      const dialogo = page.getByRole('dialog', { name: /Criar Usuário/i });
      await dialogo.getByPlaceholder('Nome', { exact: true }).fill(`Sem Email ${sufixo}`);
      await dialogo.getByPlaceholder('Cargo (ex.: Massagista)').fill('Massagem');
      // Sem usuário o formulário não envia (o e-mail é opcional, o usuário não)
      await dialogo.getByRole('button', { name: /Cadastrar/i }).click();
      await expect(dialogo).toBeVisible();
      await dialogo.getByLabel('Usuário de acesso').fill(usuario);
      await dialogo.getByRole('button', { name: /Cadastrar/i }).click();
      const credenciais = page.getByRole('dialog', { name: 'Credenciais' });
      await expect(credenciais.getByText(usuario)).toBeVisible();
      const senha = (await credenciais.locator('p').nth(5).innerText()).trim();
      const login = await postLogin(request, { data: { email: usuario.toUpperCase(), senha }, headers: { 'X-Auth-Mode': 'token' } });
      expect(login.status(), await login.text()).toBe(200);
      expect((await login.json()).usuario.email).toBeNull();
    } finally {
      const equipe = (await (await request.get(`${apiBase()}/colaboradores`, { headers: admin })).json()) as Array<{ id: string; usuario: string | null }>;
      const alvo = equipe.find((c) => c.usuario === usuario);
      if (alvo) await request.delete(`${apiBase()}/colaboradores/${alvo.id}`, { headers: admin });
    }
  });

  test('cadastra profissional com e-mail digitado', async ({ page, request }) => {
    const sufixo = Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
    const email = `tela.${sufixo}@teste.com`;
    try {
      await page.getByRole('button', { name: /Criar Usuário/i }).click();
      const dialogo = page.getByRole('dialog', { name: /Criar Usuário/i });
      await dialogo.getByPlaceholder('Nome', { exact: true }).fill(`Tela Cadastro ${sufixo}`);
      await dialogo.getByLabel('Usuário de acesso').fill(`tela.${sufixo}`);
      await dialogo.getByPlaceholder('E-mail (opcional)').fill(email);
      await dialogo.getByPlaceholder('Cargo (ex.: Massagista)').fill('Massagem');
      await dialogo.getByRole('button', { name: /Cadastrar/i }).click();
      await expect(page.getByRole('dialog', { name: 'Credenciais' }).getByText(`tela.${sufixo}`)).toBeVisible();
      const equipe = (await (await request.get(`${apiBase()}/colaboradores`, { headers: await authHeaders(request, CONTAS.admin) })).json()) as Array<{ email: string }>;
      expect(equipe.some((c) => c.email === email)).toBe(true);
    } finally {
      await apagarColaboradorDeTeste(request, email);
    }
  });

  test('dias marcados acompanham o tipo de escala; contrato acima do limite legal não trava o resto do cadastro', async ({ page, request }) => {
    test.skip(!process.env.E2E_DATABASE_URL, 'precisa do banco de testes');
    const sufixo = Math.random().toString(36).slice(2, 8);
    const email = `contrato44.${sufixo}@teste.com`;
    const admin = await authHeaders(request, CONTAS.admin);
    const criado = await request.post(`${apiBase()}/colaboradores`, {
      headers: admin, data: { nome: `Contrato Antigo ${sufixo}`, email, senha: `Provisoria!${sufixo}9`, cargo: 'Massagista', tipoEscala: '6x1' },
    });
    expect(criado.status(), await criado.text()).toBe(201);
    const { id } = await criado.json();
    const db = new PrismaClient({ datasourceUrl: process.env.E2E_DATABASE_URL });
    try {
      // 44 h era o limite antes de 16/12/2026: a API não aceita mais gravar, mas há contratos assim
      await db.colaborador.update({ where: { id }, data: { cargaHorariaSemanal: 44 } });
      await page.reload();
      await page.getByRole('button', { name: /Acessar Módulo RH/i }).click({ timeout: 5_000 }).catch(() => {}); // já reabre no RH
      await page.getByRole('button', { name: /Profissionais e Cargos/i }).click();
      await page.getByLabel('Buscar profissional').fill(email);
      await page.getByRole('button', { name: /Editar/i }).first().click();
      const modal = page.getByRole('dialog', { name: /Editar/i });
      const sabado = modal.getByRole('button', { name: 'SÁB', exact: true });
      await expect(sabado).toHaveAttribute('aria-pressed', 'true');
      await modal.getByLabel('Tipo de escala').selectOption('5x2');
      await expect(sabado).toHaveAttribute('aria-pressed', 'false');
      await expect(modal.getByText(/Acima do limite legal/)).toBeVisible();
      await modal.getByLabel('Cargo', { exact: true }).fill('Massagista Sênior');
      await modal.getByRole('button', { name: /Salvar|Atualizar/i }).click();
      await expect(modal).toBeHidden();
      expect(await db.colaborador.findUnique({ where: { id }, select: { cargo: true, cargaHorariaSemanal: true, tipoEscala: true, diasTrabalho: true } }))
        .toEqual({ cargo: 'Massagista Sênior', cargaHorariaSemanal: 44, tipoEscala: '5x2', diasTrabalho: '1,2,3,4,5' });
      // Outro valor acima do limite continua recusado
      expect((await request.put(`${apiBase()}/colaboradores/${id}`, { headers: admin, data: { cargaHorariaSemanal: 43 } })).status()).toBe(400);
    } finally {
      await db.$disconnect();
      await apagarColaboradorDeTeste(request, email);
    }
  });
});

test.describe('Novo Agendamento: Esc da busca de cliente e da ficha', () => {
  test('Esc fecha primeiro o aviso "Nenhum cliente encontrado", depois o modal; Esc da ficha não fecha o agendamento', async ({ page }) => {
    await page.goto('/');
    await loginPelaTela(page, CONTAS.colaboradora);
    await page.getByRole('button', { name: /Agendar/i }).click();
    const modal = page.getByRole('dialog', { name: /Novo Agendamento/i });
    const busca = modal.getByPlaceholder('Digite nome, telefone ou CPF');

    await busca.fill('zzqxw nada');
    await expect(modal.getByText('Nenhum cliente encontrado para essa busca.')).toBeVisible();
    await busca.press('Escape');
    await expect(modal.getByText('Nenhum cliente encontrado para essa busca.')).toBeHidden();
    await expect(modal).toBeVisible();

    // Ficha por cima: o Esc fecha só ela
    await modal.getByRole('button', { name: /Novo Cliente/i }).click();
    await modal.getByPlaceholder('Nome completo').fill('Cliente Esc Teste');
    await modal.getByRole('button', { name: /E2E Massagem/ }).first().click();
    await modal.getByRole('button', { name: /Ficha do Cliente/ }).click();
    const ficha = page.getByRole('dialog', { name: 'Ficha de anamnese' });
    await expect(ficha).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ficha).toBeHidden();
    await expect(modal).toBeVisible();

    // Lista fechada: o Esc chega ao modal (que pergunta, porque há dados preenchidos)
    await page.keyboard.press('Escape');
    await descartarAlteracoes(page);
    await expect(modal).toBeHidden();
  });
});

