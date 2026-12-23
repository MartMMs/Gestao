import { describe, expect, it, vi } from 'vitest';
import { RESPOSTA_NAO, RESPOSTA_SAIR, RESPOSTA_SIM } from '../../shared/mensagemLembrete';

// Banco e Redis falsos: o teste passa pelo mesmo caminho do servidor (tratarMensagemRecebida)
const banco = vi.hoisted(() => ({
  updateMany: vi.fn(async (_args: unknown) => ({ count: 1 })),
  findUnique: vi.fn(async () => ({ data: new Date('2026-11-19T21:15:00Z'), colaboradorId: 'helena', cliente: { nome: 'Maria Cliente' } })),
}));
const redis = vi.hoisted(() => new Map<string, string>());
const clientes = vi.hoisted(() => ({ updateMany: vi.fn(async (_args: unknown) => ({ count: 1 })), queryRaw: vi.fn(async (..._args: unknown[]): Promise<unknown[]> => []) }));
vi.mock('../db', () => ({
  prisma: { $transaction: async (fn: (tx: unknown) => unknown) => fn({ agendamento: banco }), cliente: clientes, $queryRaw: clientes.queryRaw },
}));
vi.mock('./redisService', () => ({
  redisService: {
    get: async (k: string) => redis.get(k) ?? null,
    set: async (k: string, v: string) => { redis.set(k, v); },
    deleteKey: async (k: string) => { redis.delete(k); return 1; },
    acquireLock: async (k: string) => { if (redis.has(k)) return false; redis.set(k, '1'); return true; },
  },
}));
const { diasDeAniversarioHoje, enviarAniversarios, filtroMarcarAusencia, filtroOptOut, mensagemAniversario, telefonesDoCliente, tratarMensagemRecebida } = await import('./lembretesWhatsapp');

const eventosFalsos = () => ({ notificarMudanca: vi.fn(), avisarAusencia: vi.fn() });

describe('resposta ao lembrete pelo WhatsApp', () => {
  it('filtro: agendamento marcado, sem aviso anterior, cliente ativo, sem opt-out e com o telefone (com e sem o 9)', () => {
    const filtro = filtroMarcarAusencia('ag1', '62982345678');
    expect(filtro).toMatchObject({ id: 'ag1', status: 'scheduled', clienteAvisouAusenciaEm: null, cliente: { removidoEm: null, naoReceberWhatsapp: false } });
    expect((filtro.cliente as { telefone: { in: string[] } }).telefone.in).toEqual(expect.arrayContaining(['62982345678', '6282345678', '(62) 98234-5678', '(62) 8234-5678', '5562982345678']));
    expect(telefonesDoCliente('(62) 8234-5678')).toContain('62982345678');
  });

  it('"2" vindo do número sem o 9 (conta antiga ou @lid já resolvida): marca a ausência, avisa e responde', async () => {
    redis.set('wa-confirmacao:62982345678', 'ag-amanha'); // lembrete enviado com a pergunta 1/2
    const eventos = eventosFalsos();
    const responder = vi.fn(async () => {});
    await tratarMensagemRecebida(eventos as never)('556282345678@s.whatsapp.net', '2', responder);

    expect(banco.updateMany).toHaveBeenCalledTimes(1);
    const args = banco.updateMany.mock.calls[0][0] as { where: { id: string }; data: { clienteAvisouAusenciaEm: Date } };
    expect(args.where.id).toBe('ag-amanha');
    expect(args.data.clienteAvisouAusenciaEm).toBeInstanceOf(Date);
    // Aviso com o profissional do atendimento (as salas do socket mandam só para recepção, supervisão e ele, nunca admin: eventos.test.ts)
    expect(eventos.avisarAusencia).toHaveBeenCalledWith({ agendamentoId: 'ag-amanha', cliente: 'Maria Cliente', data: '19/11/2026', horario: '18:15', colaboradorId: 'helena' });
    expect(eventos.notificarMudanca).toHaveBeenCalled();
    expect(responder).toHaveBeenCalledWith(RESPOSTA_NAO);
    expect(redis.has('wa-confirmacao:62982345678')).toBe(false); // não vale duas vezes
  });

  it('"1" (ou o voto "Sim, confirmo"): não mexe na agenda e responde a confirmação', async () => {
    banco.updateMany.mockClear();
    redis.set('wa-confirmacao:62982345678', 'ag-amanha');
    const eventos = eventosFalsos();
    const responder = vi.fn(async () => {});
    await tratarMensagemRecebida(eventos as never)('5562982345678@s.whatsapp.net', '1', responder);
    expect(banco.updateMany).not.toHaveBeenCalled();
    expect(eventos.avisarAusencia).not.toHaveBeenCalled();
    expect(responder).toHaveBeenCalledWith(RESPOSTA_SIM);
  });

  it.each(['PARAR', 'parar', ' Sair ', 'S A I R'])('"%s" tira o cliente dos lembretes desta empresa e não mexe no agendamento', async (texto) => {
    clientes.updateMany.mockClear();
    banco.updateMany.mockClear();
    redis.set('wa-confirmacao:62982345678', 'ag1');
    const responder = vi.fn(async (_t: string) => undefined);
    await tratarMensagemRecebida(eventosFalsos() as never)('5562982345678@s.whatsapp.net', texto, responder);
    expect(clientes.updateMany).toHaveBeenCalledWith({ where: filtroOptOut('62982345678'), data: { naoReceberWhatsapp: true } });
    expect(filtroOptOut('62982345678')).toMatchObject({ removidoEm: null, naoReceberWhatsapp: false });
    expect(banco.updateMany).not.toHaveBeenCalled();
    expect(redis.has('wa-confirmacao:62982345678')).toBe(false);
    expect(responder).toHaveBeenCalledWith(RESPOSTA_SAIR);
  });

  it('"parar de vir" ou "não quero sair" não é opt-out', async () => {
    clientes.updateMany.mockClear();
    for (const texto of ['parar de vir', 'não quero sair']) await tratarMensagemRecebida(eventosFalsos() as never)('5562982345678@s.whatsapp.net', texto, vi.fn());
    expect(clientes.updateMany).not.toHaveBeenCalled();
  });
});

describe('aniversário do cliente', () => {
  it('usa o dia de Brasília (01h UTC de 20/12 ainda é 19/12)', () => {
    expect(diasDeAniversarioHoje(new Date('2026-12-20T01:00:00Z'))).toEqual(['12-19']);
  });
  it('29/02 comemora em 28/02 nos anos não bissextos', () => {
    expect(diasDeAniversarioHoje(new Date('2027-02-28T15:00:00Z'))).toEqual(['02-28', '02-29']);
    expect(diasDeAniversarioHoje(new Date('2028-02-28T15:00:00Z'))).toEqual(['02-28']);
  });
  it('mensagem usa só o primeiro nome e oferece SAIR', () => {
    expect(mensagemAniversario('  Maria da Silva', 'Spa Lua')).toMatch(/^Feliz aniversário, Maria! .*do Spa Lua .*SAIR/);
  });
});

describe('envio dos parabéns', () => {
  const ani = (id: string) => ({ id, nome: 'Maria Silva', telefone: '11987654321' });
  const provider = () => ({ ativo: true, enviar: vi.fn(async () => {}) });
  it('fora das 9h-20h de Brasília não envia nem consulta', async () => {
    expect(await enviarAniversarios(provider(), 'Spa', new Date('2026-12-19T10:00:00Z'))).toBe(0); // 07h BRT
    expect(clientes.queryRaw).not.toHaveBeenCalled();
  });
  it('envia uma vez por ano: a segunda rodada do dia não repete; filtro de opt-out e removidos vai na consulta', async () => {
    clientes.queryRaw.mockResolvedValue([ani('a1')]);
    const p = provider();
    const meioDia = new Date('2026-12-19T15:00:00Z');
    expect(await enviarAniversarios(p, 'Spa', meioDia)).toBe(1);
    expect(await enviarAniversarios(p, 'Spa', meioDia)).toBe(0);
    expect(p.enviar).toHaveBeenCalledTimes(1);
    expect(p.enviar).toHaveBeenCalledWith('11987654321', expect.stringMatching(/^Feliz aniversário, Maria!/));
    const sql = (clientes.queryRaw.mock.calls[0][0] as unknown as string[]).join('?');
    expect(sql).toMatch(/"removidoEm" IS NULL AND "naoReceberWhatsapp" = false/);
  });
  it('limite de 20 por rodada conta só os enviados: os já parabenizados não tomam a vaga', async () => {
    clientes.queryRaw.mockResolvedValue(Array.from({ length: 25 }, (_, i) => ani(`b${i}`)));
    const p = provider();
    const tarde = new Date('2026-12-19T18:00:00Z');
    expect(await enviarAniversarios(p, 'Spa', tarde)).toBe(20);
    expect(await enviarAniversarios(p, 'Spa', tarde)).toBe(5);
  });
});
