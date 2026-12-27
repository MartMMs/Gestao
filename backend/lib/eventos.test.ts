import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io as conectar, type Socket } from 'socket.io-client';
import { EVENTO_CLIENTE_AUSENTE, type AvisoAusencia } from '../../shared/eventosSocket';

// Sessão falsa: o "token" é o id do usuário; o papel vem desta tabela (no real, do banco)
const PAPEIS: Record<string, string> = { recepcao: 'receptionist', supervisora: 'supervisor', admin: 'admin', helena: 'collaborator', ana: 'collaborator', recepcaoB: 'receptionist' };
// Empresa de cada conta (no real, do banco): recepcaoB é de outra empresa
const EMPRESA = (token: string) => (token.endsWith('B') ? 'empresa-b' : 'empresa-a');
vi.mock('../auth', () => ({
  validarSessao: async (token: string) => (PAPEIS[token] ? { id: token, papel: PAPEIS[token], trocarSenha: false, empresaId: EMPRESA(token), empresaSuspensa: false } : null),
  dadosDoToken: () => null,
}));
// Totem sem login: o slug "b" é da empresa B; sem slug, a padrão (aqui, a A)
vi.mock('../services/tenantService', () => ({
  empresaPublicaPorSlug: async (slug: string) => ({ id: slug === 'b' ? 'empresa-b' : 'empresa-a' }),
}));
const { configurarSocket, criarEventos } = await import('./eventos');
const { COOKIE_SESSAO } = await import('./cookies');
const { naEmpresa } = await import('./contexto');

let fechar: (() => Promise<void>) | null = null;
afterEach(async () => { await fechar?.(); fechar = null; });

const montar = async () => {
  const http = createServer();
  const io = new Server(http);
  configurarSocket(io, (origem) => origem === 'https://painel.x.com'); // como em produção: só a origem cadastrada
  await new Promise<void>((ok) => http.listen(0, ok));
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const clientes: Socket[] = [];
  const entrar = async (token?: string, slug?: string) => {
    const s = conectar(url, { auth: token ? { token } : slug ? { slug } : {}, transports: ['websocket'], forceNew: true });
    clientes.push(s);
    await new Promise<void>((ok) => s.on('connect', () => ok()));
    const recebidos: unknown[] = [];
    s.on(EVENTO_CLIENTE_AUSENTE, (a: AvisoAusencia) => recebidos.push(a));
    s.on('db_updated', (p: unknown) => recebidos.push(p));
    s.on('empresa:config_atualizada', (p: unknown) => recebidos.push(p));
    return recebidos;
  };
  fechar = async () => { clientes.forEach((c) => c.disconnect()); await new Promise((ok) => io.close(() => ok(null))); };
  return { eventos: criarEventos(io), entrar, url, clientes };
};

const aviso = (colaboradorId: string): AvisoAusencia => ({ agendamentoId: 'ag1', cliente: 'Maria', data: '11/12', horario: '10:30', colaboradorId });
const esperar = () => new Promise((ok) => setTimeout(ok, 150));

describe('aviso de cliente ausente (socket)', () => {
  it('chega à recepção, à supervisão e ao profissional do atendimento; nunca ao admin, a outro profissional ou a quem não logou', async () => {
    const { eventos, entrar } = await montar();
    const [recepcao, supervisora, admin, helena, ana, totem] = await Promise.all(['recepcao', 'supervisora', 'admin', 'helena', 'ana', undefined].map((t) => entrar(t)));
    await naEmpresa('empresa-a', async () => eventos.avisarAusencia(aviso('helena')));
    await esperar();
    expect(recepcao).toHaveLength(1);
    expect(supervisora).toHaveLength(1);
    expect(helena).toHaveLength(1);
    expect(admin).toHaveLength(0);
    expect(ana).toHaveLength(0);
    expect(totem).toHaveLength(0);
  });

  it('admin que é o próprio profissional do agendamento também não recebe', async () => {
    const { eventos, entrar } = await montar();
    const admin = await entrar('admin');
    await naEmpresa('empresa-a', async () => eventos.avisarAusencia(aviso('admin')));
    await esperar();
    expect(admin).toHaveLength(0);
  });

  it('quem muda de papel entra nas salas do papel novo depois de reconectar (supervisora promovida a admin deixa de receber)', async () => {
    const { eventos, entrar } = await montar();
    PAPEIS.supervisora = 'admin';
    try {
      const promovida = await entrar('supervisora');
      await naEmpresa('empresa-a', async () => eventos.avisarAusencia(aviso('helena')));
      await esperar();
      expect(promovida).toHaveLength(0);
    } finally {
      PAPEIS.supervisora = 'supervisor';
    }
  });
});

describe('isolamento entre empresas (socket)', () => {
  it('eventos da empresa A não chegam à equipe nem ao totem da B; sem empresa no contexto nada sai', async () => {
    const { eventos, entrar } = await montar();
    const [recepcaoA, recepcaoB, totemA, totemB] = await Promise.all([entrar('recepcao'), entrar('recepcaoB'), entrar(undefined), entrar(undefined, 'b')]);
    await naEmpresa('empresa-a', async () => {
      eventos.notificarMudanca(['appointments']);
      eventos.emitirConfigEmpresa({ nomeEmpresa: 'A' });
    });
    eventos.notificarMudanca();
    await esperar();
    expect(recepcaoA.length).toBeGreaterThanOrEqual(2);
    expect(totemA.length).toBeGreaterThanOrEqual(1);
    expect(recepcaoB).toHaveLength(0);
    expect(totemB).toHaveLength(0);
  });
});

describe('sessão por cookie (socket)', () => {
  // [como conecta, cabeçalhos do navegador, entra como equipe?]
  const casos: [string, 'polling' | 'websocket', Record<string, string>, boolean][] = [
    ['produção: site e API no mesmo endereço, sem Origin no polling', 'polling', { 'sec-fetch-site': 'same-origin' }, true],
    ['origem cadastrada', 'websocket', { origin: 'https://painel.x.com' }, true],
    ['outro site pelo WebSocket', 'websocket', { origin: 'https://mau.com' }, false],
    ['outro site pelo polling', 'polling', { 'sec-fetch-site': 'cross-site' }, false],
    ['WebSocket sem Origin (não é navegador)', 'websocket', {}, false],
  ];
  it.each(casos)('%s', async (_nome, transporte, cabecalhos, equipe) => {
    const { eventos, url, clientes } = await montar();
    const s = conectar(url, { transports: [transporte], forceNew: true, extraHeaders: { cookie: `${COOKIE_SESSAO}=recepcao`, ...cabecalhos } });
    clientes.push(s);
    const recebidos: unknown[] = [];
    s.on(EVENTO_CLIENTE_AUSENTE, (a: unknown) => recebidos.push(a));
    await new Promise<void>((ok) => s.on('connect', () => ok()));
    await naEmpresa('empresa-a', async () => eventos.avisarAusencia(aviso('helena')));
    await esperar();
    expect(recebidos).toHaveLength(equipe ? 1 : 0);
  });
});
