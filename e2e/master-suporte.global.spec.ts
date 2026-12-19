import { expect, test } from '@playwright/test';
import { EMPRESA_PADRAO_ID } from '../backend/lib/tenant';
import { apiBase } from './credenciais';

// "Entrar no painel" do /master: sessão de suporte como o admin da empresa, auditada, só para o Super Admin
const MASTER_EMAIL = process.env.MASTER_EMAIL ?? 'master@kore.test';
const MASTER_SENHA = process.env.MASTER_SENHA ?? '';
test.skip(!MASTER_SENHA, 'Defina MASTER_SENHA (Super Admin de teste criado por scripts/criar-super-admin.ts).');

test('suporte entra no painel da empresa como admin; sem login master é recusado', async ({ request, playwright }) => {
  const anonimo = await playwright.request.newContext();
  const semMaster = await anonimo.post(`${apiBase()}/master/empresas/${EMPRESA_PADRAO_ID}/acessar`, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  expect(semMaster.status()).toBe(401);
  await anonimo.dispose();

  const login = await request.post(`${apiBase()}/master/login`, { data: { email: MASTER_EMAIL, senha: MASTER_SENHA } });
  expect(login.ok(), await login.text()).toBeTruthy();
  const cookieMaster = (login.headers()['set-cookie'] ?? '').split(';')[0];
  const acesso = await request.post(`${apiBase()}/master/empresas/${EMPRESA_PADRAO_ID}/acessar`, { headers: { Cookie: cookieMaster, 'X-Requested-With': 'XMLHttpRequest' } });
  expect(acesso.status(), await acesso.text()).toBe(200);
  const corpo = await acesso.json();
  expect(corpo.usuario.papel).toBe('admin');
  expect(corpo.expiraEm - Date.now()).toBeLessThanOrEqual(3600 * 1000);
  // A sessão gravada é da equipe da empresa: lê a config dela
  const sessao = (acesso.headers()['set-cookie'] ?? '').split(';')[0];
  const config = await request.get(`${apiBase()}/empresa/config`, { headers: { Cookie: sessao } });
  expect(config.status()).toBe(200);
  // E fica na atividade da plataforma
  const atividade = await request.get(`${apiBase()}/master/atividade`, { headers: { Cookie: cookieMaster } });
  expect(JSON.stringify(await atividade.json())).toContain('"acao":"acesso_suporte"');
});
