import { calcularResumoPlano } from '../services/planoService';
import { idEmpresa } from '../lib/contexto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { EXIGENCIAS_HABILIDADE } from '../services/agendaService';
import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { prisma, prismaSistema } from '../db';
import { definirEmpresa, naEmpresa } from '../lib/contexto';
import { empresaSuspensa, mensagemSuspensa, metaDaEmpresa, metaPorSlug, slugDaEmpresaUnica } from '../services/tenantService';
import { LIMITE_UPLOAD_BYTES } from '../lib/uploads';
import type { TelaLoginEmpresa } from '../../shared/loginAparencia';
import { config } from '../env';
import { assinarToken, avisoTentativasSenha, dadosDoToken, getUsuario, revogarToken, senhaAtualConfere, tokenCsrfDaSessao, validarSessao, verificarSupervisorToken, verificarToken, verificarTokenSenhaProvisoria, violaCsrf, type Papel } from '../auth';
import { redisService } from '../services/redisService';
import { empresaPublica, getEmpresaConfig } from '../services/configService';
import { obterFeriadosNacionais } from '../../shared/feriadosBR';
import { EMAIL_REGEX, USUARIO_REGEX } from '../../shared/validadores';
import { comMeuHorario, dataValida, somarDias, textoPublico, duracaoTotal, erroAlmocoDoDia, erroHorarioDoDia, horarioValido, lerAlmocoDoDia, lerAlmocos, lerDiaEspecial, lerFuncionamento, lerHorarioDoDia, lerSemana, MAX_ALMOCOS_DO_DIA, MAX_DIAS_ESPECIAIS, partesNoFuso, validarFuncionamento, validarHorarioAgendamento, type AlmocoDoDia, type DiaEspecial, type Funcionamento, type HorarioDoDia } from '../../shared/agenda';
import { CODIGO_CONFIG_DESATUALIZADA, CODIGO_FORA_DO_HORARIO, CODIGO_MODO_SOLO_EQUIPE } from '../../shared/codigosErro';
import { responderErro, ipDoCliente } from '../lib/http';
import { registrarAuditoria } from '../lib/auditoria';
import { provaValida, type DesafioLogin } from '../../shared/provaDeTrabalho';
import { CODIGO_CONFERINDO, CODIGO_CSRF, CODIGO_DESAFIO_NECESSARIO, CODIGO_EMPRESA_SUSPENSA, CODIGO_ESPERA } from '../../shared/codigosErro';
import { INVALIDAR_SESSOES, PAPEIS_ATENDIMENTO, validarSenha } from '../lib/usuarios';
import { apagarCookieSessao, gravarCookieSessao, tokenDaRequisicao } from '../lib/cookies';
import type { Eventos } from '../lib/eventos';

// Bloqueio (429) por janela: por conta+IP (quem erra a própria senha) e por IP (força bruta de um ponto).
// O total por conta (somando todos os IPs) NÃO tranca a conta: senão qualquer um trancaria a do admin só errando
// a senha dela. Ele liga o modo de segurança e uma espera curta e crescente entre tentativas (esperaPara).
const MAX_TENTATIVAS_CONTA_IP = 10;
const MAX_TENTATIVAS_IP = config.loginMaxTentativasIp;
const JANELA_LOGIN_SEGUNDOS = 15 * 60;
// Modo de segurança (antes do bloqueio): a partir do 4º erro na mesma conta e aparelho, do 6º na mesma conta
// vindo de qualquer lugar, ou do 21º no mesmo IP,
// o login passa a exigir uma prova de trabalho (shared/provaDeTrabalho.ts). Uma pessoa resolve sem perceber, em
// menos de um segundo; um robô paga esse custo a cada senha testada (16 bits, 17 depois de mais erros).
const ERROS_PARA_MODO_SEGURANCA_CONTA_IP = 3;
const ERROS_PARA_MODO_SEGURANCA_CONTA = 5; // de qualquer IP: ataque distribuído contra uma conta
const ERROS_PARA_MODO_SEGURANCA_IP = 20;
const MAX_DESAFIOS_POR_MINUTO_IP = config.loginMaxDesafiosPorMinutoIp; // emitir desafio é barato para quem pede: tem teto próprio
// Somando todos os IPs: no máximo ~4.000 desafios vivos (~1 MB no Redis); uma recepção real fica muito abaixo disso
const MAX_DESAFIOS_POR_MINUTO_TOTAL = 2000;
// Base baixa: medida em Node, 18 bits levavam de 1 a 3 s num computador (muito mais num tablet), e no modo por IP a
// recepção inteira paga isso a cada login. O freio forte contra robôs é a espera por conta, não a prova
const DIFICULDADE_BASE = 16;
// Teto baixo: quem esqueceu a senha não pode ficar dezenas de segundos esperando. O freio contra o robô que troca
// de IP é a espera por conta (abaixo), não a prova
const DIFICULDADE_MAXIMA = 17;
// Espera por conta, somando todos os IPs: a partir do 5º erro, 1 s, 2 s, 4 s... até 60 s entre tentativas daquele
// conta. Não tranca a conta (a dona entra depois da espera), mas um ataque distribuído testa no máximo ~1 senha por minuto
const ESPERA_MAXIMA_SEGUNDOS = 60;
const esperaPara = (erros: number) => (erros < ERROS_PARA_MODO_SEGURANCA_CONTA
  ? 0
  : Math.min(ESPERA_MAXIMA_SEGUNDOS, 2 ** (erros - ERROS_PARA_MODO_SEGURANCA_CONTA)));
const chaveEspera = (contaHash: string) => `seguranca:login:espera:${contaHash}`;
// Valor da chave de espera enquanto uma senha da conta está sendo conferida (a trava expira sozinha se o processo cair)
const VALOR_TRAVA_CONFERINDO = 'conferindo';
const TRAVA_CONFERENCIA_SEGUNDOS = 10;
// Aparelho (IP) onde esta conta já entrou com a senha certa: não passa pela espera nem pelo teto geral de desafios.
// Sem isso, quem sabe o login manteria a dona esperando para sempre errando a senha a cada fim de espera
const APARELHO_CONHECIDO_SEGUNDOS = 30 * 86_400;
const chaveAparelhoConhecido = (contaHash: string, ip: string) => `seguranca:login:conhecido:${contaHash}:${ip}`;
const VALIDADE_DESAFIO_SEGUNDOS = 120;
const chaveDesafio = (id: string) => `seguranca:login:desafio:${id}`;

const dificuldadePara = (erros: number) =>
  Math.min(DIFICULDADE_MAXIMA, DIFICULDADE_BASE + Math.floor(Math.max(0, erros - ERROS_PARA_MODO_SEGURANCA_CONTA_IP) / 2));

// Hash da identidade (conta ou login digitado) nas chaves e nos desafios: tamanho fixo e sem o login em texto no Redis
const hashLogin = (identidade: string) => crypto.createHash('sha256').update(identidade).digest('hex').slice(0, 32);

// Desafio preso ao IP e à conta: não dá para pedir um desafio fácil com outro login e usar neste
const emitirDesafio = async (ip: string, identidade: string, erros: number): Promise<DesafioLogin> => {
  const desafio = { id: crypto.randomUUID(), prefixo: crypto.randomBytes(16).toString('hex'), dificuldade: dificuldadePara(erros) };
  await redisService.set(chaveDesafio(desafio.id), JSON.stringify({ prefixo: desafio.prefixo, dificuldade: desafio.dificuldade, ip, conta: hashLogin(identidade) }), VALIDADE_DESAFIO_SEGUNDOS);
  return desafio;
};

// Prova vale uma vez, só para o IP e a conta que receberam o desafio e dentro da validade
const provaAceita = async (prova: unknown, ip: string, identidade: string) => {
  if (!prova || typeof prova !== 'object') return false;
  const { id, nonce } = prova as { id?: unknown; nonce?: unknown };
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || typeof nonce !== 'string') return false;
  const guardado = await redisService.get(chaveDesafio(id));
  if (!guardado) return false;
  // Consumido antes de conferir: a mesma prova não serve para duas tentativas, nem em paralelo
  if (await redisService.deleteKey(chaveDesafio(id)) === 0) return false;
  const desafio = JSON.parse(guardado) as { prefixo: string; dificuldade: number; ip: string; conta: string };
  return desafio.ip === ip && desafio.conta === hashLogin(identidade)
    && provaValida(desafio.prefixo, nonce, desafio.dificuldade);
};

// No log só a 1ª letra (e o domínio, se for e-mail): o texto digitado nunca vai inteiro (pode ser um CPF ou uma senha)
const mascararLogin = (login: string) => (/^.[^@]*@[^@]+$/.test(login) ? login.replace(/^(.).*(@.*)$/, '$1***$2') : `${login.charAt(0)}***`);
// Nome sem significado: gerenciadores de senha preenchem campos como "site" ou "url" sozinhos
const CAMPO_ISCA = 'campo_controle';

// Hash de uma senha aleatória, usado só para igualar o tempo do login inexistente
const HASH_FICTICIO = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

// Upload de imagem: corpo cru até 2 MB (o tipo é conferido pelos bytes em lib/uploads, não pelo Content-Type)
const lerCorpoCru = express.raw({ type: () => true, limit: LIMITE_UPLOAD_BYTES });
export const receberImagem = (req: Request, res: Response, next: NextFunction) =>
  lerCorpoCru(req, res, (erro?: unknown) => {
    if ((erro as { type?: string } | undefined)?.type === 'entity.too.large') return res.status(413).json({ erro: 'A imagem passa de 2 MB.' });
    if (erro) return res.status(400).json({ erro: 'Não foi possível ler a imagem.' });
    next();
  });

// Perfil/identidade e Modo Solo: só o /master altera (a rota da empresa responde 403 se mudarem)
const CAMPOS_SO_DO_MASTER = ['nomeEmpresa', 'slogan', 'icone', 'segmento', 'termoAtendimento', 'termoProfissional', 'termoEspaco', 'termoServico', 'corTemaPrimaria', 'modoSolo'] as const;
const CODIGO_SO_PELO_MASTER = 'SO_PELO_MASTER';

const CAMPOS_EMPRESA = [
  'nomeEmpresa', 'segmento', 'slogan', 'icone', 'termoAtendimento', 'termoProfissional',
  'termoEspaco', 'termoServico', 'telefoneContato', 'emailContato', 'endereco', 'corTemaPrimaria',
] as const;

// Campos validados do PUT; os do horário com o tipo certo (o PUT monta o horário novo sem conversões)
type DadosEmpresa = {
  [campo: string]: string | boolean | number | number[] | DiaEspecial[] | HorarioDoDia[] | AlmocoDoDia[] | null | undefined;
  diasEspeciais?: DiaEspecial[];
  modoSolo?: boolean;
  meuHorario?: HorarioDoDia[];
  almocosDoDia?: AlmocoDoDia[];
  horaAbertura?: string;
  horaFechamento?: string;
  horaLimiteAgendamento?: string | null;
  diasFuncionamento?: number[];
};

const validarConfigEmpresa = (body: Record<string, unknown>): { erro: string; dados?: undefined } | { dados: DadosEmpresa; erro?: undefined } => {
  const dados: DadosEmpresa = {};
  for (const campo of ['horaAbertura', 'horaFechamento'] as const) {
    if (body[campo] === undefined) continue;
    if (!horarioValido(body[campo])) return { erro: 'Informe abertura e fechamento no formato HH:MM.' };
    dados[campo] = body[campo];
  }
  if (body.horaLimiteAgendamento !== undefined) {
    // Vazio ou null = sem limite próprio (vale até o fechamento)
    const limite = body.horaLimiteAgendamento === '' ? null : body.horaLimiteAgendamento;
    if (limite !== null && !horarioValido(limite)) return { erro: 'Informe o último horário de agendamento no formato HH:MM.' };
    dados.horaLimiteAgendamento = limite;
  }
  if (body.diasFuncionamento !== undefined) {
    const dias: unknown = body.diasFuncionamento;
    if (!Array.isArray(dias) || dias.some((d) => !Number.isInteger(d))) return { erro: 'Dias de funcionamento inválidos.' };
    dados.diasFuncionamento = [...(dias as number[])].sort((a, b) => a - b);
  }
  if (body.diasEspeciais !== undefined) {
    const lista: unknown = body.diasEspeciais;
    // Teto bruto só contra corpo gigante; o limite de verdade (MAX_DIAS_ESPECIAIS) conta só as datas futuras
    if (!Array.isArray(lista) || lista.length > MAX_DIAS_ESPECIAIS * 5) return { erro: `Dias especiais inválidos (no máximo ${MAX_DIAS_ESPECIAIS}).` };
    const especiais = lista.map(lerDiaEspecial);
    if (especiais.some((d) => d === null)) return { erro: 'Dias especiais inválidos.' };
    // Data que já passou não vale mais nada: sai ao salvar, senão a lista cresce até travar no limite
    const hoje = partesNoFuso(new Date()).data;
    dados.diasEspeciais = (especiais as DiaEspecial[]).filter((d) => !(dataValida(d.data) && d.data < hoje)).sort((a, b) => a.data.localeCompare(b.data));
  }
  if (body.antecedenciaMinimaMinutos !== undefined) {
    const v = body.antecedenciaMinimaMinutos;
    // Até 7 dias, de 15 em 15 min (os atalhos da tela são 0, 30, 60 e 120)
    if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 10080 || (v as number) % 15 !== 0) return { erro: 'Antecedência mínima inválida (minutos, de 15 em 15, até 7 dias).' };
    dados.antecedenciaMinimaMinutos = v as number;
  }
  if (body.permitirPassarFechamento !== undefined) {
    if (typeof body.permitirPassarFechamento !== 'boolean') return { erro: 'Campo permitirPassarFechamento inválido.' };
    dados.permitirPassarFechamento = body.permitirPassarFechamento;
  }
  if (body.modoSolo !== undefined) {
    if (typeof body.modoSolo !== 'boolean') return { erro: 'Campo modoSolo inválido.' };
    dados.modoSolo = body.modoSolo;
  }
  if (body.meuHorario !== undefined) {
    const lista: unknown = body.meuHorario;
    if (!Array.isArray(lista) || lista.length !== 7) return { erro: 'Envie o Meu Horário dos 7 dias da semana (domingo a sábado).' };
    const semana = lista.map(lerHorarioDoDia);
    if (semana.some((h) => h === null)) return { erro: 'Meu Horário inválido.' };
    for (const [i, h] of (semana as HorarioDoDia[]).entries()) { const e = erroHorarioDoDia(h, i); if (e) return { erro: e }; }
    if (!(semana as HorarioDoDia[]).some((h) => h.aberto)) return { erro: 'Deixe pelo menos um dia aberto no Meu Horário.' };
    dados.meuHorario = semana as HorarioDoDia[];
  }
  if (body.almocosDoDia !== undefined) {
    const lista: unknown = body.almocosDoDia;
    if (!Array.isArray(lista) || lista.length > MAX_ALMOCOS_DO_DIA * 5) return { erro: 'Almoços do dia inválidos.' };
    const almocos = lista.map(lerAlmocoDoDia);
    if (almocos.some((a) => a === null)) return { erro: 'Almoços do dia inválidos.' };
    for (const a of almocos as AlmocoDoDia[]) { const e = erroAlmocoDoDia(a); if (e) return { erro: e }; }
    // Data que já passou não muda mais nada: sai ao salvar
    const hoje = partesNoFuso(new Date()).data;
    const futuros = (almocos as AlmocoDoDia[]).filter((a) => a.data >= hoje).sort((a, b) => a.data.localeCompare(b.data));
    if (new Set(futuros.map((a) => a.data)).size !== futuros.length) return { erro: 'Há mais de um almoço na mesma data.' };
    if (futuros.length > MAX_ALMOCOS_DO_DIA) return { erro: `No máximo ${MAX_ALMOCOS_DO_DIA} almoços em datas específicas.` };
    dados.almocosDoDia = futuros;
  }
  if (body.usarComissao !== undefined) {
    if (typeof body.usarComissao !== 'boolean') return { erro: 'Campo usarComissao inválido.' };
    dados.usarComissao = body.usarComissao;
  }
  if (body.exigirAnamnese !== undefined) {
    if (typeof body.exigirAnamnese !== 'boolean') return { erro: 'Campo exigirAnamnese inválido.' };
    dados.exigirAnamnese = body.exigirAnamnese;
  }
  if (body.exigenciaHabilidades !== undefined) {
    if (!(EXIGENCIAS_HABILIDADE as readonly unknown[]).includes(body.exigenciaHabilidades)) {
      return { erro: `Exigência de habilidades inválida. Use: ${EXIGENCIAS_HABILIDADE.join(', ')}.` };
    }
    dados.exigenciaHabilidades = body.exigenciaHabilidades as string;
  }
  for (const campo of CAMPOS_EMPRESA) {
    const valor = body[campo];
    if (valor === undefined) continue;
    if (valor !== null && typeof valor !== 'string') return { erro: `Campo ${campo} inválido.` };
    const texto = typeof valor === 'string' ? valor.trim() : null;
    if (texto && texto.length > 200) return { erro: `O campo ${campo} deve ter no máximo 200 caracteres.` };
    dados[campo] = texto || null;
  }
  if (dados.nomeEmpresa === null) return { erro: 'O nome da empresa é obrigatório.' };
  if (dados.segmento === null) delete dados.segmento;
  if (typeof dados.corTemaPrimaria === 'string' && !/^#[0-9a-fA-F]{6}$/.test(dados.corTemaPrimaria)) {
    return { erro: 'A cor do tema deve estar no formato #RRGGBB.' };
  }
  // Vai para os lembretes e para a Política de Privacidade (0800 e fixo valem; letras não)
  if (typeof dados.telefoneContato === 'string' && !/^(?=(?:\D*\d){8})[\d\s()+./-]{8,30}$/.test(dados.telefoneContato)) {
    return { erro: 'Informe um telefone de contato válido, com DDD.' };
  }
  if (typeof dados.emailContato === 'string' && !EMAIL_REGEX.test(dados.emailContato)) {
    return { erro: 'Informe um e-mail de contato válido.' };
  }
  if (dados.corTemaPrimaria != null && !/^#[0-9a-f]{6}$/i.test(String(dados.corTemaPrimaria))) return { erro: 'Cor do tema inválida (use o formato #rrggbb).' };
  return { dados };
};

export function createEmpresaRouter(eventos: Eventos) {
  const router = Router();

  // Login (público). Mensagem única para login ou senha errados, para não revelar quais contas existem.
  router.post('/login', async (req, res) => {
    try {
      // O corpo segue com o campo "email" (compatibilidade), mas ele traz o login digitado: e-mail (tem "@") ou usuário
      const login = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const senha = typeof req.body?.senha === 'string' ? req.body.senha : '';
      if (!login || !senha) return res.status(400).json({ erro: 'Informe usuário (ou e-mail) e senha.' });
      const porEmail = login.includes('@');
      // Antes de tocar no Redis: um login gigante ou inventado não pode virar chave (o Redis encheria e a API cairia)
      if (porEmail ? login.length > 254 || !EMAIL_REGEX.test(login) : !USUARIO_REGEX.test(login)) {
        return res.status(400).json({ erro: porEmail ? 'Informe um e-mail válido.' : 'Informe um usuário de acesso válido.' });
      }
      if (senha.length > 200) return res.status(400).json({ erro: 'Usuário ou senha incorretos.' });

      // Dois tipos de contador:
      // - tentativas (por IP e por conta+IP): contadas ANTES de conferir a senha (incremento atômico), só como teto
      //   que bloqueia; acertos são devolvidos;
      // - erros (por conta+IP, por conta e por IP): contados só DEPOIS que o bcrypt recusa a senha, com janela
      //   deslizante. Decidem o modo de segurança e a espera, e logins certos em paralelo nunca contam como erro.
      // Em aparelho desconhecido, a conta confere UMA senha por vez (trava da conta, abaixo): uma rajada em paralelo
      // não passa toda pelo bcrypt antes de o primeiro erro ser contado.
      const ip = ipDoCliente(req);
      const chaveIp = `ratelimit:login:ip:${ip}`;
      // Teto por IP primeiro: um IP já bloqueado não consulta o banco nem cria chaves novas por conta
      const limiteIp = await redisService.rateLimit(chaveIp, MAX_TENTATIVAS_IP, JANELA_LOGIN_SEGUNDOS);
      if (!limiteIp.allowed) return res.status(429).json({ erro: 'Muitas tentativas de login. Aguarde 15 minutos e tente novamente.' });

      // Antes de saber a empresa: cliente de sistema (e-mail e usuário são únicos na plataforma)
      const usuario = await prismaSistema.colaborador.findFirst({
        where: { ...(porEmail ? { email: { equals: login, mode: 'insensitive' as const } } : { usuario: login }), ativo: true },
        omit: { senha: false, versaoToken: false },
      });
      // Contadores, travas e desafio valem para a CONTA: entrar pelo usuário ou pelo e-mail da mesma pessoa gasta a
      // mesma cota. Login inexistente usa o próprio texto (a resposta é igual nos dois casos)
      const identidade = usuario ? `conta:${usuario.id}` : login;
      const contaHash = hashLogin(identidade);
      const chaveContaIp = `ratelimit:login:email-ip:${contaHash}:${ip}`;
      const chavesErro = {
        contaIp: `seguranca:login:erros:email-ip:${contaHash}:${ip}`,
        conta: `seguranca:login:erros:email:${contaHash}`,
        ip: `seguranca:login:erros:ip:${ip}`,
      };
      const limiteContaIp = await redisService.rateLimit(chaveContaIp, MAX_TENTATIVAS_CONTA_IP, JANELA_LOGIN_SEGUNDOS);
      if (!limiteContaIp.allowed) {
        return res.status(429).json({ erro: 'Muitas tentativas de login. Aguarde 15 minutos e tente novamente.' });
      }
      const devolverTentativa = () => Promise.all([redisService.devolverTentativa(chaveContaIp), redisService.devolverTentativa(chaveIp)]);
      const conhecido = Boolean(await redisService.get(chaveAparelhoConhecido(contaHash, ip)));
      // Recusa por espera NÃO devolve a tentativa: ficar reenviando para pegar a vaga no instante em que a espera
      // acaba gasta as 10 tentativas por conta+IP em segundos (prender a dona assim exigiria milhares de IPs)
      const recusarPorEspera = async () => {
        const ttl = await redisService.getTtl(chaveEspera(contaHash));
        const conferindo = (await redisService.get(chaveEspera(contaHash))) === VALOR_TRAVA_CONFERINDO;
        return res.status(429).json({
          // CONFERINDO: dura menos de 1 s, o front tenta de novo sozinho
          code: conferindo ? CODIGO_CONFERINDO : CODIGO_ESPERA,
          erro: conferindo
            ? 'Outra tentativa de entrar nesta conta está sendo conferida. Tente de novo em instantes.'
            : `Muitas tentativas erradas nesta conta. Aguarde ${Math.max(1, ttl)} s, digite a senha e tente novamente.`,
        });
      };
      // Erros já confirmados antes desta tentativa
      const [errosContaIp, errosConta, errosIp] = (await Promise.all([chavesErro.contaIp, chavesErro.conta, chavesErro.ip]
        .map((chave) => redisService.get(chave)))).map((valor) => Number(valor) || 0);

      // Campo-isca (invisível na tela): só robô que preenche todo campo do formulário chega aqui com ele
      // Isca não gasta a tentativa da conta (senão serviria para trancar a conta de outra pessoa), mas conta
      // contra o IP de quem a manda: assim também tem teto (60 por IP)
      if (typeof req.body?.[CAMPO_ISCA] === 'string' && req.body[CAMPO_ISCA].trim()) {
        await redisService.devolverTentativa(chaveContaIp);
        console.warn('[SEGURANCA] Login com campo-isca preenchido (robô)', { ip, login: mascararLogin(login), conta: usuario?.id });
        return res.status(401).json({ erro: 'Usuário ou senha incorretos.' });
      }

      // Conta em espera (ou com outra senha sendo conferida): recusa sem pedir prova nem conferir a senha
      if (!conhecido && await redisService.getTtl(chaveEspera(contaHash)) > 0) return recusarPorEspera();

      const emModoSeguranca = errosContaIp >= ERROS_PARA_MODO_SEGURANCA_CONTA_IP
        || errosConta >= ERROS_PARA_MODO_SEGURANCA_CONTA
        || errosIp >= ERROS_PARA_MODO_SEGURANCA_IP;
      if (emModoSeguranca) {
        if (!(await provaAceita(req.body?.desafio, ip, identidade))) {
          // Pedido sem prova não conta como tentativa de senha (a senha nem é conferida)
          await devolverTentativa();
          const desafiosNoMinuto = await redisService.rateLimit(`seguranca:login:desafios:${ip}`, MAX_DESAFIOS_POR_MINUTO_IP, 60);
          // Teto geral: com milhares de IPs, os desafios guardados (120 s cada) encheriam o Redis
          const desafiosGerais = desafiosNoMinuto.allowed && !conhecido
            ? await redisService.rateLimit('seguranca:login:desafios:total', MAX_DESAFIOS_POR_MINUTO_TOTAL, 60)
            : desafiosNoMinuto;
          if (!desafiosGerais.allowed) return res.status(429).json({ erro: 'Muitas tentativas de login. Aguarde um minuto e tente novamente.' });
          if (errosContaIp === ERROS_PARA_MODO_SEGURANCA_CONTA_IP || errosConta === ERROS_PARA_MODO_SEGURANCA_CONTA || errosIp === ERROS_PARA_MODO_SEGURANCA_IP) {
            console.warn('[SEGURANCA] Modo de segurança do login ativado', { ip, login: mascararLogin(login), conta: usuario?.id, errosContaIp, errosConta, errosIp });
          }
          return res.status(401).json({
            erro: 'Muitas tentativas: confirmando que você não é um robô.',
            code: CODIGO_DESAFIO_NECESSARIO,
            // A dificuldade cresce só para a conta que está errando neste aparelho; o modo ligado pelo IP (que
            // pega todo mundo da mesma rede) fica no nível base, para a recepção não ficar lenta por causa de um robô
            desafio: await emitirDesafio(ip, identidade, errosContaIp),
          });
        }
      }

      // Trava da conta (aparelho desconhecido): SET NX atômico antes do bcrypt, solta só depois que o resultado é
      // contado. Quem chega enquanto ela existe recebe 429 sem conferir a senha
      if (!conhecido && !(await redisService.acquireLock(chaveEspera(contaHash), TRAVA_CONFERENCIA_SEGUNDOS, VALOR_TRAVA_CONFERINDO))) {
        return recusarPorEspera();
      }

      // Usuário sem senha cadastrada não entra. Sempre roda o bcrypt (com um hash fictício se preciso)
      // para o tempo de resposta não revelar quais contas existem.
      const senhaValida = await bcrypt.compare(senha, usuario?.senha || HASH_FICTICIO) && Boolean(usuario?.senha);
      if (!usuario || !senhaValida) {
        // Erro confirmado: conta para o modo de segurança e a espera; a trava vira a espera (ou é solta, se ainda não há)
        await Promise.all(Object.values(chavesErro).map((chave) => redisService.incrementarRenovando(chave, JANELA_LOGIN_SEGUNDOS)));
        if (!conhecido) {
          const segundos = esperaPara(errosConta + 1);
          if (segundos > 0) await redisService.set(chaveEspera(contaHash), '1', segundos);
          else await redisService.releaseLock(chaveEspera(contaHash), VALOR_TRAVA_CONFERINDO);
        }
        return res.status(401).json({ erro: 'Usuário ou senha incorretos.' });
      }
      // Acertou: zera os erros desta conta neste aparelho e devolve a tentativa aos tetos (recepções com muitos
      // logins no mesmo IP não são travadas). Este IP passa a ser aparelho conhecido da conta, e a espera acaba
      await Promise.all([
        redisService.set(chaveAparelhoConhecido(contaHash, ip), '1', APARELHO_CONHECIDO_SEGUNDOS),
        redisService.deleteKey(chaveEspera(contaHash)),
        redisService.deleteKey(chavesErro.contaIp),
        redisService.deleteKey(chaveContaIp),
        redisService.devolverTentativa(chaveIp),
      ]);

      // Senha certa, empresa suspensa (ou trial vencido): não entra, e diz por quê (quem errou a senha não chega aqui)
      const meta = await metaDaEmpresa(usuario.empresaId);
      if (!meta || empresaSuspensa(meta)) {
        return res.status(403).json({ erro: mensagemSuspensa(meta), code: CODIGO_EMPRESA_SUSPENSA });
      }
      definirEmpresa(usuario.empresaId);
      const { senha: _hash, versaoToken: _versao, ...usuarioPublico } = usuario;
      const token = assinarToken({ id: usuario.id, papel: usuario.papel as Papel }, usuario.versaoToken, config.jwtExpiraEmSegundos);
      gravarCookieSessao(res, token);
      const expiraEm = Date.now() + config.jwtExpiraEmSegundos * 1000;
      // O navegador usa só o cookie HttpOnly; o token no corpo é entregue apenas a quem pede (scripts e testes de API)
      const querToken = req.headers['x-auth-mode'] === 'token';
      res.json({ usuario: { ...usuarioPublico, empresaSlug: meta.slug }, expiraEm, csrf: tokenCsrfDaSessao(token), ...(querToken ? { token } : {}) });
    } catch (error) {
      responderErro(res, error, 'Erro interno no servidor');
    }
  });

  // Troca da própria senha (inclusive a provisória do 1º acesso): exige a atual, derruba as outras sessões e
  // devolve uma sessão nova, para a pessoa seguir sem entrar de novo
  router.post('/minha-senha', verificarTokenSenhaProvisoria, async (req, res) => {
    try {
      const { id, suporte } = getUsuario(req)!;
      if (suporte) return res.status(403).json({ erro: 'O suporte não troca a senha de quem usa o painel.' });
      const senhaAtual = typeof req.body?.senhaAtual === 'string' ? req.body.senhaAtual : '';
      const novaSenha = typeof req.body?.senha === 'string' ? req.body.senha : '';
      const erroSenha = validarSenha(novaSenha);
      if (erroSenha) return res.status(400).json({ erro: erroSenha });
      const conta = await prisma.colaborador.findUnique({ where: { id }, omit: { senha: false } });
      const conferencia = await senhaAtualConfere(id, senhaAtual, conta?.senha);
      if (!conta?.senha || !conferencia.confere) {
        return res.status(403).json({ erro: `Senha atual (ou provisória) incorreta.${avisoTentativasSenha(conferencia.restantes)}` });
      }
      if (await bcrypt.compare(novaSenha, conta.senha)) return res.status(400).json({ erro: 'A nova senha precisa ser diferente da atual.' });

      const atualizado = await prisma.colaborador.update({
        where: { id },
        data: { senha: await bcrypt.hash(novaSenha, 10), trocarSenha: false, ...INVALIDAR_SESSOES },
        omit: { versaoToken: false },
      });
      // A sessão usada aqui (e qualquer outra com a senha antiga) deixa de valer; os sockets dela caem
      const { token: tokenAntigo } = tokenDaRequisicao(req);
      if (tokenAntigo) await revogarToken(tokenAntigo);
      eventos.encerrarSessoesDoUsuario(id);

      const { versaoToken, ...usuarioPublico } = atualizado;
      const token = assinarToken({ id, papel: atualizado.papel as Papel }, versaoToken, config.jwtExpiraEmSegundos);
      gravarCookieSessao(res, token);
      await registrarAuditoria(req, { acao: 'conta.senha', alvo: `Conta de ${atualizado.nome}`, antes: { trocarSenha: conta.trocarSenha }, depois: { trocarSenha: false } });
      res.json({ usuario: usuarioPublico, expiraEm: Date.now() + config.jwtExpiraEmSegundos * 1000, csrf: tokenCsrfDaSessao(token) });
    } catch (error) {
      responderErro(res, error, 'Erro ao trocar a senha.');
    }
  });

  // Token anti-CSRF da sessão atual (a página recarregada não tem mais o da resposta do login). GET: outro site
  // pode disparar, mas não consegue ler a resposta (CORS)
  router.get('/csrf', verificarTokenSenhaProvisoria, (req, res) => {
    const { token } = tokenDaRequisicao(req);
    res.setHeader('Cache-Control', 'no-store');
    // usuarioId: a aba confere se o cookie ainda é de quem ela mostra (outra conta pode ter entrado em outra aba)
    res.json({ csrf: token ? tokenCsrfDaSessao(token) : null, usuarioId: getUsuario(req)?.id ?? null });
  });

  // Logout: o token deixa de valer imediatamente (mesmo que tenha sido copiado)
  router.post('/logout', async (req, res) => {
    try {
      const { token, viaCookie } = tokenDaRequisicao(req);
      // Token que já não vale (vencido ou adulterado): não há sessão a proteger, só apaga o cookie
      if (!token || !dadosDoToken(token)) {
        apagarCookieSessao(res);
        return res.status(204).end();
      }
      // Sem o cabeçalho anti-CSRF, outro site não consegue derrubar a sessão com um formulário
      if (violaCsrf(req, token, viaCookie)) return res.status(403).json({ erro: 'Requisição recusada.', code: CODIGO_CSRF });
      const jti = await revogarToken(token);
      if (jti) eventos.encerrarSessao(jti);
      apagarCookieSessao(res);
      res.status(204).end();
    } catch (error) {
      responderErro(res, error, 'Erro ao encerrar a sessão.');
    }
  });

  router.get('/feriados', verificarToken, (req, res) => {
    const anoQuery = Number(req.query.ano);
    const mesQuery = req.query.mes === undefined ? NaN : Number(req.query.mes);
    const ano = Number.isInteger(anoQuery) && anoQuery >= 2000 && anoQuery <= 2100 ? anoQuery : new Date().getFullYear();

    if (req.query.mes !== undefined && (!Number.isInteger(mesQuery) || mesQuery < 1 || mesQuery > 12)) {
      return res.status(400).json({ erro: 'Parâmetro mês inválido. Use valores entre 1 e 12.' });
    }

    const feriados = obterFeriadosNacionais(ano);
    if (Number.isInteger(mesQuery)) {
      const prefixo = `${ano}-${String(mesQuery).padStart(2, '0')}`;
      return res.json(feriados.filter((f) => f.data.startsWith(prefixo)));
    }
    res.json(feriados);
  });

  // Tela de login: /login/<slug> (ou o último slug salvo no aparelho) mostra a marca daquela empresa; sem slug, a da
  // empresa única da instalação, ou nada (login da Kore). Pública: só nome, textos, imagens e se o totem existe
  router.get('/empresa/login-tela', async (req, res) => {
    try {
      const pedido = typeof req.query.slug === 'string' ? req.query.slug.trim().toLowerCase() : '';
      const slug = pedido || await slugDaEmpresaUnica();
      // WhatsApp do suporte: o dono que esqueceu a senha não tem a quem pedir dentro da empresa
      const suporte = config.whatsappSuporte || null;
      if (!slug) return res.json({ empresa: null, suporte });
      const meta = await metaPorSlug(slug);
      // Inexistente ou suspensa: 404 igual (não revela se a empresa existe)
      if (!meta || empresaSuspensa(meta)) return res.status(404).json({ erro: 'Empresa não encontrada.' });
      const c = await naEmpresa(meta.id, () => getEmpresaConfig());
      const empresa: TelaLoginEmpresa = {
        slug: meta.slug, nome: c.loginTitulo || c.nomeEmpresa, subtitulo: c.loginSubtitulo ?? c.slogan ?? null, logoUrl: c.logoUrl ?? null,
        capaModo: c.loginCapaModo as TelaLoginEmpresa['capaModo'], capaUrl: c.loginCapaUrl ?? null, totem: meta.moduloAutoatendimento,
      };
      res.json({ empresa, suporte });
    } catch (error) {
      responderErro(res, error, 'Falha ao carregar a tela de login.');
    }
  });

  // Configurações gerais da empresa (leitura pública: usadas na tela de login e no totem)
  router.get('/empresa/config', async (req, res) => {
    try {
      // Pública (tela de login: empresa padrão). Com sessão válida, é a config da empresa de quem está logado
      const { token } = tokenDaRequisicao(req);
      const sessao = token ? await validarSessao(token) : null;
      if (sessao && !sessao.empresaSuspensa) definirEmpresa(sessao.empresaId);
      // Módulos do plano só para quem está logado (a tela esconde as abas fora do plano); nada disso na rota pública
      const modulos = sessao?.meta && !sessao.empresaSuspensa ? {
        autoatendimento: sessao.meta.moduloAutoatendimento, whatsapp: sessao.meta.moduloWhatsapp, anamnese: sessao.meta.moduloAnamnese, rh: sessao.meta.moduloRh,
      } : undefined;
      const publica: Partial<ReturnType<typeof empresaPublica>> = empresaPublica(await getEmpresaConfig());
      // Sem sessão: se a empresa usa comissão é assunto interno (a tela de login não precisa)
      if (!modulos) delete publica.usarComissao;
      res.json({ ...publica, ...(modulos ? { modulos } : {}) });
    } catch (error) {
      responderErro(res, error, 'Falha ao buscar configurações da empresa');
    }
  });

  // Grava a configuração (PUT /empresa/config e os atalhos de dias fechados e almoço do dia passam por aqui: mesma
  // validação, versão, lista de impactados e histórico)
  const salvarConfig = async (req: Request, res: Response, body: Record<string, unknown>) => {
    try {
      const validacao = validarConfigEmpresa(body);
      if (!validacao.dados) return res.status(400).json({ erro: validacao.erro });
      const atual = await getEmpresaConfig();
      // Horário confere com o que já está gravado (mudar só o fechamento não pode deixar o limite depois dele)
      const d = validacao.dados;
      const semanal: Funcionamento = {
        abertura: d.horaAbertura ?? atual.horaAbertura,
        fechamento: d.horaFechamento ?? atual.horaFechamento,
        limite: d.horaLimiteAgendamento !== undefined ? d.horaLimiteAgendamento : atual.horaLimiteAgendamento,
        dias: d.diasFuncionamento ?? atual.diasFuncionamento,
        especiais: d.diasEspeciais ?? lerFuncionamento(atual).especiais,
      };
      const erroHorario = validarFuncionamento(semanal);
      if (erroHorario) return res.status(400).json({ erro: erroHorario });
      // Identidade da empresa e Modo Solo são do /master (Super Admin): a empresa não troca. Reenviar o valor atual passa
      if (CAMPOS_SO_DO_MASTER.some((c) => d[c] !== undefined && JSON.stringify(d[c]) !== JSON.stringify((atual as Record<string, unknown>)[c]))) {
        return res.status(403).json({ erro: 'Nome, identidade, segmento, terminologia e Modo Solo são definidos pelo suporte da plataforma.', code: CODIGO_SO_PELO_MASTER });
      }
      // Modo solo: o Meu Horário e o almoço do dia entram no horário que a agenda e o totem passam a aceitar
      const novoHorario = (d.modoSolo ?? atual.modoSolo)
        ? comMeuHorario(semanal, d.meuHorario ?? lerSemana(atual.meuHorario), d.almocosDoDia ?? lerAlmocos(atual.almocosDoDia))
        : semanal;

      // Modo solo é para quem atende sozinho: com equipe, a agenda de cada um segue a escala (e não o Meu Horário)
      if (d.modoSolo === true && !atual.modoSolo) {
        const profissionais = await prisma.colaborador.count({ where: { ativo: true, papel: { in: PAPEIS_ATENDIMENTO } } });
        if (profissionais > 1) {
          return res.status(409).json({
            erro: `O Modo Solo é para quem atende sozinho, e há ${profissionais} profissionais ativos. Desative os outros em "Profissionais e Cargos" (nenhum dado é apagado) e ligue de novo.`,
            code: CODIGO_MODO_SOLO_EQUIPE,
            profissionais,
          });
        }
      }

      const horarioMudou = (['horaAbertura', 'horaFechamento', 'horaLimiteAgendamento', 'diasFuncionamento', 'diasEspeciais', 'modoSolo', 'meuHorario', 'almocosDoDia'] as const)
        .some((c) => d[c] !== undefined && JSON.stringify(d[c]) !== JSON.stringify(atual[c]));
      // Atendimentos marcados que ficariam fora do novo horário (dia fechado, almoço) continuam marcados: nada é
      // cancelado. Quem muda vê a lista (para avisar os clientes) e confirma
      const confirmou = body.confirmarComImpactados === true || body.confirmarForaDoHorario === true;
      if (horarioMudou && !confirmou) {
        const marcados = await prisma.agendamento.findMany({
          where: { status: { in: ['scheduled', 'aguardando_pagamento'] }, data: { gte: new Date() } },
          select: { id: true, data: true, servicos: { select: { duracao: true, tempoHigienizacaoMin: true } }, cliente: { select: { nome: true, telefone: true } } },
          orderBy: { data: 'asc' },
        });
        // Só quem a mudança tira do horário: o que já estava fora (marcado antes de outra mudança) não entra de novo
        const horarioAtual = lerFuncionamento(atual);
        const impactados = marcados.filter((ag) => {
          const { data, horario } = partesNoFuso(ag.data);
          const fora = (f: Funcionamento) => validarHorarioAgendamento(data, horario, duracaoTotal(ag.servicos), { funcionamento: f, intervaloMin: 1 }) !== null;
          return fora(novoHorario) && !fora(horarioAtual);
        });
        const fora = impactados.length;
        if (fora > 0) {
          return res.status(409).json({
            erro: `${fora} atendimento${fora > 1 ? 's marcados ficam' : ' marcado fica'} fora do novo horário. ${fora > 1 ? 'Eles continuam marcados' : 'Ele continua marcado'}: remarque pela agenda se precisar.`,
            code: CODIGO_FORA_DO_HORARIO,
            quantidade: fora,
            // Para avisar os clientes (só a gestão chega aqui): data, hora, nome e telefone, no máximo 50
            impactados: impactados.slice(0, 50).map((ag) => ({ id: ag.id, ...partesNoFuso(ag.data), cliente: ag.cliente?.nome ?? '', telefone: ag.cliente?.telefone ?? null })),
          });
        }
      }
      // Nada mudou: responde sem gravar nem avisar as telas (o aviso faz todas recarregarem as listas)
      const mudou = Object.entries(validacao.dados).some(([campo, valor]) => JSON.stringify((atual as Record<string, unknown>)[campo]) !== JSON.stringify(valor));
      if (!mudou) return res.json(atual);

      // Com `versao` (a config que a tela leu), só grava se ninguém salvou no meio: sem isso o segundo a salvar
      // apagaria em silêncio o que o primeiro mudou (ex.: dias especiais). Sem `versao`, grava como antes.
      const versao = typeof body.versao === 'string' ? new Date(body.versao) : null;
      if (versao && Number.isNaN(versao.getTime())) return res.status(400).json({ erro: 'Versão da configuração inválida.' });
      const desatualizada = () => res.status(409).json({
        erro: 'Outra pessoa salvou o horário enquanto você editava. Confira o horário salvo e refaça a sua mudança.',
        code: CODIGO_CONFIG_DESATUALIZADA,
      });

      // updateMany com a versão no filtro: conferir e gravar é uma operação só (sem janela entre os dois)
      if (versao) {
        const { count } = await prisma.configuracaoEmpresa.updateMany({
          where: { empresaId: idEmpresa(), atualizadoEm: versao },
          data: validacao.dados as Prisma.ConfiguracaoEmpresaUpdateManyMutationInput,
        });
        if (count === 0) return desatualizada();
      }
      const configAtualizada = versao
        ? await prisma.configuracaoEmpresa.findUniqueOrThrow({ where: { empresaId: idEmpresa() } })
        : await prisma.configuracaoEmpresa.update({
          where: { empresaId: idEmpresa() },
          data: validacao.dados as Prisma.ConfiguracaoEmpresaUpdateInput,
        });

      await registrarAuditoria(req, { acao: 'empresa.comissao', alvo: 'Comissão da empresa', antes: atual, depois: configAtualizada, campos: ['usarComissao'] });
      // Horário muda o que a agenda e o totem aceitam: fica no histórico (só registra se mudou)
      await registrarAuditoria(req, { acao: 'empresa.horario', alvo: 'Horário de funcionamento', antes: atual, depois: configAtualizada, campos: ['horaAbertura', 'horaFechamento', 'horaLimiteAgendamento', 'diasFuncionamento', 'diasEspeciais'] });
      // Ligar ou desligar a ficha obrigatória muda quem consegue agendar: fica no histórico (só registra se mudou)
      await registrarAuditoria(req, { acao: 'empresa.habilidades', alvo: 'Exigir habilidades nos agendamentos', antes: atual, depois: configAtualizada, campos: ['exigenciaHabilidades'] });
      await registrarAuditoria(req, { acao: 'empresa.modo_solo', alvo: 'Modo Solo', antes: atual, depois: configAtualizada, campos: ['modoSolo'] });
      await registrarAuditoria(req, { acao: 'empresa.meu_horario', alvo: 'Meu Horário e almoço', antes: atual, depois: configAtualizada, campos: ['meuHorario', 'almocosDoDia', 'antecedenciaMinimaMinutos', 'permitirPassarFechamento'] });
      await registrarAuditoria(req, { acao: 'empresa.anamnese', alvo: 'Ficha de anamnese obrigatória', antes: atual, depois: configAtualizada, campos: ['exigirAnamnese'] });
      // Só o evento da config: notificarMudanca() sem escopo fazia todas as telas baixarem todas as listas de uma vez
      // (agenda, clientes, equipe...) e travava Clientes e Relatórios. Nenhuma lista de ESCOPOS_MUDANCA muda com a
      // config; a config e os relatórios (que usam a comissão) o front recarrega por este evento (invalidarConfigEmpresa)
      eventos.emitirConfigEmpresa(empresaPublica(configAtualizada));
      res.json(configAtualizada);
    } catch (error) {
      responderErro(res, error, 'Falha ao salvar configurações da empresa');
    }
  };

  router.put('/empresa/config', verificarSupervisorToken, (req, res) => salvarConfig(req, res, req.body || {}));

  // Fechar 1 dia ou um período (recesso): vira dia especial fechado em cada data, com o aviso que o link público mostra.
  // Nada é cancelado: com agendamentos no período, responde 409 com a lista até vir confirmarComImpactados
  router.post('/empresa/dias-fechados', verificarSupervisorToken, async (req, res) => {
    try {
      const { dataInicio, dataFim = dataInicio, motivoPublico } = req.body || {};
      if (!dataValida(dataInicio) || !dataValida(dataFim) || dataFim < dataInicio) return res.status(400).json({ erro: 'Escolha datas válidas (o fim não pode ser antes do início).' });
      if (dataInicio < partesNoFuso(new Date()).data) return res.status(400).json({ erro: 'Escolha uma data a partir de hoje.' });
      if (somarDias(dataInicio, 59) < dataFim) return res.status(400).json({ erro: 'Feche no máximo 60 dias de uma vez.' });
      const motivo = textoPublico(motivoPublico);
      const atual = await getEmpresaConfig();
      const datas: string[] = [];
      for (let d = dataInicio; d <= dataFim; d = somarDias(d, 1)) datas.push(d);
      const especiais = [
        ...lerFuncionamento(atual).especiais.filter((e) => !datas.includes(e.data)),
        ...datas.map((data) => ({ data, fechado: true, abertura: null, fechamento: null, motivo })),
      ].sort((a, b) => a.data.localeCompare(b.data));
      return salvarConfig(req, res, { diasEspeciais: especiais, versao: atual.atualizadoEm.toISOString(), confirmarComImpactados: req.body?.confirmarComImpactados === true });
    } catch (error) {
      responderErro(res, error, 'Falha ao fechar a agenda');
    }
  });

  // Reabrir: tira o fechamento das datas (de dataInicio a dataFim)
  router.delete('/empresa/dias-fechados', verificarSupervisorToken, async (req, res) => {
    try {
      const dataInicio = req.query.dataInicio;
      const dataFim = req.query.dataFim ?? dataInicio;
      if (!dataValida(dataInicio) || !dataValida(dataFim)) return res.status(400).json({ erro: 'Informe as datas para reabrir.' });
      const atual = await getEmpresaConfig();
      const especiais = lerFuncionamento(atual).especiais.filter((e) => !(e.fechado && e.data >= dataInicio && e.data <= dataFim));
      return salvarConfig(req, res, { diasEspeciais: especiais, versao: atual.atualizadoEm.toISOString() });
    } catch (error) {
      responderErro(res, error, 'Falha ao reabrir a agenda');
    }
  });

  // Almoço de uma data: { data, inicio, fim } (inicio/fim null = sem almoço) ou { data, voltarAoPadrao: true }
  router.put('/empresa/almoco-do-dia', verificarSupervisorToken, async (req, res) => {
    try {
      const { data, voltarAoPadrao } = req.body || {};
      if (!dataValida(data)) return res.status(400).json({ erro: 'Escolha uma data válida para o almoço.' });
      if (voltarAoPadrao !== true && Boolean(req.body.inicio) !== Boolean(req.body.fim)) return res.status(400).json({ erro: 'Informe o começo e o fim do almoço (ou escolha "Sem almoço hoje").' });
      const atual = await getEmpresaConfig();
      const outros = lerAlmocos(atual.almocosDoDia).filter((a) => a.data !== data);
      const almocos = voltarAoPadrao === true ? outros : [...outros, { data, inicio: req.body.inicio ?? null, fim: req.body.fim ?? null }];
      return salvarConfig(req, res, { almocosDoDia: almocos, versao: atual.atualizadoEm.toISOString(), confirmarComImpactados: req.body?.confirmarComImpactados === true });
    } catch (error) {
      responderErro(res, error, 'Falha ao salvar o almoço do dia');
    }
  });

  // Meu Plano & Uso: só leitura (plano, valor, profissionais, módulos). Preço não sai em rota pública
  router.get('/plano', verificarSupervisorToken, async (_req, res) => {
    try {
      const empresa = await prismaSistema.empresa.findUniqueOrThrow({ where: { id: idEmpresa() } });
      const ativos = await prisma.colaborador.count({ where: { ativo: true, papel: { in: PAPEIS_ATENDIMENTO } } });
      res.json({
        ...calcularResumoPlano(empresa, ativos),
        modulosAtivos: { autoatendimento: empresa.moduloAutoatendimento, whatsapp: empresa.moduloWhatsapp, anamnese: empresa.moduloAnamnese, rh: empresa.moduloRh },
        status: empresa.status, trialAte: empresa.trialAte,
        whatsappSuporte: config.whatsappSuporte || null,
      });
    } catch (error) {
      responderErro(res, error, 'Falha ao buscar o plano.');
    }
  });

  return router;
}
