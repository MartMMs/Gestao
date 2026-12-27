import { describe, expect, it, vi } from 'vitest';

// Sem Redis de verdade: o cliente nunca conecta, e o limite de tentativas cai no contador em memória
vi.mock('ioredis', () => ({ default: class { on() { return this; } } }));

const { MENSAGEM_RECUSA_NEUTRA, excedeLimiteFuturos, recusarPorExcesso, telefoneBloqueado, verificarTurnstile } = await import('./antiTroteService');
const { redisService } = await import('./redisService');

const respostaJson = (corpo: unknown, ok = true) => ({ ok, json: async () => corpo }) as Response;

describe('verificarTurnstile', () => {
  it('sem chave secreta fica desligado e aceita sem chamar a Cloudflare', async () => {
    const buscar = vi.fn();
    expect(await verificarTurnstile(undefined, '1.2.3.4', '', buscar)).toBe(true);
    expect(buscar).not.toHaveBeenCalled();
  });

  it('token válido passa e vai com segredo, token e IP', async () => {
    const buscar = vi.fn(async () => respostaJson({ success: true }));
    expect(await verificarTurnstile('tok', '1.2.3.4', 'segredo', buscar as unknown as typeof fetch)).toBe(true);
    const corpo = (buscar.mock.calls[0] as unknown as [string, RequestInit])[1].body as URLSearchParams;
    expect(Object.fromEntries(corpo)).toEqual({ secret: 'segredo', response: 'tok', remoteip: '1.2.3.4' });
  });

  it('token inválido, ausente ou resposta de erro recusam', async () => {
    const recusa = vi.fn(async () => respostaJson({ success: false, 'error-codes': ['invalid-input-response'] }));
    expect(await verificarTurnstile('tok', undefined, 'segredo', recusa as unknown as typeof fetch)).toBe(false);
    expect(await verificarTurnstile('', undefined, 'segredo', recusa as unknown as typeof fetch)).toBe(false);
    const erroHttp = vi.fn(async () => respostaJson({}, false));
    expect(await verificarTurnstile('tok', undefined, 'segredo', erroHttp as unknown as typeof fetch)).toBe(false);
  });

  it('falha de rede ou tempo esgotado recusa sem lançar, e a chamada leva um sinal de timeout', async () => {
    const timeout = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.signal).toBeInstanceOf(AbortSignal);
      throw new DOMException('The operation timed out.', 'TimeoutError');
    });
    expect(await verificarTurnstile('tok', undefined, 'segredo', timeout as unknown as typeof fetch)).toBe(false);
  });
});

describe('limite de tentativas', () => {
  it('estoura com 429 e Retry-After', () => {
    const res = { set: vi.fn(), status: vi.fn(), json: vi.fn() };
    res.set.mockReturnValue(res); res.status.mockReturnValue(res);
    recusarPorExcesso(res as never, 'Muitas tentativas.', 600);
    expect(res.set).toHaveBeenCalledWith('Retry-After', '600');
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith({ erro: 'Muitas tentativas.' });
  });

  it('sem Redis conta na memória: não lança e recusa depois do teto', async () => {
    const chave = `ratelimit:teste:${Math.random()}`;
    expect((await redisService.rateLimit(chave, 2, 60)).allowed).toBe(true);
    expect((await redisService.rateLimit(chave, 2, 60)).allowed).toBe(true);
    expect((await redisService.rateLimit(chave, 2, 60)).allowed).toBe(false);
  });
});

describe('teto de agendamentos futuros por telefone', () => {
  const dbCom = (quantos: number) => ({ agendamento: { count: vi.fn(async () => quantos) }, cliente: { count: vi.fn() } });

  it('conta só os futuros abertos (sem cancelados/concluídos/passados) de qualquer formato do telefone', async () => {
    const db = dbCom(1);
    const agora = new Date('2026-12-13T12:00:00Z');
    expect(await excedeLimiteFuturos(db as never, '11987654321', 2, agora)).toBe(false);
    const { where } = (db.agendamento.count.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0];
    expect(where.data).toEqual({ gt: agora });
    expect(where.OR).toEqual([{ status: 'scheduled' }, { status: null }]);
    expect(where.reservaPrincipalId).toBeNull();
    expect((where.cliente as { telefone: { in: string[] } }).telefone.in).toEqual(expect.arrayContaining(['11987654321', '(11) 98765-4321']));
  });

  it('no teto recusa; 0 desliga sem consultar', async () => {
    expect(await excedeLimiteFuturos(dbCom(2) as never, '11987654321', 2)).toBe(true);
    const db = dbCom(99);
    expect(await excedeLimiteFuturos(db as never, '11987654321', 0)).toBe(false);
    expect(db.agendamento.count).not.toHaveBeenCalled();
  });
});

describe('recusa pública', () => {
  it('teto e bloqueio usam uma só mensagem neutra, sem citar reservas, limite ou bloqueio', async () => {
    const fonte = (await import('node:fs')).readFileSync(new URL('./antiTroteService.ts', import.meta.url), 'utf8');
    expect(fonte).not.toMatch(/MENSAGEM_LIMITE/);
    expect(MENSAGEM_RECUSA_NEUTRA).toBe('Não foi possível concluir o agendamento online. Entre em contato pelo WhatsApp.');
    expect(MENSAGEM_RECUSA_NEUTRA).not.toMatch(/agendamentos? futuros?|já possui|limite|bloque/i);
  });
});

describe('bloqueio silencioso pelo telefone', () => {
  it('procura qualquer cadastro bloqueado com o telefone em qualquer formatação', async () => {
    const db = { cliente: { count: vi.fn(async () => 1) }, agendamento: { count: vi.fn() } };
    expect(await telefoneBloqueado(db as never, '11987654321')).toBe(true);
    const { where } = (db.cliente.count.mock.calls[0] as unknown as [{ where: { bloqueadoAutoatendimento: boolean; telefone: { in: string[] } } }])[0];
    expect(where.bloqueadoAutoatendimento).toBe(true);
    expect(where.telefone.in).toEqual(expect.arrayContaining(['11987654321', '(11) 98765-4321']));
    // O nome não entra na busca: trocar o nome digitado não escapa do bloqueio
    expect(where).not.toHaveProperty('nome');
  });

  it('sem telefone não consulta', async () => {
    const db = { cliente: { count: vi.fn() }, agendamento: { count: vi.fn() } };
    expect(await telefoneBloqueado(db as never, '')).toBe(false);
    expect(db.cliente.count).not.toHaveBeenCalled();
  });
});
