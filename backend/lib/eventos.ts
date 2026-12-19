import { Server } from 'socket.io';
import { dadosDoToken, validarSessao } from '../auth';
import { COOKIE_SESSAO, lerCookie } from './cookies';
import { hostDaRequisicao } from './http';
import { ESCOPOS_PUBLICOS, type EscopoMudanca } from '../../shared/escopos';
import { EVENTO_CLIENTE_AUSENTE, type AvisoAusencia } from '../../shared/eventosSocket';
import { empresaAtual } from './contexto';
import { EMPRESA_PADRAO_SLUG } from './tenant';
import { empresaPublicaPorSlug } from '../services/tenantService';

// Sala dos dispositivos logados (equipe). Totens e TVs conectam sem token e só recebem avisos públicos.
// Toda sala é de uma empresa: nenhum evento sai para outra (nem para o totem/TV de outra)
const salaEmpresa = (empresaId: string) => `empresa:${empresaId}`;
const salaEquipe = (empresaId: string) => `empresa:${empresaId}:equipe`;
const salaPublica = (empresaId: string) => `empresa:${empresaId}:publico`;
const salaUsuario = (usuarioId: string) => `usuario:${usuarioId}`;
const salaSessao = (jti: string) => `sessao:${jti}`;
const salaPapel = (empresaId: string, papel: string) => `empresa:${empresaId}:papel:${papel}`;

/**
 * Autentica as conexões do socket. Token é opcional (o totem é público), mas se for enviado precisa ser válido.
 * Conexões autenticadas entram na sala da equipe.
 */
export const configurarSocket = (io: Server, origemPermitida: (origem: string | undefined, hostDaApi?: string) => boolean) => {
  io.use(async (socket, next) => {
    // Token explícito (scripts) ou o cookie HttpOnly da sessão do navegador. O CORS não vale para WebSocket:
    // com cookie, a origem é conferida aqui (senão outro site abriria um socket com a sessão de quem o visita)
    const tokenExplicito = socket.handshake.auth?.token;
    const tokenCookie = tokenExplicito ? null : lerCookie(socket.handshake.headers.cookie, COOKIE_SESSAO);
    const hostDaApi = hostDaRequisicao(socket.handshake.headers.host);
    // Sem sessão (totem/TV): só avisos vazios da empresa do link (slug) ou da padrão; slug inexistente não entra em sala
    const entrarPublico = async () => {
      const slug = socket.handshake.auth?.slug ?? socket.handshake.query?.slug;
      const empresa = await empresaPublicaPorSlug(typeof slug === 'string' && slug ? slug : EMPRESA_PADRAO_SLUG).catch(() => null);
      if (empresa) await socket.join(salaPublica(empresa.id));
      next();
    };
    // Site e API no mesmo endereço (produção): o navegador não manda Origin no GET que abre o polling. Sem Origin só passa
    // esse GET: todo WebSocket de navegador manda Origin, e outro site não consegue ler o sid da resposta do polling
    const { origin: origem, 'sec-fetch-site': site } = socket.handshake.headers;
    const origemOk = origem ? origemPermitida(origem, hostDaApi)
      : socket.conn.transport.name === 'polling' && site !== 'cross-site' && site !== 'same-site';
    if (tokenCookie && !origemOk) return entrarPublico();
    const token = tokenExplicito || tokenCookie;
    if (token === undefined || token === null || token === '') return entrarPublico();
    try {
      const usuario = typeof token === 'string' ? await validarSessao(token) : null;
      if (!usuario) return next(new Error('Sessão expirada. Faça login novamente.'));
      // Senha provisória: conecta como público (sem a sala da equipe) até a pessoa trocar a senha
      if (usuario.trocarSenha || usuario.empresaSuspensa) return next();
      socket.data.usuario = usuario;
      // Salas por sessão e por usuário: logout, troca de senha e desativação derrubam o socket na hora
      const dados = dadosDoToken(token as string);
      const salas = [salaEmpresa(usuario.empresaId), salaEquipe(usuario.empresaId), salaUsuario(usuario.id), salaPapel(usuario.empresaId, usuario.papel), ...(dados?.jti ? [salaSessao(dados.jti)] : [])];
      await socket.join(salas);
      // O socket não sobrevive ao token: cai quando ele expira
      if (dados?.exp) {
        const restanteMs = Math.max(0, dados.exp * 1000 - Date.now());
        const timer = setTimeout(() => socket.disconnect(true), Math.min(restanteMs, 2 ** 31 - 1));
        socket.on('disconnect', () => clearTimeout(timer));
      }
      next();
    } catch (error) {
      next(error as Error);
    }
  });
};

/**
 * Único ponto de emissão de eventos em tempo real. Os eventos públicos não carregam nada que a API pública
 * já não exponha; detalhes da agenda vão só para a equipe.
 */
// Empresa do contexto da requisição/tarefa. Sem empresa, nada é emitido (fail-closed)
const naEmpresaAtual = (fn: (empresaId: string) => void) => { const id = empresaAtual(); if (id) fn(id); };

export const criarEventos = (io: Server) => ({
  notificarMudanca: (escopos?: readonly EscopoMudanca[]) => naEmpresaAtual((id) => {
    io.to(salaEquipe(id)).emit('db_updated', escopos ? { escopos } : {});
    if (!escopos || escopos.some((escopo) => ESCOPOS_PUBLICOS.includes(escopo))) {
      io.to(salaPublica(id)).emit('db_updated', {});
    }
  }),
  emitirConfigEmpresa: (config: unknown) => naEmpresaAtual((id) => { io.to([salaEmpresa(id), salaPublica(id)]).emit('empresa:config_atualizada', config); }),
  emitirConfigAutoatendimento: (config: unknown) => naEmpresaAtual((id) => { io.to([salaEmpresa(id), salaPublica(id)]).emit('autoatendimento:config_atualizada', config); }),
  avisarEquipe: (evento: string, dados: unknown) => naEmpresaAtual((id) => { io.to(salaEquipe(id)).emit(evento, dados); }),
  avisarAusencia: (aviso: AvisoAusencia) => naEmpresaAtual((id) => {
    io.to([salaPapel(id, 'receptionist'), salaPapel(id, 'supervisor'), salaUsuario(aviso.colaboradorId)])
      .except(salaPapel(id, 'admin'))
      .emit(EVENTO_CLIENTE_AUSENTE, aviso);
  }),
  /** Super Admin suspendeu a empresa: derruba as conexões da equipe dela na hora */
  encerrarEmpresa: (empresaId: string) => io.in(salaEmpresa(empresaId)).disconnectSockets(true),
  encerrarSessao: (jti: string) => io.in(salaSessao(jti)).disconnectSockets(true),
  // Troca de senha/e-mail ou desativação: derruba todos os sockets do usuário
  encerrarSessoesDoUsuario: (usuarioId: string) => io.in(salaUsuario(usuarioId)).disconnectSockets(true),
});

export type Eventos = ReturnType<typeof criarEventos>;
