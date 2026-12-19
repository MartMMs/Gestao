import './lib/horaNosLogs';
import { config, validarConfigProducao } from './env';
import express, { Request, Response, NextFunction } from 'express';
import cors, { type CorsOptions } from 'cors';
import http from 'http';
import { randomUUID } from 'crypto';
import { execFileSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { Server } from 'socket.io';
import { createRouter } from './routes';
import { createAutoatendimentoRouter } from './routes/autoatendimentoRoutes';
import type { Prisma } from '@prisma/client';
import { erroDaRoleDaAplicacao, erroDaRoleDeSistema, prisma, prismaSistema } from './db';
import { contexto, definirEmpresa, naEmpresa } from './lib/contexto';
import { EMPRESA_PADRAO_ID, EMPRESA_PADRAO_SLUG } from './lib/tenant';
import { empresaPublicaPorSlug, slugValido } from './services/tenantService';
import { localizarParaServir } from './lib/uploads';
import { createMasterRouter } from './routes/masterRoutes';
import { createContaRouter, createPublicoRouter } from './routes/publicoRoutes';
import { getJwtSecret } from './auth';
import { configurarSocket, criarEventos } from './lib/eventos';
import { hostDaRequisicao, responderErro } from './lib/http';
import { redactSensitiveData } from '../shared/redact';
import { ESCOPOS } from '../shared/escopos';
import { whatsapp } from './services/communicationService';
import { aoReceberMensagemWhatsapp, retomarWhatsappQr, whatsappQr } from './services/whatsappQr';
import { criarJobLembretes, tratarMensagemRecebida } from './services/lembretesWhatsapp';
import { getEmpresaConfig } from './services/configService';
import { redisService } from './services/redisService';

// Falha cedo: sem segredo JWT forte qualquer um poderia forjar tokens
try {
  getJwtSecret();
  const errosConfig = validarConfigProducao();
  if (errosConfig.length > 0) throw new Error(errosConfig.join(' '));
  if (config.producao) {
    const erroRole = await erroDaRoleDaAplicacao() ?? await erroDaRoleDeSistema();
    if (erroRole) throw new Error(erroRole);
  }
} catch (error) {
  console.error(`🚨 ${(error as Error).message}`);
  process.exit(1);
}

const app = express();
const server = http.createServer(app);
// Conexão ociosa fica aberta mais que o padrão de 5 s do Node: cliente que reaproveita a conexão (navegador, proxy,
// Playwright) no instante em que o servidor a fecha recebia ECONNRESET. headersTimeout precisa ser maior que ele
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// CORS_ORIGINS="https://app.exemplo.com,http://192.168.0.10:3000" define as origens aceitas (obrigatório em produção).
// Sem a variável (só fora de produção), aceita a própria máquina (inclusive subdomínios de localhost, ex.:
// autoatendimento.localhost) e, na rede local, só o mesmo IP onde a API roda (o front servido por esta máquina
// e aberto nos totens, TVs e celulares). Outra máquina da rede não lê respostas com o cookie de quem está logado.
const origensPermitidas = config.corsOrigins;
const REDE_LOCAL = /^https?:\/\/((?:[a-z0-9-]+\.)?localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;
const PROPRIA_MAQUINA = /^((?:[a-z0-9-]+\.)?localhost|127\.\d+\.\d+\.\d+)$/;
const origemDaRedeAceita = (origem: string, hostDaApi: string | undefined) => {
  if (!REDE_LOCAL.test(origem)) return false;
  const hostDaOrigem = new URL(origem).hostname;
  return PROPRIA_MAQUINA.test(hostDaOrigem) || (Boolean(hostDaApi) && hostDaOrigem === hostDaApi);
};
const origemPermitida = (origem: string | undefined, hostDaApi?: string) => (origensPermitidas.length > 0
  ? Boolean(origem && origensPermitidas.includes(origem))
  : !origem || origemDaRedeAceita(origem, hostDaApi));
const corsOptions: CorsOptions = {
  origin: origensPermitidas.length > 0
    ? origensPermitidas
    // Só para o socket.io (o HTTP usa a regra do mesmo host, abaixo). Conexão sem sessão é pública (totem, TV);
    // com o cookie da sessão, a origem é conferida com origemPermitida em configurarSocket, que é a barreira real
    : (origem, callback) => callback(null, !origem || REDE_LOCAL.test(origem)),
  // Cookie de sessão nas chamadas do front (que fica em outra origem: porta ou subdomínio diferente)
  credentials: true,
};

const io = new Server(server, { cors: corsOptions });
configurarSocket(io, origemPermitida);
const eventos = criarEventos(io);

// Atrás de proxy reverso (nginx, etc.), use TRUST_PROXY=1 para o rate limit enxergar o IP real
if (config.trustProxy !== undefined) app.set('trust proxy', config.trustProxy);

// Cabeçalhos de segurança da API (só JSON: nada aqui deve ser embutido em iframe nem interpretado como página)
app.disable('x-powered-by');
// Código curto por requisição: vai no cabeçalho X-Request-Id, na mensagem de erro 500 e no log, para achar a linha
// exata quando o cliente relata uma falha. Loga só 5xx e lentas (>2 s) para não poluir; caminho sem query (LGPD)
app.use((req, res, next) => {
  const id = randomUUID().slice(0, 8);
  const inicio = Date.now();
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  res.on('finish', () => {
    const ms = Date.now() - inicio;
    if (res.statusCode < 500 && ms < 2000) return;
    const empresa = (res.locals.contexto as { empresaId: string | null } | undefined)?.empresaId ?? '-';
    console[res.statusCode >= 500 ? 'error' : 'warn'](`[REQ ${id}] ${req.method} ${req.path} -> ${res.statusCode} em ${ms} ms (empresa ${empresa})`);
  });
  next();
});
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  if (config.producao) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

app.use(cors((req, callback) => callback(null, {
  ...corsOptions,
  origin: origensPermitidas.length > 0
    ? origensPermitidas
    : origemPermitida(req.headers.origin, hostDaRequisicao(req.headers.host)),
})));
// Guarda o corpo bruto para validar a assinatura do webhook de pagamento
const lerJson = (limit: string) => express.json({
  limit,
  verify: (req, _res, buf) => {
    (req as Request & { rawBody?: Buffer }).rawBody = buf;
  },
});
const jsonPadrao = lerJson('100kb');
// A importação de clientes aceita até 500 linhas (~320 bytes cada no pior caso válido): limite próprio, o resto fica pequeno
// Montado antes do padrão: o express.json não lê de novo um corpo já lido
app.use('/api/clientes/importar', lerJson('400kb'));
app.use(jsonPadrao);

// Versão em execução: APP_VERSAO, ou backend/.versao gravado pelo deploy, ou o commit do git (desenvolvimento).
// O arquivo evita depender do git no servidor (usuário do systemd diferente do dono do repositório, sem .git)
const VERSAO = process.env.APP_VERSAO || (() => {
  try { return readFileSync(new URL('./.versao', import.meta.url), 'utf8').trim(); } catch { /* sem deploy ainda */ }
  try { return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); }
  catch { return 'desconhecida'; }
})();

// Saúde para o deploy e o monitoramento: API, banco e commit (nada de host ou erro). No host público o nginx dá 404
app.get(['/health', '/api/health'], async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', versao: VERSAO });
  } catch {
    res.status(503).json({ status: 'erro' });
  }
});

// Empresa da requisição (depois do corpo lido: o contexto acompanha só o que roda a partir daqui). Começa na padrão;
// a autenticação troca pela do usuário logado e o /api/autoatendimento/<slug>/... pela do link
app.use((_req, res, next) => {
  const store = { empresaId: EMPRESA_PADRAO_ID as string | null };
  res.locals.contexto = store; // o log de requisição lê a empresa final (o 'finish' roda fora deste contexto)
  contexto.run(store, next);
});
// Imagens da tela de login (capa e logo): nome gerado por nós, tipo pela extensão gravada, nunca interpretadas como página
app.get('/api/uploads/empresas/:empresaId/:arquivo', (req, res) => {
  const achado = localizarParaServir(req.params.empresaId, req.params.arquivo);
  if (!achado) return res.status(404).end();
  res.set({
    'Content-Type': achado.mime, 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'", 'Cache-Control': 'public, max-age=86400',
  });
  res.sendFile(achado.arquivo, (erro) => { if (erro && !res.headersSent) res.status(404).end(); });
});
app.use('/api/master', createMasterRouter(eventos));
// Página /kore (planos e teste grátis) e aceite dos Termos pelo proprietário
app.use('/api/publico', createPublicoRouter());
app.use('/api', createContaRouter());
// Totem: /api/autoatendimento/<slug>/... ou sem slug (empresa padrão). Empresa inexistente, suspensa ou sem o
// módulo de autoatendimento: 404 igual para todos (não revela se a empresa existe)
app.use('/api/autoatendimento', async (req, res, next) => {
  try {
    const primeiro = req.path.split('/')[1] ?? '';
    const temSlug = slugValido(primeiro);
    const empresa = await empresaPublicaPorSlug(temSlug ? primeiro : EMPRESA_PADRAO_SLUG);
    // O webhook do gateway não é do totem de uma empresa: segue sem slug na empresa padrão
    if (!empresa && !(req.path === '/webhook-pagamento')) return res.status(404).json({ erro: 'Página não encontrada.' });
    if (temSlug) req.url = req.url.slice(primeiro.length + 1) || '/';
    if (empresa) definirEmpresa(empresa.id);
    next();
  } catch (erro) {
    next(erro);
  }
});
app.use('/api', createRouter(eventos));
app.use('/api/autoatendimento', createAutoatendimentoRouter(eventos));

// Middleware Global de Tratamento de Erros (mesma tradução erro -> HTTP das rotas)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  responderErro(res, err, 'Ocorreu um erro interno no servidor.');
});

// Manutenção periódica da agenda (com várias instâncias, ative LIMPEZA_AGENDAMENTOS_DIAS em apenas uma):
// - reservas do totem sem confirmação de pagamento no prazo são canceladas e o horário volta para a grade;
// - agendamentos antigos que nunca foram concluídos viram "no_show" (o histórico é preservado).
const diasLimpeza = config.limpezaAgendamentosDias;
// Tarefas em segundo plano: uma passada por empresa ativa (cada uma no próprio contexto, com RLS)
const empresasAtivas = (filtro: Prisma.EmpresaWhereInput = {}) => prismaSistema.empresa
  .findMany({
    // Mesma regra do login: trial vencido conta como suspensa (sem lembretes nem manutenção)
    where: { OR: [{ status: 'ativa' }, { status: 'trial', OR: [{ trialAte: null }, { trialAte: { gt: new Date() } }] }], ...filtro },
    select: { id: true },
  })
  .then((lista) => lista.map((e) => e.id));
const emCadaEmpresa = (tarefa: () => Promise<void>, filtro?: Prisma.EmpresaWhereInput) => async () => {
  try {
    for (const id of await empresasAtivas(filtro)) await naEmpresa(id, tarefa);
  } catch (error) {
    console.error('🚨 Erro ao listar empresas para a tarefa:', redactSensitiveData(error));
  }
};
const manutencaoDaEmpresa = async () => {
  try {
    const expirados = await prisma.agendamento.updateMany({
      where: { statusPagamento: 'aguardando_pagamento', status: 'scheduled', lockExpiresAt: { lt: new Date() } },
      data: { status: 'cancelled', statusPagamento: 'expirado' },
    });

    let semConclusao = { count: 0 };
    if (Number.isFinite(diasLimpeza) && diasLimpeza > 0) {
      const dataLimite = new Date(Date.now() - diasLimpeza * 86_400_000);
      semConclusao = await prisma.agendamento.updateMany({
        where: { status: 'scheduled', data: { lt: dataLimite } },
        data: { status: 'no_show' },
      });
    }

    if (expirados.count + semConclusao.count > 0) {
      console.log(`🧹 [AGENDA] ${expirados.count} reserva(s) sem pagamento cancelada(s); ${semConclusao.count} agendamento(s) antigo(s) marcado(s) como não comparecimento.`);
      eventos.notificarMudanca(ESCOPOS.manutencao);
    }
  } catch (error) {
    console.error('🚨 Erro na manutenção da agenda:', redactSensitiveData(error));
  }
};
const manutencaoAgenda = emCadaEmpresa(manutencaoDaEmpresa);
setInterval(manutencaoAgenda, 5 * 60 * 1000);

// Lembrete de 24h por WhatsApp: pelo número conectado por QR code (aba Totem, Autoatendimento & WhatsApp do admin)
// ou, sem ele, pelo WHATSAPP_WEBHOOK_URL. Regras em services/lembretesWhatsapp.ts
// Uma rodada por empresa, em paralelo: os envios pelo QR esperam 30–90 s entre mensagens e uma empresa com muitos
// lembretes não pode atrasar as outras. Cada uma tem o próprio "rodando" (a anterior dela ainda enviando = pula)
const lembretesPorEmpresa = new Map<string, () => Promise<void>>();
const rodadaDeLembretes = async () => {
  try {
    await chavesAntigasAdotadas;
    const ids = await empresasAtivas({ moduloWhatsapp: true });
    await Promise.allSettled(ids.map(async (id, i) => {
      // Entradas espaçadas: todas consultando no mesmo instante esgotariam as conexões do banco
      await new Promise((r) => setTimeout(r, i * 200));
      if (!lembretesPorEmpresa.has(id)) lembretesPorEmpresa.set(id, criarJobLembretes(() => (whatsappQr.ativo ? whatsappQr : whatsapp)));
      return naEmpresa(id, lembretesPorEmpresa.get(id)!);
    }));
  } catch (error) {
    console.error('🚨 Erro ao listar empresas para os lembretes:', redactSensitiveData(error));
  }
};
setInterval(rodadaDeLembretes, 10 * 60 * 1000);
// Os lembretes esperam: com o Redis fora na subida, a primeira rodada reenviaria o que já foi
const adotarChavesAntigas = async (): Promise<void> => {
  try {
    const n = await redisService.adotarChavesAntigas(EMPRESA_PADRAO_ID, ['lembrete-24h:', 'wa-confirmacao:', 'wa-enquete:', 'wa-lid:']);
    if (n) console.log(`[REDIS] ${n} chave(s) do WhatsApp de antes da multiempresa passaram para a empresa padrão.`);
  } catch (erro) {
    if (!config.producao) return; // sem Redis em desenvolvimento, vale a memória local
    console.error('[REDIS] Chaves antigas do WhatsApp ainda não adotadas; nova tentativa em 30 s:', erro instanceof Error ? erro.message : 'erro desconhecido');
    await new Promise((r) => setTimeout(r, 30_000));
    return adotarChavesAntigas();
  }
};
const chavesAntigasAdotadas = adotarChavesAntigas();
// Primeira rodada 1 min depois de subir (tempo de o QR reconectar), sem esperar os primeiros 10 min
setTimeout(rodadaDeLembretes, 60 * 1000);
aoReceberMensagemWhatsapp(tratarMensagemRecebida(eventos));
void empresasAtivas({ moduloWhatsapp: true }).then(retomarWhatsappQr).catch((erro) => console.error('[WHATSAPP] Não foi possível retomar a sessão do QR code:', erro instanceof Error ? erro.message : 'erro desconhecido'));

// Porta definida no .env (padrão 3333)
const PORT = config.porta;
// Rede de segurança: uma promessa rejeitada sem tratamento (ex.: erro em middleware async, que o Express 4 não
// captura) é registrada em vez de derrubar a API para todo mundo
process.on('unhandledRejection', (motivo) => {
  console.error('[API] Promessa rejeitada sem tratamento:', redactSensitiveData(motivo));
});

// Só a própria máquina (o nginx ou o túnel ficam na frente). Em Docker precisa de 0.0.0.0 para o mapeamento de
// porta funcionar; HOST no .env vence os dois
const HOST = process.env.HOST || (existsSync('/.dockerenv') || existsSync('/run/.containerenv') ? '0.0.0.0' : '127.0.0.1');
server.listen(PORT, HOST, () => {
  console.log(`🚀 Servidor escutando em ${HOST}:${PORT}`);
});
