import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { slugValido } from '../../shared/slug';
import { mensagemSuspensa } from './tenantService';

describe('slug da empresa', () => {
  it('nenhuma rota do totem vira slug (senão a URL é cortada e a rota some)', () => {
    const rotas = readFileSync(new URL('../routes/autoatendimentoRoutes.ts', import.meta.url), 'utf8');
    const segmentos = [...rotas.matchAll(/router\.(?:get|post|put|patch|delete)\('\/([a-z0-9-]+)/g)].map((m) => m[1]);
    expect(segmentos.length).toBeGreaterThan(5);
    expect(segmentos.filter(slugValido)).toEqual([]);
  });

  it('aceita link comum e recusa reservado ou fora do formato', () => {
    expect(slugValido('studio-bela')).toBe(true);
    for (const s of ['login', 'webhook-pagamento', 'Studio', '-a', '']) expect(slugValido(s)).toBe(false);
  });

  it('nenhum caminho que o nginx barra no host agendar. vira link de empresa', () => {
    const conf = readFileSync(new URL('../../docs/nginx-vps-tunnel.conf.example', import.meta.url), 'utf8');
    const barrados = conf.match(/location ~\* \^\/\(([a-z|]+)\)/)![1].split('|');
    expect(barrados).toContain('equipe');
    expect(barrados.filter(slugValido)).toEqual([]);
  });
});

describe('empresa sem acesso', () => {
  it('teste vencido e suspensão têm mensagens próprias', () => {
    expect(mensagemSuspensa({ status: 'trial' })).toMatch(/teste grátis .* terminou/);
    expect(mensagemSuspensa({ status: 'suspensa' })).toMatch(/está suspenso/);
  });
});
