// Cria (ou redefine a senha de) um Super Admin do painel /master. Uso, na raiz, com o .env do servidor carregado:
//   SUPER_ADMIN_SENHA='...' npx tsx scripts/criar-super-admin.ts --email voce@dominio.com --nome "Seu Nome" [--totp]
// Sem SUPER_ADMIN_SENHA, a senha é pedida no terminal (não fica no histórico do shell). --totp gera o segredo do 2FA
// e mostra a URL otpauth:// para cadastrar no app autenticador (uma vez).
import { stdin, stdout } from 'node:process';
import readline from 'node:readline/promises';
import bcrypt from 'bcryptjs';
import { prismaSistema } from '../backend/db';
import { gerarSegredoTotp, urlOtpauth } from '../backend/lib/totp';
import { validarSenha } from '../shared/senha';

const arg = (nome: string) => {
  const i = process.argv.indexOf(`--${nome}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

const main = async () => {
  const email = arg('email')?.trim().toLowerCase();
  const nome = arg('nome')?.trim() || 'Super Admin';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Informe --email válido.');
  let senha = process.env.SUPER_ADMIN_SENHA;
  if (!senha) {
    const rl = readline.createInterface({ input: stdin, output: stdout, terminal: true });
    senha = await rl.question('Senha do Super Admin (mín. 12): ');
    rl.close();
  }
  const erro = validarSenha(senha) ?? (senha.length < 12 ? 'O Super Admin precisa de senha com 12+ caracteres.' : null);
  if (erro) throw new Error(erro);
  const totpSecret = process.argv.includes('--totp') ? gerarSegredoTotp() : undefined;
  const senhaHash = await bcrypt.hash(senha, 12);
  const admin = await prismaSistema.superAdmin.upsert({
    where: { email },
    create: { email, nome, senhaHash, ...(totpSecret ? { totpSecret, totpAtivo: true } : {}) },
    update: { nome, senhaHash, ...(totpSecret ? { totpSecret, totpAtivo: true } : {}) },
  });
  console.log(`Super Admin pronto: ${admin.email}${admin.totpAtivo ? ' (2FA ligado)' : ''}.`);
  if (totpSecret) console.log(`Cadastre no app autenticador (uma vez):\n${urlOtpauth(totpSecret, email)}`);
};

main()
  .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => prismaSistema.$disconnect());
