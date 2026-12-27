// Rotas públicas da plataforma (página /kore) e o aceite dos Termos pelo proprietário. Só acrescenta: não passa
// pelas rotas da agenda nem do /master.
import { Router } from 'express';
import { prisma, prismaSistema } from '../db';
import { config } from '../env';
import { getUsuario, verificarToken } from '../auth';
import { HttpError, ipDoCliente, responderErro } from '../lib/http';
import { redisService } from '../services/redisService';
import { MENSAGEM_TURNSTILE, verificarTurnstile } from '../services/antiTroteService';
import { PLANOS_CATALOGO } from '../services/planoService';
import { DIAS_TRIAL, MENSAGEM_EMAIL_EM_USO, criarEmpresaTrial, lerTrial } from '../services/trialService';
import { SEGMENTOS } from '../../shared/segmento';
import { CONTATO_PRIVACIDADE_PADRAO, VERSAO_TERMOS } from '../../shared/documentosLegais';

const contatoPrivacidade = () => config.contatoPrivacidadeEmail || CONTATO_PRIVACIDADE_PADRAO;

/** /api/publico/... (sem login) */
export function createPublicoRouter() {
  const router = Router();

  // Planos, segmentos e contato de privacidade para a página /kore; a chave do Turnstile só quando a verificação está ligada
  router.get('/info', (_req, res) => {
    res.json({
      planos: PLANOS_CATALOGO, diasTrial: DIAS_TRIAL, contatoPrivacidade: contatoPrivacidade(), versaoTermos: VERSAO_TERMOS,
      segmentos: Object.fromEntries(Object.entries(SEGMENTOS).map(([codigo, s]) => [codigo, s.nome])),
      ...(config.turnstileSecretKey && config.turnstileSiteKey ? { turnstileSiteKey: config.turnstileSiteKey } : {}),
    });
  });

  router.post('/trial', async (req, res) => {
    try {
      // Mesmo cabeçalho exigido nas escritas com sessão: um formulário de outro site não consegue enviá-lo
      if (!req.get('X-Requested-With')) throw new HttpError(403, 'Requisição recusada. Recarregue a página.');
      // Teto de envios por IP antes de qualquer trabalho; erro de digitação gasta só este, folgado
      const envios = await redisService.rateLimit(`ratelimit:trial:envios:${ipDoCliente(req)}`, config.trialMaxPorIpHora * 10, 3600);
      if (!envios.allowed) return res.status(429).json({ erro: 'Muitas tentativas desta rede. Tente de novo em 1 hora.' });
      const dados = lerTrial(req.body);
      // O Turnstile chama a Cloudflare e o bcrypt gasta CPU: só com o formulário válido
      if (!(await verificarTurnstile(req.body?.turnstileToken, req.ip))) throw new HttpError(403, MENSAGEM_TURNSTILE, 'turnstile');
      // Poucas respostas "este e-mail já tem conta" por IP: senão a tela serviria para descobrir quem é cliente
      const chaveEmail = `ratelimit:trial:email:${ipDoCliente(req)}`;
      if (Number(await redisService.get(chaveEmail)) >= 5) return res.status(429).json({ erro: 'Muitas tentativas desta rede. Tente de novo em 1 hora.' });
      const chaveCriadas = `ratelimit:trial:${ipDoCliente(req)}`;
      const chaveDia = 'ratelimit:trial:dia';
      const criadas = await redisService.rateLimit(chaveCriadas, config.trialMaxPorIpHora, 3600);
      if (!criadas.allowed) return res.status(429).json({ erro: 'Muitos cadastros feitos desta rede. Tente de novo em 1 hora.' });
      // Teto da plataforma: trocar de IP não cria empresas sem fim
      const dia = await redisService.rateLimit(chaveDia, config.trialMaxPorDia, 86_400);
      if (!dia.allowed) {
        await redisService.devolverTentativa(chaveCriadas); // nenhuma conta saiu desta rede
        return res.status(429).json({ erro: 'Muitas contas novas hoje. Tente amanhã ou fale com o suporte.' });
      }
      const empresa = await criarEmpresaTrial(dados).catch(async (erro) => {
        // Nenhuma conta criada: devolve as cotas (o teto do dia é de todos)
        await Promise.all([redisService.devolverTentativa(chaveCriadas), redisService.devolverTentativa(chaveDia)]);
        const emailEmUso = (erro as { code?: string }).code === 'P2002' || (erro instanceof HttpError && erro.status === 409);
        if (emailEmUso) await redisService.rateLimit(chaveEmail, 5, 3600);
        throw erro;
      });
      console.log(`[TRIAL] Empresa criada pelo auto-cadastro: ${empresa.id} (${empresa.slug}).`);
      res.status(201).json({ slug: empresa.slug, trialAte: empresa.trialAte, email: dados.email });
    } catch (error) {
      // Dois envios iguais ao mesmo tempo: o índice único do e-mail (ou do link) recusa o segundo
      if ((error as { code?: string })?.code === 'P2002') return res.status(409).json({ erro: MENSAGEM_EMAIL_EM_USO });
      responderErro(res, error, 'Não foi possível criar a conta agora. Tente de novo.');
    }
  });

  return router;
}

/** /api/conta/termos: o proprietário que ainda não aceitou os Termos (empresas criadas antes do auto-trial) aceita no 1º acesso */
export function createContaRouter() {
  const router = Router();

  const empresaDoDono = async (usuarioId: string, empresaId: string) => {
    const dono = await prisma.colaborador.findUnique({ where: { id: usuarioId }, select: { proprietario: true } });
    if (!dono?.proprietario) return null;
    return prismaSistema.empresa.findUnique({ where: { id: empresaId }, select: { id: true, slug: true, status: true, trialAte: true, termosAceitosEm: true, termosVersao: true } });
  };

  router.get('/conta/termos', verificarToken, async (req, res) => {
    try {
      const u = getUsuario(req)!;
      const empresa = await empresaDoDono(u.id, u.empresaId);
      // proprietario/trial/slug: o cartão "Primeiros passos" do painel aparece só para o dono de uma conta em teste
      res.json({
        proprietario: Boolean(empresa), pendente: Boolean(empresa && !empresa.termosAceitosEm && !u.suporte), versao: VERSAO_TERMOS, contatoPrivacidade: contatoPrivacidade(),
        ...(empresa?.status === 'trial' ? { trialAte: empresa.trialAte, slug: empresa.slug } : {}),
      });
    } catch (error) {
      responderErro(res, error, 'Falha ao consultar os termos.');
    }
  });

  router.post('/conta/termos', verificarToken, async (req, res) => {
    try {
      const u = getUsuario(req)!;
      const empresa = await empresaDoDono(u.id, u.empresaId);
      // O aceite é prova: só vale dado pela própria pessoa, nunca pela sessão de suporte
      if (!empresa || u.suporte) throw new HttpError(403, 'Só o proprietário da empresa aceita os Termos.');
      // Só grava se ainda está vazio: o primeiro aceite é a prova e não é sobrescrito
      await prismaSistema.empresa.updateMany({ where: { id: empresa.id, termosAceitosEm: null }, data: { termosAceitosEm: new Date(), termosVersao: VERSAO_TERMOS } });
      res.json({ pendente: false });
    } catch (error) {
      responderErro(res, error, 'Falha ao registrar o aceite.');
    }
  });

  return router;
}
