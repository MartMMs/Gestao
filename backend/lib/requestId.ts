import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'crypto';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      /** Código da requisição (X-Request-Id): na mensagem do erro 500 e no log */
      requestId?: string;
      /** Contexto da empresa da requisição (o log do 'finish' roda fora do AsyncLocalStorage) */
      contexto?: { empresaId: string | null };
    }
  }
}

// Id do proxy (nginx $request_id) é reaproveitado para casar os dois logs; só caracteres seguros (vai ao log)
const ID_VALIDO = /^[a-zA-Z0-9._-]{8,64}$/;

/**
 * Código por requisição: cabeçalho X-Request-Id, mensagem do erro 500 e log, para achar a linha exata quando o
 * cliente relata uma falha. Loga só 5xx e lentas (>2 s) para não poluir; caminho sem query (LGPD)
 */
export const criarRequestId = (confiaNoProxy: boolean) => (req: Request, res: Response, next: NextFunction) => {
  // Sem proxy confiável (TRUST_PROXY) o cabeçalho veio do próprio cliente: ignorado, para ninguém forjar o id
  const recebido = confiaNoProxy ? req.get('x-request-id') : undefined;
  // 8 caracteres, curto para o cliente ditar ao suporte ("código 3f2a9c1b"); o do nginx ($request_id, 32) vira o
  // prefixo dele, que ainda acha a linha no access log com grep
  const id = (recebido && ID_VALIDO.test(recebido) ? recebido : randomUUID()).slice(0, 8);
  const inicio = Date.now();
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  res.on('finish', () => {
    const ms = Date.now() - inicio;
    if (res.statusCode < 500 && ms < 2000) return;
    const empresa = res.locals.contexto?.empresaId ?? '-';
    console[res.statusCode >= 500 ? 'error' : 'warn'](`[REQ ${id}] ${req.method} ${req.path} -> ${res.statusCode} em ${ms} ms (empresa ${empresa})`);
  });
  next();
};
