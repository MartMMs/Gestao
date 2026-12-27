import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../../../config/api', () => ({ getApiUrl: () => 'http://api' }));
vi.mock('../../../api', () => ({ cabecalhoCsrf: () => ({}), carregarTokenCsrf: async () => {} }));
const { identificarClienteTotem } = await import('./autoatendimentoService');

const resposta = (status: number, corpo: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(corpo), { status })));

describe('identificarClienteTotem', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('limite de consultas (429) não trava o totem: segue como cliente nova', async () => {
    resposta(429, { erro: 'Muitas consultas' });
    expect(await identificarClienteTotem('11987654321')).toEqual({ encontrado: false, limite: true });
  });

  it('outro erro continua avisando na tela', async () => {
    resposta(500, { erro: 'falhou' });
    await expect(identificarClienteTotem('11987654321')).rejects.toThrow('falhou');
  });
});
