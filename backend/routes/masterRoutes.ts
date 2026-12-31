import { Router, type Request } from 'express';
import { gravarCookieSessao } from '../lib/cookies';
import { assinarToken, tokenCsrfDaSessao, type Papel } from '../auth';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prismaSistema } from '../db';
import { HttpError, responderErro } from '../lib/http';
import { registrarSessaoMaster, verificarMaster, type ReqMaster } from './masterSessao';
import { totpConfere } from '../lib/totp';
import { INVALIDAR_SESSOES, PAPEIS_ATENDIMENTO } from '../lib/usuarios';
import type { Eventos } from '../lib/eventos';
import { redisService } from '../services/redisService';
import { empresaSuspensa, invalidarEmpresa, slugValido } from '../services/tenantService';
import { naEmpresa } from '../lib/contexto';
import { EMPRESA_PADRAO_ID } from '../lib/tenant';
import { apagarPastaDaEmpresa } from '../lib/uploads';
import { prisma } from '../db';
import { receberImagem } from './empresaRoutes';
import { enviarImagemLogin, ehTipoImagemLogin, removerImagemLogin, salvarAparenciaLogin } from '../services/aparenciaLoginService';
import { empresaPublica, getEmpresaConfig } from '../services/configService';
import { PLANOS_CATALOGO, calcularResumoPlano, ehCodigoPlano } from '../services/planoService';
import { criarEmpresa } from '../services/criarEmpresa';
import { desconectarWhatsappQr, retomarWhatsappQr, sessoesWhatsappConectadas } from '../services/whatsappQr';
import { SEGMENTOS, ehSegmento } from '../../shared/segmento';
import { redactSensitiveData } from '../../shared/redact';
import { diasDeTrabalhoPadrao } from '../../shared/escala';
import { EMAIL_REGEX } from '../../shared/validadores';

// Senha provisória legível (sem 0/O/1/l), mostrada uma única vez
const senhaProvisoria = () => {
  const letras = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(12), (b) => letras[b % letras.length]).join('');
};

const inteiro = (v: unknown, min: number, max: number, campo: string) => {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new HttpError(400, `Campo ${campo} inválido.`);
  return v as number;
};

const CAMPOS_INT = {
  limiteProfissionais: [0, 10_000], profissionaisInclusos: [0, 10_000], valorBaseCentavos: [0, 100_000_000],
  valorPorProfissionalExtraCentavos: [0, 100_000_000], valorModuloAutoatendimentoCentavos: [0, 100_000_000],
  valorModuloWhatsappCentavos: [0, 100_000_000], valorModuloAnamneseCentavos: [0, 100_000_000], valorModuloRhCentavos: [0, 100_000_000],
  descontoPercentual: [0, 100],
} as const;
const MODULOS = ['moduloAutoatendimento', 'moduloWhatsapp', 'moduloAnamnese', 'moduloRh'] as const;
const STATUS = ['ativa', 'trial', 'suspensa'];
const CAMPOS_PERFIL = ['slogan', 'termoAtendimento', 'termoProfissional', 'termoEspaco', 'termoServico'] as const;

/** Lista branca do que o painel edita numa empresa (plano, limite, módulos, preços, desconto, status) */
const lerEdicao = (body: Record<string, unknown>): Prisma.EmpresaUpdateInput => {
  const dados: Prisma.EmpresaUpdateInput = {};
  if (body.planoCodigo !== undefined) {
    if (!ehCodigoPlano(body.planoCodigo)) throw new HttpError(400, 'Plano inválido.');
    const { nome, ...preset } = PLANOS_CATALOGO[body.planoCodigo];
    // Trocar de plano aplica o preset; os campos enviados junto (ajuste fino) vêm depois e prevalecem
    Object.assign(dados, { planoCodigo: body.planoCodigo, planoNome: nome, ...preset });
  }
  for (const [campo, [min, max]] of Object.entries(CAMPOS_INT)) {
    if (body[campo] !== undefined) (dados as Record<string, unknown>)[campo] = inteiro(body[campo], min, max, campo);
  }
  for (const campo of MODULOS) {
    if (body[campo] !== undefined) {
      if (typeof body[campo] !== 'boolean') throw new HttpError(400, `Campo ${campo} inválido.`);
      dados[campo] = body[campo] as boolean;
    }
  }
  if (body.valorMensalCustomCentavos !== undefined) {
    dados.valorMensalCustomCentavos = body.valorMensalCustomCentavos === null ? null : inteiro(body.valorMensalCustomCentavos, 0, 100_000_000, 'valorMensalCustomCentavos');
  }
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !STATUS.includes(body.status)) throw new HttpError(400, 'Status inválido.');
    dados.status = body.status;
  }
  if (body.trialAte !== undefined) {
    const data = body.trialAte === null ? null : new Date(String(body.trialAte));
    if (data && Number.isNaN(data.getTime())) throw new HttpError(400, 'Data do trial inválida.');
    dados.trialAte = data;
  }
  if (body.nome !== undefined) {
    if (typeof body.nome !== 'string' || body.nome.trim().length < 2 || body.nome.length > 120) throw new HttpError(400, 'Nome inválido.');
    dados.nome = body.nome.trim();
  }
  if (body.slug !== undefined) {
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    if (!slugValido(slug)) throw new HttpError(400, 'Link inválido: use letras minúsculas, números e hífen (e não um nome reservado).');
    dados.slug = slug;
  }
  if (body.segmento !== undefined) {
    if (!ehSegmento(body.segmento)) throw new HttpError(400, 'Segmento inválido.');
    dados.segmento = body.segmento;
  }
  return dados;
};

// Usuários de uma empresa vistos pelo Super Admin (nunca a senha)
// Papéis da empresa: Supervisor (o máximo do cliente), Recepção e Profissional. `admin` é legado e não se atribui mais
const PAPEIS_EMPRESA = ['supervisor', 'receptionist', 'collaborator'] as const;
const CARGO_DO_PAPEL: Record<(typeof PAPEIS_EMPRESA)[number], string> = {
  supervisor: 'Supervisão', receptionist: 'Recepção', collaborator: 'Profissional',
};
const SELECT_USUARIO = { id: true, nome: true, email: true, usuario: true, papel: true, ativo: true, proprietario: true, trocarSenha: true } as const;
// Login é por e-mail na plataforma toda (sem escolher empresa): o mesmo e-mail não pode existir em duas empresas
const garantirEmailLivreNaPlataforma = async (email: string, ignorarId?: string) => {
  const outro = await prismaSistema.colaborador.findFirst({
    where: { email: { equals: email, mode: 'insensitive' }, ...(ignorarId ? { id: { not: ignorarId } } : {}) }, select: { id: true },
  });
  if (outro) throw new HttpError(409, 'Este e-mail já tem acesso na plataforma.');
};

// Ação do Super Admin numa empresa fica no histórico de auditoria DELA (o dono vê o que a plataforma mudou)
const CAMPOS_AUDITADOS = ['slug', 'segmento', 'status', 'planoCodigo', 'limiteProfissionais', 'profissionaisInclusos', 'descontoPercentual', 'valorMensalCustomCentavos',
  'valorBaseCentavos', 'valorPorProfissionalExtraCentavos', 'moduloAutoatendimento', 'moduloWhatsapp', 'moduloAnamnese', 'moduloRh', 'trialAte', 'nome'] as const;
const resumoAuditavel = (e: Record<string, unknown>) => Object.fromEntries(CAMPOS_AUDITADOS.map((c) => [c, e[c] ?? null])) as Prisma.InputJsonObject;
const auditar = (empresaId: string, acao: string, antes: Prisma.InputJsonValue | null, depois: Prisma.InputJsonValue | null) =>
  prismaSistema.registroAuditoria.create({
    data: { empresaId, usuarioId: null, acao: `plataforma.${acao}`, alvo: 'Suporte da plataforma', antes: antes ?? undefined, depois: depois ?? undefined },
  });

const profissionaisPorEmpresa = async () => {
  const grupos = await prismaSistema.colaborador.groupBy({ by: ['empresaId'], where: { ativo: true, papel: { in: PAPEIS_ATENDIMENTO } }, _count: { _all: true } });
  return new Map(grupos.map((g) => [g.empresaId, g._count._all]));
};

export function createMasterRouter(eventos: Eventos) {
  const router = Router();

  // O Express aceita /api/Master ou /api//master, mas a proteção da borda (nginx, Cloudflare Access) é por caminho:
  // só a grafia exata chega ao painel
  router.use((req, res, next) => { if (req.originalUrl.startsWith('/api/master/')) next(); else res.status(404).json({ erro: 'Página não encontrada.' }); });
  registrarSessaoMaster(router);
  router.use(verificarMaster);

  // Saúde do sistema (leve: um SELECT 1 e o estado em memória)
  router.get('/sistema', async (_req, res) => {
    const inicio = Date.now();
    const banco = await prismaSistema.$queryRaw`SELECT 1`.then(() => 'ok' as const, () => 'falha' as const);
    res.json({ banco, bancoMs: Date.now() - inicio, redis: redisService.estado, whatsappConectados: sessoesWhatsappConectadas(), verificadoEm: new Date().toISOString() });
  });

  // Quem está logado e o 2FA dele (nunca o segredo)
  router.get('/eu', async (req, res) => {
    try {
      const admin = await prismaSistema.superAdmin.findUnique({ where: { id: (req as ReqMaster).superAdminId }, select: { nome: true, email: true, totpAtivo: true } });
      if (!admin) return res.status(401).json({ erro: 'Sessão inválida.' });
      res.json(admin);
    } catch (error) {
      responderErro(res, error, 'Falha ao carregar o perfil.');
    }
  });

  // Testa um código do autenticador sem entrar de novo (não consome o código do login)
  router.post('/2fa/testar', async (req, res) => {
    try {
      const limite = await redisService.rateLimit(`ratelimit:master:2fa:${(req as ReqMaster).superAdminId}`, 10, 15 * 60);
      if (!limite.allowed) return res.status(429).json({ erro: 'Muitas tentativas. Espere 15 minutos.' });
      const admin = await prismaSistema.superAdmin.findUnique({ where: { id: (req as ReqMaster).superAdminId }, select: { totpAtivo: true, totpSecret: true } });
      if (!admin?.totpAtivo || !admin.totpSecret) return res.status(409).json({ erro: 'O 2FA não está ativo nesta conta.' });
      const codigo = typeof req.body?.codigo === 'string' ? req.body.codigo.trim() : '';
      res.json({ confere: totpConfere(admin.totpSecret, codigo) });
    } catch (error) {
      responderErro(res, error, 'Falha ao testar o código.');
    }
  });

  // Atividade da plataforma: as ações do Super Admin já gravadas na auditoria de cada empresa (plataforma.*)
  router.get('/atividade', async (_req, res) => {
    try {
      const registros = await prismaSistema.registroAuditoria.findMany({
        where: { acao: { startsWith: 'plataforma.' } }, orderBy: { criadoEm: 'desc' }, take: 100,
        select: { id: true, acao: true, criadoEm: true, empresaId: true },
      });
      const empresas = await prismaSistema.empresa.findMany({ where: { id: { in: [...new Set(registros.map((r) => r.empresaId))] } }, select: { id: true, nome: true, slug: true } });
      const porId = new Map(empresas.map((e) => [e.id, e]));
      res.json(registros.map((r) => ({ id: r.id, acao: r.acao.slice('plataforma.'.length), criadoEm: r.criadoEm, empresa: porId.get(r.empresaId) ?? null })));
    } catch (error) {
      responderErro(res, error, 'Falha ao carregar a atividade.');
    }
  });

  router.get('/resumo', async (_req, res) => {
    try {
      const [empresas, profissionais] = await Promise.all([prismaSistema.empresa.findMany(), profissionaisPorEmpresa()]);
      const conta = (status: string) => empresas.filter((e) => e.status === status).length;
      // MRR estimado: só empresas ativas (trial e suspensas não pagam)
      const mrrCentavos = empresas.filter((e) => e.status === 'ativa')
        .reduce((soma, e) => soma + calcularResumoPlano(e, profissionais.get(e.id) ?? 0).totalCentavos, 0);
      res.json({ ativas: conta('ativa'), trial: conta('trial'), suspensas: conta('suspensa'), total: empresas.length, mrrCentavos });
    } catch (error) {
      responderErro(res, error, 'Falha ao montar o resumo.');
    }
  });

  router.get('/empresas', async (_req, res) => {
    try {
      const [empresas, profissionais, donos] = await Promise.all([
        prismaSistema.empresa.findMany({ orderBy: { criadaEm: 'desc' } }),
        profissionaisPorEmpresa(),
        prismaSistema.colaborador.findMany({ where: { proprietario: true }, select: { empresaId: true, nome: true, email: true } }),
      ]);
      const donoDe = new Map(donos.map((d) => [d.empresaId, { nome: d.nome, email: d.email }]));
      res.json(empresas.map((e) => ({ ...e, proprietario: donoDe.get(e.id) ?? null, resumo: calcularResumoPlano(e, profissionais.get(e.id) ?? 0) })));
    } catch (error) {
      responderErro(res, error, 'Falha ao listar empresas.');
    }
  });

  router.get('/planos', (_req, res) => res.json({ planos: PLANOS_CATALOGO, segmentos: SEGMENTOS }));

  // Empresa + configuração do segmento + usuário primário (proprietário) numa transação. A senha provisória sai só aqui
  router.post('/empresas', async (req, res) => {
    try {
      const b: Record<string, any> = req.body ?? {};
      const nome = typeof b.nome === 'string' ? b.nome.trim() : '';
      const slug = typeof b.slug === 'string' ? b.slug.trim().toLowerCase() : '';
      const segmento: keyof typeof SEGMENTOS = ehSegmento(b.segmento) ? b.segmento : 'geral';
      const planoCodigo: keyof typeof PLANOS_CATALOGO = ehCodigoPlano(b.planoCodigo) ? b.planoCodigo : 'start';
      const donoNome = typeof b.usuario?.nome === 'string' ? b.usuario.nome.trim() : '';
      const donoEmail = typeof b.usuario?.email === 'string' ? b.usuario.email.trim().toLowerCase() : '';
      if (nome.length < 2 || nome.length > 120) throw new HttpError(400, 'Informe o nome da empresa.');
      if (!slugValido(slug)) throw new HttpError(400, 'Link inválido: use letras minúsculas, números e hífen (e não um nome reservado).');
      if (donoNome.length < 3) throw new HttpError(400, 'Informe o nome do usuário primário.');
      if (!EMAIL_REGEX.test(donoEmail)) throw new HttpError(400, 'E-mail do usuário primário inválido.');
      const { planoCodigo: _p, ...ajustes } = lerEdicao({ ...b, planoCodigo: undefined, status: b.status ?? 'ativa' }) as Record<string, unknown>;
      const { nome: planoNome, ...preset } = PLANOS_CATALOGO[planoCodigo];
      const senha = senhaProvisoria();
      const hash = await bcrypt.hash(senha, 10);

      const criada = await prismaSistema.$transaction(async (tx) => {
        if (await tx.empresa.findUnique({ where: { slug }, select: { id: true } })) throw new HttpError(409, 'Este link já está em uso.');
        return criarEmpresa(tx, {
          empresa: { ...preset, planoCodigo, planoNome, ...ajustes, nome, slug, segmento },
          // Plano solo: já nasce no modo solo (uma pessoa faz tudo)
          configuracao: { modoSolo: planoCodigo === 'solo' },
          dono: { nome: donoNome, email: donoEmail, senhaHash: hash, trocarSenha: true },
          mensagemEmailEmUso: 'Este e-mail já tem acesso na plataforma.',
        });
      });
      await invalidarEmpresa(criada.empresa);
      await auditar(criada.empresa.id, 'criar_empresa', null, resumoAuditavel(criada.empresa));
      console.log(`[MASTER] Empresa criada: ${criada.empresa.id} (${slug}).`);
      res.status(201).json({ empresa: criada.empresa, proprietario: criada.dono, senhaProvisoria: senha });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') return res.status(409).json({ erro: 'Link ou e-mail já em uso.' });
      console.error('[MASTER] Falha ao criar empresa:', redactSensitiveData(error));
      responderErro(res, error, 'Falha ao criar a empresa.');
    }
  });

  // Depois de mudar situação ou módulos: o cache cai na hora, a equipe suspensa é desconectada e o WhatsApp para
  type Situacao = { id: string; slug: string; status: string; trialAte: Date | null; moduloWhatsapp: boolean };
  // WhatsApp: suspensa = derruba e guarda a sessão (volta ao reativar); módulo desligado = desconecta e apaga (o admin
  // não tem mais a tela para isso); reativada ou módulo religado = retoma a sessão guardada, se houver
  const aplicarEfeitos = async (empresa: Situacao, antes?: Situacao) => {
    await invalidarEmpresa(empresa);
    // Teste com o prazo no passado também é empresa sem acesso
    const semAcesso = empresaSuspensa(empresa);
    if (semAcesso) eventos.encerrarEmpresa(empresa.id);
    if (!empresa.moduloWhatsapp) await desconectarWhatsappQr(empresa.id, true).catch(() => undefined);
    else if (semAcesso) await desconectarWhatsappQr(empresa.id, false).catch(() => undefined);
    else if (antes && (empresaSuspensa(antes) || !antes.moduloWhatsapp)) await retomarWhatsappQr([empresa.id]).catch(() => undefined);
  };

  const editar = async (id: string, dados: Prisma.EmpresaUpdateInput, acao: string) => {
    const antes = await prismaSistema.empresa.findUnique({ where: { id } });
    if (!antes) throw new HttpError(404, 'Empresa não encontrada.');
    // O totem sem link e a instalação própria contam com o link "padrao": ele não muda
    if (id === EMPRESA_PADRAO_ID && typeof dados.slug === 'string' && dados.slug !== antes.slug) throw new HttpError(400, 'O link da empresa padrão não muda.');
    if (typeof dados.slug === 'string' && dados.slug !== antes.slug
      && await prismaSistema.empresa.findUnique({ where: { slug: dados.slug }, select: { id: true } })) throw new HttpError(409, 'Este link já está em uso.');
    // Cliente ativa não guarda o prazo do teste antigo: suspender e reativar a devolveria a um teste já vencido
    if (dados.status === 'ativa' || (dados.status === 'suspensa' && antes.status === 'ativa')) dados.trialAte = null;
    const empresa = await prismaSistema.empresa.update({ where: { id }, data: dados });
    // Nome e segmento também valem na configuração que a equipe vê (título, termos do segmento ficam como estão)
    if (dados.nome !== undefined || dados.segmento !== undefined) {
      await naEmpresa(id, async () => {
        await getEmpresaConfig();
        await prisma.configuracaoEmpresa.update({
          where: { empresaId: id },
          data: { ...(dados.nome !== undefined ? { nomeEmpresa: empresa.nome } : {}), ...(dados.segmento !== undefined ? { segmento: empresa.segmento } : {}) },
        });
      });
    }
    await auditar(id, acao, resumoAuditavel(antes), resumoAuditavel(empresa));
    // Link trocado: o cache do link antigo cai junto
    if (antes.slug !== empresa.slug) await invalidarEmpresa(antes);
    await aplicarEfeitos(empresa, antes);
    return empresa;
  };

  // Modo Solo é decisão da plataforma (a empresa não liga nem desliga). Mesma regra de antes: com equipe, recusa
  const aplicarModoSolo = async (id: string, ligar: unknown) => {
    if (typeof ligar !== 'boolean') throw new HttpError(400, 'Campo modoSolo inválido.');
    const mudou = await naEmpresaExistente(id, async () => {
      const atual = await getEmpresaConfig();
      if (atual.modoSolo === ligar) return false;
      if (ligar) {
        const profissionais = await prisma.colaborador.count({ where: { ativo: true, papel: { in: PAPEIS_ATENDIMENTO } } });
        if (profissionais > 1) throw new HttpError(409, `O Modo Solo é para quem atende sozinho, e a empresa tem ${profissionais} profissionais ativos. Desative os outros antes.`);
      }
      const salvo = await prisma.configuracaoEmpresa.update({ where: { empresaId: id }, data: { modoSolo: ligar } });
      eventos.emitirConfigEmpresa(empresaPublica(salvo)); // painéis e totem abertos trocam de modo sem recarregar
      return true;
    });
    if (!mudou) return;
    await auditar(id, 'modo_solo', { modoSolo: !ligar }, { modoSolo: ligar });
    // Meta da empresa em cache (tenant:meta:<id>) cai na hora
    await invalidarEmpresa({ id });
  };

  // Slogan e palavras da empresa (a empresa não muda; o segmento só dá os valores iniciais)
  // Palavra vazia = sem palavra própria (null), como nas empresas antigas
  const lerPerfil = (corpo: unknown) => {
    const perfil = corpo && typeof corpo === 'object' ? corpo as Record<string, unknown> : {};
    const dados: Partial<Record<(typeof CAMPOS_PERFIL)[number], string | null>> = {};
    for (const campo of CAMPOS_PERFIL) {
      if (perfil[campo] === undefined) continue;
      const valor = typeof perfil[campo] === 'string' ? (perfil[campo] as string).trim() : '';
      const maximo = campo === 'slogan' ? 200 : 40;
      if (valor.length > maximo) throw new HttpError(400, campo === 'slogan' ? 'O slogan pode ter até 200 caracteres.' : 'Cada palavra da empresa pode ter até 40 caracteres.');
      dados[campo] = valor || null;
    }
    return dados;
  };
  const salvarPerfil = async (id: string, dados: ReturnType<typeof lerPerfil>) => {
    const { antes, depois } = await naEmpresaExistente(id, async () => {
      const atual = await getEmpresaConfig();
      return { antes: atual, depois: await prisma.configuracaoEmpresa.update({ where: { empresaId: id }, data: dados }) };
    });
    const so = (c: typeof antes) => Object.fromEntries(CAMPOS_PERFIL.map((k) => [k, c[k]])) as Prisma.InputJsonObject;
    if (JSON.stringify(so(antes)) === JSON.stringify(so(depois))) return;
    await naEmpresa(id, async () => eventos.emitirConfigEmpresa(empresaPublica(depois)));
    await auditar(id, 'perfil', so(antes), so(depois));
  };

  router.patch('/empresas/:id', async (req, res) => {
    try {
      const { modoSolo, perfil, ...resto } = (req.body ?? {}) as Record<string, unknown>;
      // Tudo conferido antes de gravar, e o link repetido (editar) barra antes do resto
      const dadosPerfil = perfil === undefined ? null : lerPerfil(perfil);
      const edicao = lerEdicao(resto);
      const empresa = await editar(req.params.id, edicao, 'editar_plano');
      if (modoSolo !== undefined) await aplicarModoSolo(req.params.id, modoSolo);
      if (dadosPerfil) await salvarPerfil(req.params.id, dadosPerfil);
      res.json(empresa);
    } catch (error) {
      responderErro(res, error, 'Falha ao editar a empresa.');
    }
  });

  // Aparência da tela de login da empresa (mesmas regras do admin dela, rodando na empresa escolhida, sob RLS)
  const naEmpresaExistente = async <T>(id: string, fn: () => Promise<T>) => {
    if (!await prismaSistema.empresa.findUnique({ where: { id }, select: { id: true } })) throw new HttpError(404, 'Empresa não encontrada.');
    return naEmpresa(id, fn);
  };
  const aparencia = (c: Awaited<ReturnType<typeof getEmpresaConfig>>) => ({
    nomeEmpresa: c.nomeEmpresa, slogan: c.slogan, loginCapaModo: c.loginCapaModo, loginCapaUrl: c.loginCapaUrl,
    loginTitulo: c.loginTitulo, loginSubtitulo: c.loginSubtitulo, logoUrl: c.logoUrl, modoSolo: c.modoSolo,
    termoAtendimento: c.termoAtendimento, termoProfissional: c.termoProfissional, termoEspaco: c.termoEspaco, termoServico: c.termoServico,
  });
  router.get('/empresas/:id/aparencia', async (req, res) => {
    try {
      res.json(aparencia(await naEmpresaExistente(req.params.id, () => getEmpresaConfig())));
    } catch (error) {
      responderErro(res, error, 'Falha ao ler a aparência.');
    }
  });
  router.put('/empresas/:id/aparencia', async (req, res) => {
    try {
      const salvo = await naEmpresaExistente(req.params.id, async () => { await getEmpresaConfig(); const salvo = await salvarAparenciaLogin(req.body ?? {}); eventos.emitirConfigEmpresa(empresaPublica(salvo as Awaited<ReturnType<typeof getEmpresaConfig>>)); return salvo; });
      await auditar(req.params.id, 'aparencia_login', null, { loginCapaModo: salvo.loginCapaModo });
      await invalidarEmpresa({ id: req.params.id });
      res.json(aparencia(salvo as Awaited<ReturnType<typeof getEmpresaConfig>>));
    } catch (error) {
      responderErro(res, error, 'Falha ao salvar a aparência.');
    }
  });
  router.post('/empresas/:id/imagem/:tipo', receberImagem, async (req, res) => {
    try {
      const tipo = req.params.tipo;
      if (!ehTipoImagemLogin(tipo)) return res.status(404).json({ erro: 'Imagem desconhecida.' });
      const salvo = await naEmpresaExistente(req.params.id, async () => { await getEmpresaConfig(); const salvo = await enviarImagemLogin(tipo, req.body); eventos.emitirConfigEmpresa(empresaPublica(salvo as Awaited<ReturnType<typeof getEmpresaConfig>>)); return salvo; });
      await auditar(req.params.id, 'aparencia_login', null, { imagem: tipo });
      await invalidarEmpresa({ id: req.params.id });
      res.json(aparencia(salvo as Awaited<ReturnType<typeof getEmpresaConfig>>));
    } catch (error) {
      responderErro(res, error, 'Falha ao enviar a imagem.');
    }
  });
  router.delete('/empresas/:id/imagem/:tipo', async (req, res) => {
    try {
      const tipo = req.params.tipo;
      if (!ehTipoImagemLogin(tipo)) return res.status(404).json({ erro: 'Imagem desconhecida.' });
      const salvo = await naEmpresaExistente(req.params.id, async () => { await getEmpresaConfig(); const salvo = await removerImagemLogin(tipo); eventos.emitirConfigEmpresa(empresaPublica(salvo as Awaited<ReturnType<typeof getEmpresaConfig>>)); return salvo; });
      await invalidarEmpresa({ id: req.params.id });
      res.json(aparencia(salvo as Awaited<ReturnType<typeof getEmpresaConfig>>));
    } catch (error) {
      responderErro(res, error, 'Falha ao remover a imagem.');
    }
  });

  // Usuários da empresa: listar, criar (senha provisória, troca no 1º login), editar e redefinir senha
  router.get('/empresas/:id/usuarios', async (req, res) => {
    try {
      res.json(await prismaSistema.colaborador.findMany({ where: { empresaId: req.params.id }, select: SELECT_USUARIO, orderBy: [{ proprietario: 'desc' }, { nome: 'asc' }] }));
    } catch (error) {
      responderErro(res, error, 'Falha ao listar usuários.');
    }
  });

  router.post('/empresas/:id/usuarios', async (req, res) => {
    try {
      const b: Record<string, unknown> = req.body ?? {};
      const nome = typeof b.nome === 'string' ? b.nome.trim() : '';
      const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
      const papel = PAPEIS_EMPRESA.find((p) => p === b.papel);
      const proprietario = b.proprietario === true;
      if (nome.length < 3 || nome.length > 120) throw new HttpError(400, 'Informe o nome (mínimo 3 letras).');
      if (!EMAIL_REGEX.test(email)) throw new HttpError(400, 'E-mail inválido.');
      if (!papel) throw new HttpError(400, 'Papel inválido.');
      if (proprietario && papel !== 'supervisor') throw new HttpError(400, 'O proprietário precisa ser supervisor.');
      if (!await prismaSistema.empresa.findUnique({ where: { id: req.params.id }, select: { id: true } })) throw new HttpError(404, 'Empresa não encontrada.');
      await garantirEmailLivreNaPlataforma(email);
      const senha = senhaProvisoria();
      const hash = await bcrypt.hash(senha, 10);
      const criado = await prismaSistema.$transaction(async (tx) => {
        if (proprietario) await tx.colaborador.updateMany({ where: { empresaId: req.params.id, proprietario: true }, data: { proprietario: false } });
        return tx.colaborador.create({
          data: {
            empresaId: req.params.id, nome, email, papel, proprietario, senha: hash, trocarSenha: true, ativo: true,
            tipoEscala: proprietario ? '6x1' : '5x2', folgasDomingoNoMes: 2, cargaHorariaSemanal: 40, diasTrabalho: diasDeTrabalhoPadrao(proprietario ? '6x1' : '5x2'),
            cargo: proprietario ? 'Proprietário' : CARGO_DO_PAPEL[papel], especialidade: proprietario ? 'Proprietário' : CARGO_DO_PAPEL[papel],
          },
          select: SELECT_USUARIO,
        });
      });
      await auditar(req.params.id, 'criar_usuario', null, { usuario: criado.id, papel, proprietario });
      res.status(201).json({ usuario: criado, senhaProvisoria: senha });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') return res.status(409).json({ erro: 'Este e-mail já tem acesso na plataforma.' });
      responderErro(res, error, 'Falha ao criar o usuário.');
    }
  });

  router.patch('/empresas/:id/usuarios/:usuarioId', async (req, res) => {
    try {
      const b: Record<string, unknown> = req.body ?? {};
      const alvo = await prismaSistema.colaborador.findFirst({ where: { id: req.params.usuarioId, empresaId: req.params.id }, select: SELECT_USUARIO });
      if (!alvo) throw new HttpError(404, 'Usuário não encontrado.');
      const dados: Prisma.ColaboradorUpdateInput = {};
      if (b.nome !== undefined) {
        if (typeof b.nome !== 'string' || b.nome.trim().length < 3 || b.nome.length > 120) throw new HttpError(400, 'Nome inválido.');
        dados.nome = b.nome.trim();
      }
      if (b.email !== undefined) {
        const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
        if (!EMAIL_REGEX.test(email)) throw new HttpError(400, 'E-mail inválido.');
        if (email !== alvo.email?.toLowerCase()) { await garantirEmailLivreNaPlataforma(email, alvo.id); dados.email = email; }
      }
      if (b.papel !== undefined && b.papel !== alvo.papel) {
        const papel = PAPEIS_EMPRESA.find((p) => p === b.papel);
        if (!papel) throw new HttpError(400, 'Papel inválido.');
        dados.papel = papel;
      }
      if (b.ativo !== undefined) {
        if (typeof b.ativo !== 'boolean') throw new HttpError(400, 'Campo ativo inválido.');
        dados.ativo = b.ativo;
      }
      const viraProprietario = b.proprietario === true && !alvo.proprietario;
      if (viraProprietario) Object.assign(dados, { proprietario: true, papel: 'supervisor', ativo: true });
      const continuaProprietario = alvo.proprietario || viraProprietario;
      if (continuaProprietario && (b.proprietario === false || (dados.papel !== undefined && dados.papel !== 'supervisor') || dados.ativo === false)) {
        throw new HttpError(400, 'O proprietário continua supervisor e ativo: defina outro proprietário antes.');
      }
      // Login, papel ou acesso mudaram: as sessões abertas dessa pessoa caem
      if (dados.email !== undefined || dados.papel !== undefined || dados.ativo === false) Object.assign(dados, INVALIDAR_SESSOES);
      const salvo = await prismaSistema.$transaction(async (tx) => {
        if (viraProprietario) await tx.colaborador.updateMany({ where: { empresaId: req.params.id, proprietario: true }, data: { proprietario: false } });
        return tx.colaborador.update({ where: { id: alvo.id }, data: dados, select: SELECT_USUARIO });
      });
      if ('versaoToken' in dados) eventos.encerrarSessoesDoUsuario(alvo.id);
      await auditar(req.params.id, 'editar_usuario', alvo, salvo);
      res.json(salvo);
    } catch (error) {
      responderErro(res, error, 'Falha ao editar o usuário.');
    }
  });

  router.post('/empresas/:id/usuarios/:usuarioId/resetar-senha', async (req, res) => {
    try {
      const alvo = await prismaSistema.colaborador.findFirst({ where: { id: req.params.usuarioId, empresaId: req.params.id }, select: { id: true } });
      if (!alvo) throw new HttpError(404, 'Usuário não encontrado.');
      const senha = senhaProvisoria();
      await prismaSistema.colaborador.update({ where: { id: alvo.id }, data: { senha: await bcrypt.hash(senha, 10), trocarSenha: true, ...INVALIDAR_SESSOES } });
      eventos.encerrarSessoesDoUsuario(alvo.id);
      await auditar(req.params.id, 'senha_usuario', null, { usuario: alvo.id });
      res.json({ senhaProvisoria: senha });
    } catch (error) {
      responderErro(res, error, 'Falha ao redefinir a senha.');
    }
  });

  // Excluir de vez: só empresa suspensa, nunca a padrão, e só com o link digitado igual (confirmação consciente)
  router.delete('/empresas/:id', async (req, res) => {
    try {
      const empresa = await prismaSistema.empresa.findUnique({ where: { id: req.params.id } });
      if (!empresa) throw new HttpError(404, 'Empresa não encontrada.');
      if (empresa.id === EMPRESA_PADRAO_ID) throw new HttpError(403, 'A empresa padrão da instalação não pode ser excluída.');
      if (empresa.status !== 'suspensa') throw new HttpError(409, 'Suspenda a empresa antes de excluir.');
      if (req.body?.confirmacao !== empresa.slug) throw new HttpError(400, 'Digite o link exato da empresa para confirmar.');
      const id = empresa.id;
      // Ordem das chaves estrangeiras: o que aponta para agendamento, cliente e colaborador sai antes deles
      await prismaSistema.$transaction(async (tx) => {
        const onde = { where: { empresaId: id } };
        await tx.fichaPreenchida.deleteMany(onde);
        await tx.acessoHistoricoCliente.deleteMany(onde);
        await tx.bloqueio.deleteMany(onde);
        await tx.solicitacaoTroca.deleteMany(onde);
        await tx.escalaOverride.deleteMany(onde);
        await tx.agendamento.deleteMany(onde);
        await tx.turno.deleteMany(onde);
        await tx.campoFormulario.deleteMany(onde);
        await tx.configuracaoAutoatendimento.deleteMany(onde);
        await tx.configuracaoEmpresa.deleteMany(onde);
        await tx.registroAuditoria.deleteMany(onde);
        await tx.cliente.deleteMany(onde);
        await tx.colaborador.deleteMany(onde);
        await tx.servico.deleteMany(onde);
        await tx.sala.deleteMany(onde);
        await tx.habilidade.deleteMany(onde);
        await tx.empresa.delete({ where: { id } });
      }, { timeout: 60_000 });
      eventos.encerrarEmpresa(id);
      await desconectarWhatsappQr(id, true).catch(() => undefined);
      await apagarPastaDaEmpresa(id).catch(() => undefined);
      await invalidarEmpresa(empresa);
      // O histórico da empresa vai junto: o registro da exclusão fica no log do servidor
      console.log(`[MASTER] Empresa excluída por ${(req as ReqMaster).superAdminId}: ${id} (${empresa.slug}).`);
      res.status(204).end();
    } catch (error) {
      responderErro(res, error, 'Falha ao excluir a empresa.');
    }
  });

  // Suporte: abre o painel da empresa como o administrador dela (o dono primeiro), por 1 hora.
  // Fica na auditoria da própria empresa, com o e-mail de quem entrou
  router.post('/empresas/:id/acessar', async (req, res) => {
    try {
      const empresa = await prismaSistema.empresa.findUnique({ where: { id: req.params.id }, select: { id: true, slug: true, status: true, trialAte: true } });
      if (!empresa) throw new HttpError(404, 'Empresa não encontrada.');
      if (empresaSuspensa(empresa)) throw new HttpError(409, empresa.status === 'trial' ? 'O teste desta empresa terminou: mude o prazo em Status antes de entrar no painel dela.' : 'Reative a empresa antes de entrar no painel dela.');
      const admin = await prismaSistema.colaborador.findFirst({
        where: { empresaId: empresa.id, ativo: true, papel: { in: ['supervisor', 'admin'] } }, orderBy: [{ proprietario: 'desc' }, { nome: 'asc' }],
        select: { id: true, nome: true, email: true, usuario: true, papel: true, especialidade: true, diasTrabalho: true, versaoToken: true },
      });
      if (!admin) throw new HttpError(409, 'Esta empresa não tem supervisor ativo.');
      const master = await prismaSistema.superAdmin.findUnique({ where: { id: (req as ReqMaster).superAdminId }, select: { email: true } });
      const token = assinarToken({ id: admin.id, papel: admin.papel as Papel, suporte: master?.email ?? 'super-admin' }, admin.versaoToken, 3600);
      // Registro antes da sessão: sem trilha, não entra
      await auditar(empresa.id, 'acesso_suporte', null, { superAdmin: master?.email ?? null, comoUsuario: admin.email ?? admin.usuario ?? admin.id });
      gravarCookieSessao(res, token);
      const { versaoToken: _v, ...usuario } = admin;
      res.json({ usuario: { ...usuario, trocarSenha: false, empresaSlug: empresa.slug }, expiraEm: Date.now() + 3600 * 1000, csrf: tokenCsrfDaSessao(token) });
    } catch (error) {
      responderErro(res, error, 'Falha ao abrir o painel da empresa.');
    }
  });

  router.post('/empresas/:id/suspender', async (req, res) => {
    try {
      res.json(await editar(req.params.id, { status: 'suspensa' }, 'suspender'));
    } catch (error) {
      responderErro(res, error, 'Falha ao suspender.');
    }
  });

  router.post('/empresas/:id/reativar', async (req, res) => {
    try {
      // Quem estava em teste volta ao teste, com o prazo que tinha (vira cliente só pelo "Converter em cliente")
      const antes = await prismaSistema.empresa.findUnique({ where: { id: req.params.id }, select: { trialAte: true } });
      // Voltaria bloqueada: dizer isso em vez de "reativada"
      if (antes?.trialAte && antes.trialAte.getTime() < Date.now()) throw new HttpError(409, 'O teste desta empresa já terminou. Em Status, mude o prazo do teste ou converta em cliente.');
      res.json(await editar(req.params.id, { status: antes?.trialAte ? 'trial' : 'ativa' }, 'reativar'));
    } catch (error) {
      responderErro(res, error, 'Falha ao reativar.');
    }
  });

  router.post('/empresas/:id/resetar-senha', async (req, res) => {
    try {
      const dono = await prismaSistema.colaborador.findFirst({ where: { empresaId: req.params.id, proprietario: true }, select: { id: true } });
      if (!dono) throw new HttpError(404, 'Proprietário não encontrado.');
      const senha = senhaProvisoria();
      await prismaSistema.colaborador.update({ where: { id: dono.id }, data: { senha: await bcrypt.hash(senha, 10), trocarSenha: true, ativo: true, ...INVALIDAR_SESSOES } });
      eventos.encerrarSessoesDoUsuario(dono.id);
      await auditar(req.params.id, 'senha_proprietario', null, { senhaProvisoria: true });
      console.log(`[MASTER] Senha provisória do proprietário da empresa ${req.params.id} redefinida.`);
      res.json({ senhaProvisoria: senha });
    } catch (error) {
      responderErro(res, error, 'Falha ao redefinir a senha.');
    }
  });

  return router;
}
