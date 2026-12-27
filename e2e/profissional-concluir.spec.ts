import { test, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { CONTAS, diaFuturo, loginPelaTela, nomeClienteTeste } from './credenciais';

const urlBanco = process.env.E2E_DATABASE_URL;

test.describe('Profissional no celular', () => {
  test.skip(!urlBanco, 'Defina E2E_DATABASE_URL (o banco que a API de testes usa) para rodar este teste.');
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('concluir pede confirmação; "Voltar" não grava e "Concluir" grava', async ({ page }) => {
    const prisma = new PrismaClient({ datasourceUrl: urlBanco });
    // Dia passado que nenhum outro teste usa
    const dia = diaFuturo(-47);
    const nome = nomeClienteTeste('Concluir Celular');
    const helena = await prisma.colaborador.findUniqueOrThrow({ where: { email: CONTAS.colaboradora }, select: { id: true } });
    const cliente = await prisma.cliente.create({ data: { nome } });
    const ag = await prisma.agendamento.create({
      data: { data: new Date(`${dia}T14:00:00-03:00`), status: 'scheduled', colaboradorId: helena.id, clienteId: cliente.id, reservaOrigem: 'interno' },
    });
    const status = async () => (await prisma.agendamento.findUniqueOrThrow({ where: { id: ag.id } })).status;
    try {
      await page.goto('/');
      await loginPelaTela(page, CONTAS.colaboradora);
      await page.getByLabel('Dia da agenda').fill(dia);
      await expect(page.getByText('Sem baixa', { exact: true })).toBeVisible();

      const concluir = page.getByRole('button', { name: `Concluir o atendimento de ${nome}` });
      const dialogo = page.getByRole('dialog', { name: 'Concluir atendimento?' });
      await concluir.tap();
      await dialogo.getByRole('button', { name: 'Voltar' }).tap();
      await expect(dialogo).toBeHidden();
      expect(await status()).toBe('scheduled');

      await concluir.tap();
      await dialogo.getByRole('button', { name: 'Concluir' }).tap();
      await expect(dialogo).toBeHidden();
      await expect(concluir).toHaveCount(0);
      expect(await status()).toBe('completed');
    } finally {
      await prisma.agendamento.delete({ where: { id: ag.id } });
      await prisma.cliente.delete({ where: { id: cliente.id } });
      await prisma.$disconnect();
    }
  });
});

test('dashboard: relatório fora do ar mostra aviso e traço, nunca zero; "Tentar de novo" recupera', async ({ page }) => {
  let falhar = true;
  await page.route('**/relatorios/financeiro?*', (rota) => (falhar ? rota.fulfill({ status: 500, json: { erro: 'Falha simulada.' } }) : rota.continue()));
  await page.goto('/');
  await loginPelaTela(page, CONTAS.supervisor);
  const concluidos = page.getByText(/^Atendimentos Concluídos/).locator('..');
  await expect(concluidos).toContainText('—');
  const aviso = page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Tentar de novo' }) });
  await expect(aviso).toBeVisible({ timeout: 30_000 });
  await expect(concluidos).toContainText('—');
  falhar = false;
  await aviso.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(aviso).toBeHidden();
  await expect(concluidos).toContainText(/\d/);
});
