import { test, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { CONTAS, diaFuturo, loginPelaTela, nomeClienteTeste } from './credenciais';

const urlBanco = process.env.E2E_DATABASE_URL;

test.describe('Janela do agendamento: chegada e baixa', () => {
  test.skip(!urlBanco, 'Defina E2E_DATABASE_URL (o banco que a API de testes usa) para rodar este teste.');

  // Reserva do totem, ainda sem check-in, aberta pelo supervisor
  const comReserva = async (dias: number, corpo: (ctx: { nome: string; dia: string; status: () => Promise<string | null> }) => Promise<void>) => {
    const prisma = new PrismaClient({ datasourceUrl: urlBanco });
    const dia = diaFuturo(dias);
    const nome = nomeClienteTeste('Baixa Janela');
    const helena = await prisma.colaborador.findUniqueOrThrow({ where: { email: CONTAS.colaboradora }, select: { id: true } });
    const cliente = await prisma.cliente.create({ data: { nome } });
    const ag = await prisma.agendamento.create({
      data: { data: new Date(`${dia}T14:00:00-03:00`), status: 'scheduled', colaboradorId: helena.id, clienteId: cliente.id, reservaOrigem: 'autoatendimento' },
    });
    try {
      await corpo({ nome, dia: dia.split('-').reverse().join('/'), status: async () => (await prisma.agendamento.findUniqueOrThrow({ where: { id: ag.id } })).status });
    } finally {
      await prisma.agendamento.delete({ where: { id: ag.id } });
      await prisma.cliente.delete({ where: { id: cliente.id } });
      await prisma.$disconnect();
    }
  };

  for (const { botao, titulo, gravado } of [
    { botao: 'Concluir', titulo: 'Concluir atendimento?', gravado: 'completed' },
    { botao: 'Marcar falta', titulo: 'Marcar falta?', gravado: 'no_show' },
  ]) {
    test(`dia passado, pela lista "Sem baixa": "${botao}" grava sem sair da janela`, async ({ page }) => {
      await comReserva(botao === 'Concluir' ? -48 : -49, async ({ nome, dia, status }) => {
        await page.goto('/');
        await loginPelaTela(page, CONTAS.supervisor);
        await page.getByRole('button', { name: /^Agenda$/i }).click();
        await page.getByRole('button', { name: /Sem baixa \(/ }).click();
        await page.getByRole('region', { name: 'Atendimentos sem baixa' }).getByRole('button', { name: new RegExp(nome) }).click();

        const janela = page.getByRole('dialog', { name: /Editar Agendamento/ });
        await expect(janela.getByText(`Atendimento de ${dia} às 14:00. O cliente veio?`)).toBeVisible();
        await expect(janela.getByRole('button', { name: 'Confirmar chegada' })).toHaveCount(0);

        // Alteração não salva trava a baixa (ela se perderia)
        const detalhes = janela.locator('textarea');
        await detalhes.fill('teste');
        await expect(janela.getByRole('button', { name: botao, exact: true })).toBeDisabled();
        await detalhes.fill('');

        const confirmacao = page.getByRole('dialog', { name: titulo });
        await janela.getByRole('button', { name: botao, exact: true }).click();
        await confirmacao.getByRole('button', { name: 'Voltar' }).click();
        await expect(janela).toBeVisible();
        expect(await status()).toBe('scheduled');

        await janela.getByRole('button', { name: botao, exact: true }).click();
        await confirmacao.getByRole('button', { name: botao, exact: true }).click();
        await expect(confirmacao).toBeHidden();
        await expect(janela).toBeHidden();
        expect(await status()).toBe(gravado);
      });
    });
  }

  test('antes do dia: diz quando confirmar a chegada, sem botão que daria erro', async ({ page }) => {
    await comReserva(48, async ({ nome, dia }) => {
      await page.goto('/');
      await loginPelaTela(page, CONTAS.supervisor);
      await page.getByRole('button', { name: /^Agenda$/i }).click();
      await page.getByRole('textbox', { name: /Buscar cliente, servi[cç]o/i }).fill(nome);
      await page.getByRole('button', { name: 'Mês', exact: true }).click();
      for (let i = 0; i < 3 && !(await page.getByRole('button', { name: new RegExp(nome) }).first().isVisible()); i++) {
        await page.getByRole('button', { name: 'Próximo mês' }).click();
        await page.waitForTimeout(500);
      }
      await page.getByRole('button', { name: new RegExp(nome) }).first().click();
      const janela = page.getByRole('dialog', { name: /Editar Agendamento/ });
      await expect(janela.getByText(`Confirme no dia ${dia}`)).toBeVisible();
      await expect(janela.getByRole('button', { name: /Confirmar chegada|Concluir|Marcar falta/ })).toHaveCount(0);
    });
  });

  test('no dia: a chegada continua podendo ser confirmada', async ({ page }) => {
    await comReserva(0, async ({ nome }) => {
      await page.goto('/');
      await loginPelaTela(page, CONTAS.supervisor);
      await page.getByRole('button', { name: /^Agenda$/i }).click();
      await page.getByRole('button', { name: `Editar o atendimento de ${nome}` }).click();
      const janela = page.getByRole('dialog', { name: /Editar Agendamento/ });
      await janela.getByRole('button', { name: 'Confirmar chegada' }).click();
      await expect(janela).toBeHidden();
      await expect(page.getByText(/Chegada confirmada/)).toBeVisible();
    });
  });
});
