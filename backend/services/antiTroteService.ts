import type { Response } from 'express';
import type { Prisma } from '@prisma/client';
import { config } from '../env';
import { variantesTelefone } from '../../shared/validadores';

// Recusa sem dizer o motivo: no link público, "bloqueado" ou "já cadastrado" revelaria algo sobre o dono do telefone
export const MENSAGEM_RECUSA_NEUTRA = 'Não foi possível concluir o agendamento online. Entre em contato pelo WhatsApp.';
export const MENSAGEM_TURNSTILE = 'Não conseguimos confirmar que você não é um robô. Refaça a verificação e tente de novo.';

type Db = Pick<Prisma.TransactionClient, 'cliente' | 'agendamento'>;

// Qualquer cadastro com este telefone (em qualquer formato gravado) bloqueado: trocar o nome digitado não escapa
export const telefoneBloqueado = async (db: Db, telefone: string | null | undefined) =>
  !!telefone && (await db.cliente.count({ where: { bloqueadoAutoatendimento: true, telefone: { in: variantesTelefone(telefone) } } })) > 0;

// Reservas futuras ainda abertas deste telefone. Os ligados de casal/grupo não contam (a reserva é a principal)
export const agendamentosFuturosDoTelefone = (db: Db, telefone: string, agora = new Date()) =>
  db.agendamento.count({
    where: {
      data: { gt: agora },
      reservaPrincipalId: null,
      OR: [{ status: 'scheduled' }, { status: null }],
      cliente: { telefone: { in: variantesTelefone(telefone) } },
    },
  });

// 0 = sem limite
export const excedeLimiteFuturos = async (db: Db, telefone: string, limite: number, agora = new Date()) =>
  limite > 0 && (await agendamentosFuturosDoTelefone(db, telefone, agora)) >= limite;

// 429 com Retry-After. shortcut: manda a janela inteira, não o que falta dela; trocar pelo TTL da chave se incomodar
export const recusarPorExcesso = (res: Response, mensagem: string, janelaSegundos: number) =>
  res.set('Retry-After', String(janelaSegundos)).status(429).json({ erro: mensagem });

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// Sem chave secreta: desligado (true). Falha de rede ou demora acima de 5 s recusa: o desafio é a proteção anti-robô
export const verificarTurnstile = async (token: unknown, ip: string | undefined, secret = config.turnstileSecretKey, buscar: typeof fetch = fetch) => {
  if (!secret) return true;
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  try {
    const corpo = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
    const resposta = await buscar(SITEVERIFY, { method: 'POST', body: corpo, signal: AbortSignal.timeout(5000) });
    if (!resposta.ok) return false;
    return ((await resposta.json()) as { success?: unknown }).success === true;
  } catch (erro) {
    console.warn('[TURNSTILE] Verificação indisponível:', erro instanceof Error ? erro.name : 'erro desconhecido');
    return false;
  }
};
