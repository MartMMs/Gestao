// Auto-cadastro do teste grátis (página /kore): regras puras + a criação da empresa. Segue os mesmos passos da criação
// pelo /master (criarEmpresa).
import bcrypt from 'bcryptjs';
import type { Prisma } from '@prisma/client';
import { prismaSistema } from '../db';
import { HttpError } from '../lib/http';
import { criarEmpresa } from './criarEmpresa';
import { PLANOS_CATALOGO } from './planoService';
import { invalidarEmpresa } from './tenantService';
import { SEGMENTOS, ehSegmento, type CodigoSegmento } from '../../shared/segmento';
import { slugDoNome } from '../../shared/slug';
import { validarSenha } from '../../shared/senha';
import { emailValido } from '../../shared/clientes';
import { normalizarTelefone, telefoneValido } from '../../shared/validadores';
import { VERSAO_TERMOS } from '../../shared/documentosLegais';

export const DIAS_TRIAL = 14;
export const MENSAGEM_EMAIL_EM_USO = 'Este e-mail já tem uma conta. Entre pelo login ou use outro e-mail.';

// Dois serviços por segmento para o painel e o link de agendamento não abrirem vazios (a empresa edita depois)
export const SERVICOS_INICIAIS: Record<CodigoSegmento, Array<{ nome: string; duracao: number; preco: number; icone: string }>> = {
  geral: [{ nome: 'Atendimento', duracao: 60, preco: 100, icone: 'event' }, { nome: 'Retorno', duracao: 30, preco: 60, icone: 'replay' }],
  beleza_barbearia: [{ nome: 'Corte de cabelo', duracao: 45, preco: 60, icone: 'content_cut' }, { nome: 'Barba', duracao: 30, preco: 40, icone: 'face' }],
  clinica_saude: [{ nome: 'Consulta', duracao: 50, preco: 200, icone: 'medical_services' }, { nome: 'Retorno', duracao: 30, preco: 120, icone: 'replay' }],
  spa_bemestar: [{ nome: 'Massagem relaxante', duracao: 60, preco: 150, icone: 'spa' }, { nome: 'Drenagem linfática', duracao: 60, preco: 140, icone: 'water_drop' }],
  estudio_fitness: [{ nome: 'Aula individual', duracao: 60, preco: 90, icone: 'fitness_center' }, { nome: 'Avaliação física', duracao: 45, preco: 80, icone: 'monitor_weight' }],
};

/** Primeiro link livre: base, base-2, base-3... (depois de 50 tentativas, um sufixo aleatório) */
export const slugLivre = async (base: string, emUso: (slug: string) => Promise<boolean>, aleatorio = () => Math.random().toString(36).slice(2, 8)) => {
  for (let i = 1; i <= 50; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (!(await emUso(slug))) return slug;
  }
  return `${base}-${aleatorio()}`;
};

export type DadosTrial = {
  nomeEmpresa: string; segmento: CodigoSegmento; nomeProprietario: string; email: string; whatsapp: string; senha: string; sozinho: boolean;
};

/** Valida o corpo do POST /api/publico/trial (400 com mensagem para a tela) */
export const lerTrial = (corpo: unknown): DadosTrial => {
  const b = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>;
  const texto = (v: unknown) => (typeof v === 'string' ? v.replace(/\p{Cf}/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim() : '');
  if (b.aceiteTermos !== true) throw new HttpError(400, 'Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.');
  const nomeEmpresa = texto(b.nomeEmpresa);
  const nomeProprietario = texto(b.nomeProprietario);
  const email = texto(b.email).toLowerCase();
  const whatsapp = normalizarTelefone(b.whatsapp);
  const senha = typeof b.senha === 'string' ? b.senha : '';
  if (nomeEmpresa.length < 2 || nomeEmpresa.length > 120) throw new HttpError(400, 'Informe o nome da empresa (2 a 120 caracteres).');
  if (nomeProprietario.length < 3 || nomeProprietario.length > 120) throw new HttpError(400, 'Informe o seu nome (3 a 120 caracteres).');
  if (!emailValido(email)) throw new HttpError(400, 'Informe um e-mail válido.');
  if (!telefoneValido(whatsapp)) throw new HttpError(400, 'Informe um WhatsApp válido com DDD.');
  const erroSenha = validarSenha(senha);
  if (erroSenha) throw new HttpError(400, erroSenha);
  return { nomeEmpresa, segmento: ehSegmento(b.segmento) ? b.segmento : 'geral', nomeProprietario, email, whatsapp, senha, sozinho: b.sozinho === true };
};

/** Dados da empresa do teste: plano start (solo se trabalha sozinho), 14 dias, WhatsApp desligado até o master liberar */
export const empresaDoTrial = (d: DadosTrial, slug: string, agora = new Date()) => {
  const planoCodigo = d.sozinho ? 'solo' : 'start';
  const { nome: planoNome, ...preset } = PLANOS_CATALOGO[planoCodigo];
  return {
    ...preset, planoCodigo, planoNome, nome: d.nomeEmpresa, slug, segmento: d.segmento,
    status: 'trial', trialAte: new Date(agora.getTime() + DIAS_TRIAL * 86_400_000),
    // Anti-spam: número novo disparando lembretes derruba a reputação do IP da VPS; o master libera depois
    moduloWhatsapp: false,
    termosAceitosEm: agora, termosVersao: VERSAO_TERMOS, contatoWhatsapp: d.whatsapp,
  } satisfies Prisma.EmpresaCreateInput;
};

export const criarEmpresaTrial = async (d: DadosTrial) => {
  const senhaHash = await bcrypt.hash(d.senha, 10);
  const tentar = () => prismaSistema.$transaction(async (tx) => {
    const slug = await slugLivre(slugDoNome(d.nomeEmpresa), async (s) => Boolean(await tx.empresa.findUnique({ where: { slug: s }, select: { id: true } })));
    const { empresa } = await criarEmpresa(tx, {
      empresa: empresaDoTrial(d, slug),
      configuracao: { modoSolo: d.sozinho, telefoneContato: d.whatsapp, emailContato: d.email },
      dono: { nome: d.nomeProprietario, email: d.email, senhaHash, trocarSenha: false },
      mensagemEmailEmUso: MENSAGEM_EMAIL_EM_USO,
    });
    await tx.servico.createMany({ data: SERVICOS_INICIAIS[d.segmento].map((s, ordem) => ({ ...s, ordem, empresaId: empresa.id })) });
    return empresa;
  });
  // Duas empresas de mesmo nome ao mesmo tempo disputam o link: quem perde tenta o próximo livre (só o e-mail repetido é erro)
  const comNovasTentativas = async (restantes: number): ReturnType<typeof tentar> => {
    try {
      return await tentar();
    } catch (erro) {
      const { code, meta } = erro as { code?: string; meta?: { target?: unknown } };
      if (restantes > 0 && code === 'P2002' && String(meta?.target ?? '').includes('slug')) return comNovasTentativas(restantes - 1);
      throw erro;
    }
  };
  const criada = await comNovasTentativas(5);
  await invalidarEmpresa(criada);
  return criada;
};
