// WhatsApp por QR code (WhatsApp Web, via Baileys), só para os lembretes de 24h. Não é a API oficial: o número pode
// ser bloqueado se mandar muito. Por isso: no máximo LIMITE_POR_DIA mensagens, uma pausa aleatória entre elas, só
// para quem tem WhatsApp, e nada de responder ou ficar "online". Trocar pela API oficial = outro WhatsappProvider.
// shortcut: sessões em arquivo no servidor e uma instância só; com várias instâncias da API, só uma deve conectar.

import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import makeWASocket, { Browsers, DisconnectReason, decryptPollVote, fetchLatestBaileysVersion, getKeyAuthor, jidNormalizedUser, useMultiFileAuthState, type WASocket } from 'baileys';
import QRCode from 'qrcode';
import { normalizarTelefone } from '../../shared/validadores';
import { diaISODe as diaBR } from '../../shared/datasBR';
import type { WhatsappProvider } from './whatsapp';
import { redisService } from './redisService';
import { mascararTelefone } from '../lib/privacidade';
import { telefoneDoWhatsapp } from '../../shared/mensagemLembrete';
import { empresaAtual, naEmpresa } from '../lib/contexto';
import { EMPRESA_PADRAO_ID } from '../lib/tenant';

export const LIMITE_POR_DIA = 40;
const PAUSA_MIN_MS = 30_000;
const PAUSA_MAX_MS = 90_000;
const RAIZ_BACKEND = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA_BASE = process.env.WHATSAPP_QR_PASTA || path.join(RAIZ_BACKEND, 'storage', 'whatsapp');
const PASTA_LEGADA = path.join(RAIZ_BACKEND, '.whatsapp-sessao');

export type StatusWhatsappQr = 'desconectado' | 'iniciando' | 'aguardando_qr' | 'conectado';


/** Conta envios do dia (fuso de Brasília); zera sozinho na virada */
export const criarContadorDiario = (limite: number) => {
  let dia = '';
  let total = 0;
  const hoje = (agora: Date) => {
    if (diaBR(agora) !== dia) { dia = diaBR(agora); total = 0; }
    return total;
  };
  return {
    restantes: (agora = new Date()) => Math.max(0, limite - hoje(agora)),
    registrar: (agora = new Date()) => { hoje(agora); total += 1; },
  };
};

/** Pausa até o próximo envio: aleatória entre min e max desde o último (o primeiro sai na hora) */
export const esperaAteProximo = (ultimoEnvio: number | null, agora: number, sorteio = Math.random()) =>
  ultimoEnvio === null ? 0 : Math.max(0, ultimoEnvio + PAUSA_MIN_MS + sorteio * (PAUSA_MAX_MS - PAUSA_MIN_MS) - agora);

/** 11987654321 → 5511987654321@s.whatsapp.net */
export const jidDoTelefone = (telefone: string) => `55${normalizarTelefone(telefone)}@s.whatsapp.net`;

type MensagemBaileys = {
  key: { id?: string | null; remoteJid?: string | null; fromMe?: boolean | null; senderPn?: string | null; participant?: string | null };
  message?: {
    conversation?: string | null;
    extendedTextMessage?: { text?: string | null } | null;
    buttonsResponseMessage?: { selectedButtonId?: string | null } | null;
    templateButtonReplyMessage?: { selectedId?: string | null } | null;
    interactiveResponseMessage?: { nativeFlowResponseMessage?: { paramsJson?: string | null } | null } | null;
    pollUpdateMessage?: { pollCreationMessageKey?: { id?: string | null } | null; vote?: { encPayload?: Uint8Array | null; encIv?: Uint8Array | null } | null } | null;
  } | null;
};

/** Ids dos botões de resposta (se algum aparelho devolver clique de botão): viram a mesma resposta do texto */
const RESPOSTA_DO_BOTAO: Record<string, string> = { confirmar_sim: '1', confirmar_nao: '2' };

export type MensagemRecebida = {
  // Para onde responder (o mesmo chat)
  destino: string;
  // Número de verdade, se já veio na mensagem (chat normal ou senderPn); null = conta "@lid" sem número: buscar no mapa
  jid: string | null;
  lid: string | null;
  texto: string | null;
  enquete: { pollId: string; vote: { encPayload: Uint8Array; encIv: Uint8Array } } | null;
};

/**
 * O que chegou numa conversa individual de outra pessoa: texto, clique de botão ou voto da enquete. Contas novas do
 * WhatsApp chegam com o chat em "@lid"; o número vem em senderPn quando o WhatsApp manda (nem sempre manda)
 */
export const lerMensagemRecebida = (m: MensagemBaileys): MensagemRecebida | null => {
  const destino = m.key.remoteJid;
  if (!destino || m.key.fromMe) return null;
  const ehLid = destino.endsWith('@lid');
  if (!ehLid && !destino.endsWith('@s.whatsapp.net')) return null; // grupos, status, canais
  const jid = ehLid ? (m.key.senderPn?.endsWith('@s.whatsapp.net') ? m.key.senderPn : null) : destino;
  const msg = m.message;
  let botao = msg?.buttonsResponseMessage?.selectedButtonId ?? msg?.templateButtonReplyMessage?.selectedId ?? null;
  const params = msg?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
  if (!botao && params) {
    try { botao = (JSON.parse(params) as { id?: string }).id ?? null; } catch { /* clique ilegível: ignora */ }
  }
  const texto = (botao && RESPOSTA_DO_BOTAO[botao]) ?? msg?.conversation ?? msg?.extendedTextMessage?.text ?? null;
  const voto = msg?.pollUpdateMessage;
  const enquete = voto?.pollCreationMessageKey?.id && voto.vote?.encPayload && voto.vote.encIv
    ? { pollId: voto.pollCreationMessageKey.id, vote: { encPayload: voto.vote.encPayload, encIv: voto.vote.encIv } }
    : null;
  if (!texto && !enquete) return null;
  return { destino, jid, lid: ehLid ? destino : null, texto: texto || null, enquete };
};

/** Opção escolhida na enquete: os votos vêm como sha256 do texto da opção */
export const opcaoVotada = (selecionadas: Uint8Array[], opcoes: string[]): number | null => {
  for (const sel of selecionadas) {
    const hex = Buffer.from(sel).toString('hex');
    const i = opcoes.findIndex((o) => createHash('sha256').update(o).digest('hex') === hex);
    if (i >= 0) return i;
  }
  return null;
};

/** Código HTTP do erro de desconexão do Baileys (Boom.output.statusCode), sem confiar no formato */
export const codigoDesconexao = (erro: unknown): number | undefined => {
  const output = erro && typeof erro === 'object' ? (erro as { output?: unknown }).output : undefined;
  const codigo = output && typeof output === 'object' ? (output as { statusCode?: unknown }).statusCode : undefined;
  return typeof codigo === 'number' ? codigo : undefined;
};

export const MAX_TENTATIVAS_RECONEXAO = 6;
/** 5 s, 10 s, 20 s... até 2 min; null = desistir */
export const esperaReconexao = (tentativa: number) => (tentativa >= MAX_TENTATIVAS_RECONEXAO ? null : Math.min(120_000, 5000 * 2 ** tentativa));

const silencioso = {
  level: 'silent',
  child: () => silencioso,
  trace: () => {}, debug: () => {}, info: () => {}, warn: () => {}, error: () => {},
};

// Uma sessão por empresa (cada uma conecta o próprio número), arquivos em storage/whatsapp/<empresaId>.
type Sessao = {
  sock: WASocket | null; status: StatusWhatsappQr; qrImagem: string | null; numero: string | null;
  ultimoEnvio: number | null; tentativasReconexao: number; conectando: number | null; // geração que está conectando
  // Cada desconexão pedida aumenta: reconexão agendada ou conexão em andamento de antes dela é abandonada
  geracao: number; contador: ReturnType<typeof criarContadorDiario>;
};
const sessoes = new Map<string, Sessao>();
const sessao = (empresaId: string) => {
  let atual = sessoes.get(empresaId);
  if (!atual) {
    atual = { sock: null, status: 'desconectado', qrImagem: null, numero: null, ultimoEnvio: null, tentativasReconexao: 0, conectando: null, geracao: 0, contador: criarContadorDiario(LIMITE_POR_DIA) };
    sessoes.set(empresaId, atual);
  }
  return atual;
};
// A empresa padrão continua usando a pasta antiga se ela já tinha um número conectado (não pede QR de novo)
const pastaSessao = (empresaId: string) => (empresaId === EMPRESA_PADRAO_ID && existsSync(PASTA_LEGADA) && !process.env.WHATSAPP_QR_PASTA
  ? PASTA_LEGADA : path.join(PASTA_BASE, empresaId));
/** WHATSAPP_QR_PASTA de antes da multiempresa tinha os arquivos soltos na raiz: passam para a subpasta da empresa padrão */
export const adotarSessaoDaRaiz = async (base: string, empresaId: string) => {
  const destino = path.join(base, empresaId);
  if (!existsSync(path.join(base, 'creds.json')) || existsSync(path.join(destino, 'creds.json'))) return;
  await mkdir(destino, { recursive: true });
  // Só arquivos: as pastas são das outras empresas
  const arquivos = (await readdir(base, { withFileTypes: true })).filter((i) => i.isFile()).map((i) => i.name);
  // creds.json por último: se cair no meio, a próxima subida continua de onde parou
  for (const nome of [...arquivos.filter((n) => n !== 'creds.json'), 'creds.json']) await rename(path.join(base, nome), path.join(destino, nome));
};
const empresaDoContexto = () => {
  const id = empresaAtual();
  if (!id) throw new Error('WhatsApp sem empresa definida.');
  return id;
};
type RecebeMensagem = (jid: string, texto: string, responder: (texto: string) => Promise<void>) => Promise<void>;
let aoReceber: RecebeMensagem | null = null;
/** Quem trata as respostas dos clientes (o servidor liga na subida); roda no contexto da empresa da sessão */
export const aoReceberMensagemWhatsapp = (fn: RecebeMensagem) => { aoReceber = fn; };

/** Quantas empresas estão com o WhatsApp conectado neste processo */
export const sessoesWhatsappConectadas = () => [...sessoes.values()].filter((s) => s.status === 'conectado').length;

export const estadoWhatsappQr = (empresaId = empresaDoContexto()) => {
  const s = sessao(empresaId);
  return {
    status: s.status,
    qr: s.status === 'aguardando_qr' ? s.qrImagem : null,
    numero: s.numero,
    enviadosHoje: LIMITE_POR_DIA - s.contador.restantes(),
    limitePorDia: LIMITE_POR_DIA,
  };
};

const PRAZO_MAPA_SEGUNDOS = 3 * 86_400;
const chaveLid = (lid: string) => `wa-lid:${lid.split('@')[0].split(':')[0]}`;
const chaveEnquete = (id: string) => `wa-enquete:${id}`;
type EnqueteGuardada = { segredo: string; jid: string; opcoes: string[] };
const log = (texto: string) => console.log(`[WhatsApp Webhook] ${texto}`);
const ehOProprioNumero = (sock: WASocket | null, jid: string) => Boolean(sock?.user?.id) && jidNormalizedUser(sock!.user!.id) === jidNormalizedUser(jid);
const mascarar = (jid: string | null) => (jid ? mascararTelefone(telefoneDoWhatsapp(jid)) ?? '?' : 'desconhecido');
export const conectarWhatsappQr = async (empresaId = empresaDoContexto()): Promise<void> => {
  const s = sessao(empresaId);
  const pasta = pastaSessao(empresaId);
  // Dois cliques seguidos não podem abrir duas conexões no mesmo número
  const geracao = s.geracao;
  if (s.sock || s.conectando === geracao) return;
  s.conectando = geracao;
  s.status = 'iniciando';
  let auth: Awaited<ReturnType<typeof useMultiFileAuthState>>;
  let versao: Awaited<ReturnType<typeof fetchLatestBaileysVersion>>['version'] | undefined;
  try {
    await mkdir(pasta, { recursive: true });
    auth = await useMultiFileAuthState(pasta);
    // A versão do WhatsApp Web embutida na biblioteca envelhece e o servidor recusa sem mostrar QR
    versao = (await fetchLatestBaileysVersion().catch(() => null))?.version;
  } catch (erro) {
    s.status = 'desconectado';
    throw erro;
  } finally {
    if (s.conectando === geracao) s.conectando = null;
  }
  if (s.geracao !== geracao) return; // desconectada (suspensa, módulo desligado) enquanto conectava
  const { state, saveCreds } = auth;
  const atual = makeWASocket({
    auth: state,
    ...(versao ? { version: versao } : {}),
    logger: silencioso,
    browser: Browsers.ubuntu('Gestao'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  s.sock = atual;
  atual.ev.on('creds.update', saveCreds);
  // Ligado a cada socket novo: depois de reconectar, o socket novo recebe o mesmo tratamento
  atual.ev.on('messages.upsert', ({ messages, type }) => naEmpresa(empresaId, async () => {
    if (type !== 'notify' || !aoReceber) return;
    for (const m of messages) {
      const recebida = lerMensagemRecebida(m as MensagemBaileys);
      if (!recebida) {
        if (m.key.fromMe && (m.message?.conversation || m.message?.extendedTextMessage?.text) && m.key.remoteJid && ehOProprioNumero(s.sock, m.key.remoteJid)) {
          log('Resposta escrita no próprio número conectado (conversa "Você"): ignorada. O cliente precisa ser outro celular.');
        }
        continue;
      }
      try {
        // "@lid" sem número: usa o mapa gravado quando o lembrete foi enviado para esse contato
        const jid = recebida.jid ?? (recebida.lid ? await redisService.get(chaveLid(recebida.lid)) : null);
        let texto = recebida.texto;
        if (recebida.enquete) texto = await lerVoto(atual, m as MensagemBaileys, recebida.enquete, jid);
        log(`Mensagem recebida de ${mascarar(jid)}${recebida.lid ? ' (conta @lid)' : ''} | Texto extraído: ${texto ? JSON.stringify(texto.slice(0, 40)) : '(nenhum)'}`);
        if (!jid) { log('Sem número do remetente (conta @lid sem lembrete enviado por este servidor): ignorada.'); continue; }
        if (!texto) continue;
        await aoReceber(jid, texto, async (resposta) => {
          // Pausa curta de pessoa digitando antes de responder
          await new Promise((r) => setTimeout(r, 2000 + Math.random() * 3000));
          await s.sock?.sendMessage(recebida.destino, { text: resposta });
        });
      } catch (erro) {
        console.error('[WhatsApp Webhook] Falha ao tratar resposta:', erro instanceof Error ? erro.message : 'erro desconhecido');
      }
    }
  }));
  atual.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (s.sock !== atual) return; // socket antigo, já trocado
    if (qr) {
      const imagem = await QRCode.toDataURL(qr);
      if (s.sock !== atual) return; // desconectada enquanto a imagem era gerada
      s.qrImagem = imagem;
      s.status = 'aguardando_qr';
    }
    if (connection === 'open') {
      s.tentativasReconexao = 0;
      s.status = 'conectado';
      s.qrImagem = null;
      s.numero = atual.user?.id.split(':')[0].split('@')[0] ?? null;
      console.log(`[WHATSAPP] Conectado por QR code (empresa ${empresaId}).`);
    }
    if (connection === 'close') {
      s.sock = null;
      if (codigoDesconexao(lastDisconnect?.error) === DisconnectReason.loggedOut) {
        // Desconectado pelo celular: apaga a sessão para gerar um QR novo na próxima vez
        s.status = 'desconectado';
        s.numero = null;
        await rm(pasta, { recursive: true, force: true });
        console.log('[WHATSAPP] Sessão encerrada pelo celular.');
      } else {
        // Queda de rede ou reinício pedido pelo WhatsApp (comum logo após ler o QR): reconecta, esperando cada vez
        // mais; se o WhatsApp recusar sempre (ex.: versão antiga), desiste e a tela volta a oferecer o QR
        const espera = esperaReconexao(s.tentativasReconexao);
        s.tentativasReconexao += 1;
        if (espera === null) {
          s.status = 'desconectado';
          s.tentativasReconexao = 0;
          console.error('[WHATSAPP] Não foi possível reconectar; conecte de novo pela tela.');
          return;
        }
        s.status = 'iniciando';
        setTimeout(() => { if (s.geracao === geracao) void conectarWhatsappQr(empresaId).catch(() => { s.status = 'desconectado'; }); }, espera);
      }
    }
  });
};

// Baileys 6.7.23 não decodifica votos sozinho (o trecho dele está desligado): o segredo da enquete foi guardado no envio
export async function lerVoto(atual: Pick<WASocket, 'user'>, m: MensagemBaileys, enquete: NonNullable<MensagemRecebida['enquete']>, jid: string | null): Promise<string | null> {
  const bruto = await redisService.get(chaveEnquete(enquete.pollId));
  if (!bruto) { log(`Voto numa enquete desconhecida (${enquete.pollId}): ignorado.`); return null; }
  const guardada = JSON.parse(bruto) as EnqueteGuardada;
  const eu = [atual.user?.id, (atual.user as { lid?: string } | undefined)?.lid].filter(Boolean).map((j) => jidNormalizedUser(j!));
  // Quem vota pode estar identificado pelo número ou pelo @lid: tenta as combinações até a chave abrir
  const votantes = [...new Set([getKeyAuthor(m.key as never, eu[0]), m.key.senderPn, jid, guardada.jid].filter(Boolean) as string[])];
  for (const criador of eu) {
    for (const votante of votantes) {
      try {
        const voto = decryptPollVote(enquete.vote, { pollEncKey: Buffer.from(guardada.segredo, 'base64'), pollCreatorJid: criador, pollMsgId: enquete.pollId, voterJid: votante });
        const i = opcaoVotada(voto.selectedOptions ?? [], guardada.opcoes);
        return i === null ? null : String(i + 1);
      } catch { /* combinação errada: tenta a próxima */ }
    }
  }
  log('Não foi possível ler o voto da enquete.');
  return null;
}

/** apagarSessao=false: só derruba a conexão (empresa suspensa ou módulo desligado), o número volta ao reativar */
export const desconectarWhatsappQr = async (empresaId = empresaDoContexto(), apagarSessao = true) => {
  const s = sessao(empresaId);
  const atual = s.sock;
  s.geracao += 1;
  s.sock = null;
  s.status = 'desconectado';
  s.qrImagem = null;
  s.numero = null;
  if (apagarSessao) {
    await atual?.logout().catch(() => atual.end(undefined));
    await rm(pastaSessao(empresaId), { recursive: true, force: true });
  } else {
    atual?.end(undefined);
  }
};

/** Ao subir a API: reconecta as empresas ativas com módulo de WhatsApp que já tinham número conectado */
export const retomarWhatsappQr = async (empresaIds: string[]) => {
  if (process.env.WHATSAPP_QR_PASTA) {
    // Sem permissão na pasta antiga, só a empresa padrão relê o QR: as outras reconectam
    await adotarSessaoDaRaiz(PASTA_BASE, EMPRESA_PADRAO_ID).catch((erro) => console.error('[WHATSAPP] Sessão antiga não aproveitada:', erro instanceof Error ? erro.message : 'erro'));
  }
  for (const id of empresaIds) {
    const pasta = pastaSessao(id);
    if (!existsSync(pasta)) continue;
    const { state } = await useMultiFileAuthState(pasta);
    // "registered" só fica verdadeiro no pareamento por código; quem leu o QR tem o próprio número em "me"
    if (state.creds.me?.id) await conectarWhatsappQr(id).catch((erro) => console.error(`[WHATSAPP] Empresa ${id}: não foi possível retomar:`, erro instanceof Error ? erro.message : 'erro'));
  }
};

/** Provedor da empresa do contexto (as tarefas rodam empresa por empresa) */
export const whatsappQr: WhatsappProvider = {
  get ativo() { const id = empresaAtual(); return !!id && sessao(id).status === 'conectado'; },
  podeEnviar: () => { const id = empresaAtual(); return !!id && sessao(id).status === 'conectado' && sessao(id).contador.restantes() > 0; },
  recebeRespostas: true,
  enviar: async (telefone, mensagem) => {
    const s = sessao(empresaDoContexto());
    const espera = esperaAteProximo(s.ultimoEnvio, Date.now());
    if (espera > 0) await new Promise((r) => setTimeout(r, espera));
    if (!s.sock || s.status !== 'conectado') throw new Error('WhatsApp desconectado.');
    if (s.contador.restantes() <= 0) throw new Error('Limite diário de mensagens atingido.');
    // Mandar para número sem WhatsApp é um dos sinais que mais levam a bloqueio
    const existe = (await s.sock.onWhatsApp(jidDoTelefone(telefone)))?.[0];
    s.ultimoEnvio = Date.now();
    if (!existe?.exists) throw new Error('Número sem WhatsApp.');
    // Lembrete para o próprio número conectado: o WhatsApp guarda na conversa "Você", sem notificação, e a resposta
    // sai como mensagem do próprio número (ignorada). Para testar, o cliente precisa ser outro celular
    if (ehOProprioNumero(s.sock, existe.jid)) log(`Atenção: o cliente ${mascarar(existe.jid)} é o próprio número conectado no QR. A mensagem fica na conversa "Você" do WhatsApp e a resposta não é lida. Teste com outro celular.`);
    await s.sock.sendMessage(existe.jid, { text: mensagem });
    s.contador.registrar();
    if (typeof existe.lid === 'string' && existe.lid) await redisService.set(chaveLid(existe.lid), existe.jid, PRAZO_MAPA_SEGUNDOS);
  },
  // Enquete de 1 clique logo depois do lembrete (aparece em qualquer Android/iPhone, ao contrário de botões fora da API oficial)
  enviarEnquete: async (telefone, titulo, opcoes) => {
    const s = sessao(empresaDoContexto());
    if (!s.sock || s.status !== 'conectado') throw new Error('WhatsApp desconectado.');
    const jid = jidDoTelefone(telefone);
    const existe = (await s.sock.onWhatsApp(jid))?.[0];
    if (!existe?.exists) throw new Error('Número sem WhatsApp.');
    await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1500));
    const enviada = await s.sock.sendMessage(existe.jid, { poll: { name: titulo, values: opcoes, selectableCount: 1 } });
    const segredo = enviada?.message?.messageContextInfo?.messageSecret;
    if (!enviada?.key.id || !segredo) throw new Error('Enquete enviada sem chave para ler o voto.');
    const guardada: EnqueteGuardada = { segredo: Buffer.from(segredo).toString('base64'), jid: existe.jid, opcoes };
    await redisService.set(chaveEnquete(enviada.key.id), JSON.stringify(guardada), PRAZO_MAPA_SEGUNDOS);
    log(`Enquete de confirmação enviada para ${mascarar(existe.jid)}.`);
  },
};
