import { afterEach, describe, expect, it, vi } from 'vitest';

// O env.ts lê as variáveis ao ser carregado: cada caso importa uma cópia nova
const errosCom = async (variaveis: Record<string, string>) => {
  vi.resetModules();
  const completas = {
    NODE_ENV: 'production', CORS_ORIGINS: 'https://painel.x.com', REDIS_URL: 'redis://127.0.0.1:6379', JWT_MASTER_SECRET: 'm'.repeat(32),
    DATABASE_APP_URL: 'postgresql://kore_app:x@127.0.0.1/x', LOGIN_MAX_TENTATIVAS_IP: '', LOGIN_MAX_DESAFIOS_POR_MINUTO_IP: '',
    PAYMENT_GATEWAY_URL: '', WHATSAPP_WEBHOOK_URL: '', ...variaveis,
  };
  for (const [nome, valor] of Object.entries(completas)) vi.stubEnv(nome, valor);
  return (await import('../env')).validarConfigProducao();
};
afterEach(() => vi.unstubAllEnvs());

describe('o que a produção exige para subir', () => {
  it('completa, sobe; sem a conexão isolada ou sem o segredo do painel, recusa', async () => {
    expect(await errosCom({})).toEqual([]);
    expect((await errosCom({ DATABASE_APP_URL: '' })).join()).toMatch(/DATABASE_APP_URL/);
    expect((await errosCom({ JWT_MASTER_SECRET: 'curto' })).join()).toMatch(/JWT_MASTER_SECRET/);
  });
});
