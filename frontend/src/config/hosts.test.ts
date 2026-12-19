import { afterEach, describe, expect, it, vi } from 'vitest';

// O módulo lê as variáveis do Vite ao ser carregado: cada teste importa uma cópia nova
const carregar = async () => {
  vi.resetModules();
  return import('./hosts');
};

afterEach(() => vi.unstubAllEnvs());

describe('isAutoatendimentoHost', () => {
  it('reconhece o subdomínio padrão', async () => {
    const { isAutoatendimentoHost } = await carregar();
    expect(isAutoatendimentoHost('autoatendimento.spa.com.br')).toBe(true);
    expect(isAutoatendimentoHost('AUTOATENDIMENTO.spa.com.br')).toBe(true);
  });

  it('não confunde o portal da equipe com o totem', async () => {
    const { isAutoatendimentoHost } = await carregar();
    expect(isAutoatendimentoHost('app.spa.com.br')).toBe(false);
    expect(isAutoatendimentoHost('localhost')).toBe(false);
    expect(isAutoatendimentoHost('meuautoatendimento.spa.com.br')).toBe(false);
    expect(isAutoatendimentoHost('')).toBe(false);
  });

  it('com host configurado, aceita só ele', async () => {
    vi.stubEnv('VITE_AUTOATENDIMENTO_HOST', 'totem.spa.com.br');
    const { isAutoatendimentoHost } = await carregar();
    expect(isAutoatendimentoHost('totem.spa.com.br')).toBe(true);
    expect(isAutoatendimentoHost('autoatendimento.spa.com.br')).toBe(false);
  });
});

describe('isAutoatendimentoHost com lista', () => {
  it('aceita vários hosts separados por vírgula', async () => {
    vi.stubEnv('VITE_AUTOATENDIMENTO_HOST', 'totem.spa.com.br, WWW.totem.spa.com.br');
    const { isAutoatendimentoHost } = await carregar();
    expect(isAutoatendimentoHost('www.totem.spa.com.br')).toBe(true);
    expect(isAutoatendimentoHost('totem.spa.com.br')).toBe(true);
    expect(isAutoatendimentoHost('app.spa.com.br')).toBe(false);
  });
});

describe('getAutoatendimentoUrl', () => {
  it('sem configuração, abre o totem no próprio portal', async () => {
    vi.stubEnv('VITE_AUTOATENDIMENTO_URL', '');
    const { getAutoatendimentoUrl } = await carregar();
    expect(getAutoatendimentoUrl()).toBeNull();
  });

  it('recusa esquemas que não sejam http(s)', async () => {
    vi.stubEnv('VITE_AUTOATENDIMENTO_URL', 'javascript:alert(1)');
    const { getAutoatendimentoUrl } = await carregar();
    expect(getAutoatendimentoUrl()).toBeNull();
  });

  it('aceita uma URL https', async () => {
    vi.stubEnv('VITE_AUTOATENDIMENTO_URL', 'https://autoatendimento.spa.com.br');
    const { getAutoatendimentoUrl } = await carregar();
    expect(getAutoatendimentoUrl()).toBe('https://autoatendimento.spa.com.br/');
  });
});

describe('isTvHost', () => {
  it('reconhece tv. por padrão e não confunde com o portal', async () => {
    const { isTvHost } = await carregar();
    expect(isTvHost('tv.spa.com.br')).toBe(true);
    expect(isTvHost('app.spa.com.br')).toBe(false);
    expect(isTvHost('tvspa.com.br')).toBe(false);
  });

  it('com host configurado, aceita só ele', async () => {
    vi.stubEnv('VITE_TV_HOST', 'painel.spa.com.br');
    const { isTvHost } = await carregar();
    expect(isTvHost('painel.spa.com.br')).toBe(true);
    expect(isTvHost('tv.spa.com.br')).toBe(false);
  });
});

describe('noCaminho', () => {
  it('em produção só vale com VITE_ATALHO_CAMINHOS=1 (mesma origem do portal, sem isolamento de sessão)', async () => {
    vi.stubEnv('DEV', false);
    expect((await carregar()).noCaminho('/totem', '/totem')).toBe(false);
    vi.stubEnv('VITE_ATALHO_CAMINHOS', '1');
    expect((await carregar()).noCaminho('/totem', '/totem')).toBe(true);
  });
  it('casa o caminho exato e subcaminhos, não prefixos soltos', async () => {
    const { noCaminho } = await carregar();
    expect(noCaminho('/totem', '/totem')).toBe(true);
    expect(noCaminho('/totem', '/totem/')).toBe(true);
    expect(noCaminho('/totem', '/totemx')).toBe(false);
    expect(noCaminho('/painel', '/')).toBe(false);
  });
});

describe('slugDaUrl', () => {
  it('corrige maiúscula e acento, e aceita a barra no fim', async () => {
    const { slugDaUrl } = await carregar();
    expect(slugDaUrl('/Clinica-Bela/')).toBe('clinica-bela');
    expect(slugDaUrl('/cl%C3%ADnica-bela')).toBe('clinica-bela');
    expect(slugDaUrl('/totem/Spa')).toBe('spa');
  });

  it('só o link vazio é a empresa padrão; nome impossível ou reservado nunca cai nela', async () => {
    const { slugDaUrl } = await carregar();
    expect(slugDaUrl('/')).toBeNull();
    expect(slugDaUrl('/totem')).toBeNull();
    for (const ruim of ['/clinica_bela', '/login', '/%', '/a b']) expect(slugDaUrl(ruim), ruim).toBe('-');
  });
});

describe('linkDeAgendamento', () => {
  it('empresa padrão sem slug; as outras com /<slug> (QR da TV, login e /master usam o mesmo link)', async () => {
    vi.stubEnv('VITE_AUTOATENDIMENTO_URL', 'https://agendar.kore.com.br/');
    const { linkDeAgendamento } = await carregar();
    expect(linkDeAgendamento()).toBe('https://agendar.kore.com.br/');
    expect(linkDeAgendamento('spa-x')).toBe('https://agendar.kore.com.br/spa-x');
    expect(linkDeAgendamento('padrao')).toBe('https://agendar.kore.com.br/');
  });
});
