import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { criarRequestId } from './requestId';

const UUID = /^[0-9a-f]{8}$/; // id gerado: 8 caracteres hex (início de um UUID)
const semProxy = criarRequestId(false);
const comProxy = criarRequestId(true);
import { responderErro } from './http';

const resFalsa = () => {
  const res = Object.assign(new EventEmitter(), {
    locals: {} as Response['locals'], statusCode: 200, headersSent: false, headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; },
    status(c: number) { this.statusCode = c; return this; },
    json: vi.fn(function (this: unknown) { return this; }),
  });
  return res as unknown as Response & EventEmitter & { headers: Record<string, string>; json: ReturnType<typeof vi.fn> };
};
const req = (cabecalho?: string) => ({ method: 'POST', path: '/api/clientes', get: () => cabecalho } as unknown as Request);

describe('código da requisição', () => {
  it('gera um id, devolve no cabeçalho e loga 5xx com empresa e sem query', () => {
    const res = resFalsa();
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
    semProxy(req(), res, vi.fn() as NextFunction);
    const id = res.locals.requestId!;
    expect(id).toMatch(UUID);
    expect(res.headers['X-Request-Id']).toBe(id);
    res.locals.contexto = { empresaId: 'emp1' };
    res.statusCode = 500;
    res.emit('finish');
    expect(erro.mock.calls[0][0]).toMatch(new RegExp(`^\\[REQ ${id}\\] POST /api/clientes -> 500 em \\d+ ms \\(empresa emp1\\)$`));
    erro.mockRestore();
  });

  it('sem TRUST_PROXY ignora o X-Request-Id do cliente', () => {
    const res = resFalsa();
    semProxy(req('abc-12345678'), res, vi.fn() as NextFunction);
    expect(res.locals.requestId).toMatch(UUID);
  });

  it('com TRUST_PROXY aceita id válido do proxy', () => {
    const res = resFalsa();
    comProxy(req('a1b2c3d4e5f6.req_9-x'), res, vi.fn() as NextFunction);
    expect(res.locals.requestId).toBe('a1b2c3d4') // id do proxy encurtado para 8;
  });

  it('com TRUST_PROXY rejeita id malformado (CRLF, espaço, curto, longo) e gera um novo', () => {
    for (const ruim of ['abc12345\r\n[REQ falso]', 'abc 12345678', 'curto', 'x'.repeat(65)]) {
      const res = resFalsa();
      comProxy(req(ruim), res, vi.fn() as NextFunction);
      expect(res.locals.requestId).toMatch(UUID);
    }
  });

  it('erro 500 leva o código na mensagem e no campo ref, sem detalhes internos', () => {
    const res = resFalsa();
    res.locals.requestId = 'abcd1234';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    responderErro(res, new Error('senha=123 vazou'), 'Erro ao salvar');
    expect(res.statusCode).toBe(500);
    expect(res.json).toHaveBeenCalledWith({ erro: 'Erro ao salvar. Se continuar, informe ao suporte o código abcd1234.', ref: 'abcd1234' });
  });
});
