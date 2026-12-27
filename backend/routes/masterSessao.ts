import crypto from 'node:crypto';
import type { NextFunction, Request, Response, Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prismaSistema } from '../db';
import { config } from '../env';
import { lerCookie } from '../lib/cookies';
import { HttpError, ipDoCliente, responderErro } from '../lib/http';
import { totpConfere } from '../lib/totp';
import { redisService } from '../services/redisService';

// Painel do Super Admin (/api/master): acima das empresas, com login e segredo próprios (nunca o JWT das empresas).
// Usa o cliente de sistema (BYPASSRLS): é o único lugar da API que enxerga todas as empresas.
const AUDIENCIA = 'kore-master';
// Hash válido (custo 12, como o do Super Admin): e-mail inexistente gasta o mesmo tempo que senha errada
const HASH_FICTICIO = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 12);
const VALIDADE = '8h';
export type ReqMaster = Request & { superAdminId?: string };
// Impressão das credenciais no token: trocar a senha ou o 2FA (scripts/criar-super-admin.ts) derruba as sessões abertas
const versaoCredenciais = (a: { senhaHash: string; totpAtivo: boolean; totpSecret: string | null }) =>
  crypto.createHash('sha256').update(`${a.senhaHash}|${a.totpAtivo}|${a.totpSecret ?? ''}`).digest('hex').slice(0, 16);
const chaveSessaoEncerrada = (jti: string) => `token:revogado:master:${jti}`;

const segredo = () => {
  if (!config.jwtMasterSecret) throw new HttpError(503, 'Painel do Super Admin não configurado (JWT_MASTER_SECRET).');
  return config.jwtMasterSecret;
};

const COOKIE_MASTER = 'kore_master';
// Só nas rotas do painel, sem ir para outros sites (strict)
const opcoesCookieMaster = (req: Request) =>
  ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' as const, path: req.baseUrl || '/api/master' });

export const verificarMaster = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Sessão só no cookie HttpOnly (o JS da página não lê). Escrita exige o cabeçalho X-Requested-With (outro site
    // não consegue mandá-lo sem passar pelo CORS)
    const token = lerCookie(req.headers.cookie, COOKIE_MASTER);
    if (token && req.method !== 'GET' && !req.get('x-requested-with')) return res.status(403).json({ erro: 'Requisição recusada.' });
    const dados = token ? jwt.verify(token, segredo(), { audience: AUDIENCIA, algorithms: ['HS256'] }) as { sub?: string; jti?: string; v?: string } : null;
    const admin = dados?.sub ? await prismaSistema.superAdmin.findUnique({ where: { id: dados.sub }, select: { id: true, senhaHash: true, totpAtivo: true, totpSecret: true } }) : null;
    if (!admin || !dados?.jti || dados.v !== versaoCredenciais(admin) || await redisService.get(chaveSessaoEncerrada(dados.jti))) return res.status(401).json({ erro: 'Sessão do painel expirada. Entre de novo.' });
    (req as ReqMaster).superAdminId = admin.id;
    next();
  } catch {
    res.status(401).json({ erro: 'Sessão do painel expirada. Entre de novo.' });
  }
};

/** POST /login e /sair do painel (antes de verificarMaster) */
export const registrarSessaoMaster = (router: Router) => {
  router.post('/login', async (req, res) => {
    try {
      const limite = await redisService.rateLimit(`ratelimit:login:master:${ipDoCliente(req)}`, 10, 15 * 60);
      if (!limite.allowed) return res.status(429).json({ erro: 'Muitas tentativas. Espere 15 minutos.' });
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const senha = typeof req.body?.senha === 'string' ? req.body.senha : '';
      const admin = email ? await prismaSistema.superAdmin.findUnique({ where: { email } }) : null;
      // Trocar de IP não zera os erros desta conta. Aparelho que já entrou não é barrado por tentativas de outros
      const chaveAparelho = admin ? `seguranca:master:aparelho:${admin.id}:${ipDoCliente(req)}` : null;
      if (admin && !await redisService.get(chaveAparelho!)) {
        const daConta = await redisService.rateLimit(`seguranca:master:conta:${admin.id}`, 30, 15 * 60);
        if (!daConta.allowed) return res.status(429).json({ erro: 'Muitas tentativas. Espere 15 minutos.' });
      }
      // Mesmo tempo e mesma resposta para e-mail inexistente e senha errada
      const confere = await bcrypt.compare(senha, admin?.senhaHash ?? HASH_FICTICIO);
      if (!admin || !confere) return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });
      if (admin.totpAtivo) {
        const codigo = typeof req.body?.codigo === 'string' ? req.body.codigo.trim() : '';
        if (!codigo) return res.status(401).json({ erro: 'Informe o código do autenticador.', code: 'TOTP_NECESSARIO' });
        // Quem chega aqui já tem a senha: poucos chutes do código, de qualquer IP
        const chaveCodigo = `seguranca:master:codigo:${admin.id}`;
        if (!(await redisService.rateLimit(chaveCodigo, 5, 15 * 60)).allowed) {
          console.warn(`[MASTER] Senha certa e código errado 5 vezes: Super Admin ${admin.id} bloqueado por 15 min. Troque a senha se não foi você.`);
          return res.status(429).json({ erro: 'Muitos códigos errados. Espere 15 minutos.' });
        }
        if (!admin.totpSecret || !totpConfere(admin.totpSecret, codigo)) return res.status(401).json({ erro: 'Código do autenticador incorreto.', code: 'TOTP_NECESSARIO' });
        // Cada código entra uma vez só (vale ~90 s com as janelas vizinhas: quem o viu não reaproveita)
        const primeiroUso = await redisService.acquireLock(`seguranca:master:totp:${admin.id}:${codigo}`, 120, '1');
        if (!primeiroUso) return res.status(401).json({ erro: 'Este código já foi usado. Espere o próximo.', code: 'TOTP_NECESSARIO' });
        await redisService.deleteKey(chaveCodigo);
      } else if (config.producao) {
        // Uma senha só não pode abrir todas as empresas
        return res.status(403).json({ erro: 'Ative a verificação em duas etapas antes de entrar: no servidor, rode scripts/criar-super-admin.ts com --totp.' });
      }
      await redisService.set(chaveAparelho!, '1', 30 * 86_400);
      await redisService.deleteKey(`ratelimit:login:master:${ipDoCliente(req)}`);
      const token = jwt.sign({ v: versaoCredenciais(admin) }, segredo(), { subject: admin.id, jwtid: crypto.randomUUID(), audience: AUDIENCIA, expiresIn: VALIDADE, algorithm: 'HS256' });
      console.log(`[MASTER] Login do Super Admin ${admin.id}.`);
      res.cookie(COOKIE_MASTER, token, { ...opcoesCookieMaster(req), maxAge: 8 * 3600 * 1000 });
      res.json({ nome: admin.nome });
    } catch (error) {
      responderErro(res, error, 'Falha no login do painel.');
    }
  });

  router.post('/sair', async (req, res) => {
    res.clearCookie(COOKIE_MASTER, opcoesCookieMaster(req));
    try {
      // Um cookie copiado também para de valer (guardado pelo tempo que ele ainda duraria)
      const token = lerCookie(req.headers.cookie, COOKIE_MASTER);
      const dados = token ? jwt.verify(token, segredo(), { audience: AUDIENCIA, algorithms: ['HS256'] }) as { jti?: string } : null;
      if (dados?.jti) await redisService.set(chaveSessaoEncerrada(dados.jti), '1', 8 * 3600);
    } catch { /* cookie vencido ou inválido: já não valia */ }
    res.status(204).end();
  });
};
