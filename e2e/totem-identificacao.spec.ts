import { test, expect, type Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { apagarClienteDeTeste, gerarCpfValido, nomeClienteTeste, reservarHorarioNoTotem } from './credenciais';

/**
 * Identificação em 2 passos na tela do totem: quem já tem cadastro só digita o CPF/telefone e não vê nada do cadastro;
 * quem não tem cai no formulário com o que digitou já preenchido.
 */
const urlBanco = process.env.E2E_DATABASE_URL;

const abrirHorarios = async (page: Page) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Autoatendimento/i }).click();
  await page.getByRole('button', { name: /Aromaterapia|Drenagem|Massagem/i }).first().click();
  await page.getByRole('button', { name: /Escolher Horário/i }).click();
  await expect(page.getByRole('heading', { name: /Disponibilidade em Tempo Real/i })).toBeVisible({ timeout: 15_000 });
};

test.describe('Totem — identificação em 2 passos', () => {
  test.skip(!urlBanco, 'Defina E2E_DATABASE_URL (o banco que a API de testes usa) para rodar estes testes.');
  const prisma = new PrismaClient({ datasourceUrl: urlBanco });
  test.afterAll(() => prisma.$disconnect());

  test('cliente recorrente: só o CPF, card de boas-vindas e voucher sem dados do cadastro', async ({ page, request }) => {
    const nome = nomeClienteTeste('Recorrente Tela');
    const cpf = gerarCpfValido();
    const telefone = `(11) 9${String(Math.floor(Math.random() * 1e4)).padStart(4, '0')}-${String(Math.floor(Math.random() * 1e4)).padStart(4, '0')}`;
    await prisma.cliente.create({ data: { nome, telefone, cpf } });
    try {
      await abrirHorarios(page);
      await reservarHorarioNoTotem(page, cpf);
      await expect(page.getByText('Bem-vindo de volta! Seu cadastro já está pronto.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Usar outro CPF/telefone' })).toBeVisible();
      await expect(page.getByLabel(/Nome completo/i)).toHaveCount(0);
      await page.getByRole('checkbox', { name: /Autorizo .* a usar meus dados pessoais/i }).check();
      await page.getByRole('button', { name: /Ir para Pagamento|Revisar e Confirmar/i }).click();
      await expect(page.getByText('Cadastro já existente')).toBeVisible({ timeout: 15_000 });
      await page.getByRole('button', { name: /Fiz o PIX|Confirmar/i }).first().click();
      await expect(page.getByRole('heading', { name: /Seu Horário Está Garantido/i })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText('Cadastro já existente')).toBeVisible();
      // Nada do cadastro aparece para quem só digitou o CPF
      for (const dado of [nome, telefone]) await expect(page.getByText(dado)).toHaveCount(0);
      const cliente = await prisma.cliente.findFirstOrThrow({ where: { nome } });
      expect(await prisma.agendamento.count({ where: { clienteId: cliente.id } })).toBe(1);
    } finally {
      await apagarClienteDeTeste(request, nome);
    }
  });

  test('cliente novo: formulário completo já com o CPF digitado, e "Usar outro CPF/telefone" volta ao 1º passo', async ({ page }) => {
    const cpf = gerarCpfValido();
    await abrirHorarios(page);
    await reservarHorarioNoTotem(page, cpf);
    await expect(page.getByLabel(/Nome completo/i)).toBeVisible();
    await expect(page.getByLabel(/^CPF/i)).toHaveValue(cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4'));
    await page.getByRole('button', { name: 'Usar outro CPF/telefone' }).click();
    await expect(page.getByLabel(/Digite seu CPF ou telefone/i)).toHaveValue('');
  });
});
