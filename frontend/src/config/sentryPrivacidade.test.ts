import { describe, expect, it } from 'vitest';
import type { ErrorEvent } from '@sentry/react';
import { sanitizarEvento, sanitizarTrilha } from './sentryPrivacidade';

const NOME = 'Maria Aparecida Silva';
const evento = (frames: Array<{ filename?: string; in_app?: boolean; function?: string; lineno?: number }>): ErrorEvent => ({
  type: undefined,
  message: `Falha com ${NOME}`,
  exception: { values: [{ type: 'TypeError', value: `Erro ao salvar ${NOME}`, stacktrace: { frames } }] },
  request: { url: 'https://painel.x/clientes?q=Maria', headers: { Referer: 'https://painel.x/clientes?q=Maria' } },
});

describe('Sentry sem nome de cliente (LGPD)', () => {
  it('troca a mensagem do erro por tipo + componente do topo do stack e mantém o stack', () => {
    const frames = [
      { filename: 'https://painel.x/assets/vendor-react-Ab12Cd34.js', in_app: false, function: 'commit', lineno: 1 },
      { filename: 'https://painel.x/assets/SupervisorClientesTab-B3x9Kq7z.js', in_app: true, function: 'salvar', lineno: 42 },
    ];
    const saida = sanitizarEvento(evento(frames));
    expect(JSON.stringify(saida)).not.toMatch(/Maria|Aparecida|Silva/);
    expect(saida.exception!.values![0].value).toBe('TypeError em SupervisorClientesTab');
    expect(saida.exception!.values![0].stacktrace!.frames).toHaveLength(2);
    expect(saida.exception!.values![0].stacktrace!.frames![1]).toMatchObject({ function: 'salvar', lineno: 42 });
    expect(saida.message).toBe('Mensagem sanitizada');
    expect(saida.request!.url).toBe('https://painel.x/clientes');
    expect(saida.request!.headers).toBeUndefined();
  });

  it('sem frame do app identificável fica só o tipo', () => {
    expect(sanitizarEvento(evento([])).exception!.values![0].value).toBe('TypeError');
  });

  it('trilhas: console some, clique perde o texto, navegação perde a query', () => {
    expect(sanitizarTrilha({ category: 'console', message: `cliente ${NOME}` })).toBeNull();
    const clique = sanitizarTrilha({ category: 'ui.click', message: `button[title="${NOME}"]`, data: { texto: NOME } });
    expect(JSON.stringify(clique)).not.toMatch(/Maria/);
    expect(sanitizarTrilha({ category: 'navigation', data: { from: '/a?q=Maria', to: '/b?nome=Maria' } })!.data).toEqual({ from: '/a', to: '/b' });
  });
});
