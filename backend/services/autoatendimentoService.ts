import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { HttpError } from '../lib/http';
import { transacaoComTravas, travarAgenda, travarChave } from '../lib/transacao';
import { redisService } from './redisService';
import { MENSAGEM_RECUSA_NEUTRA, excedeLimiteFuturos, telefoneBloqueado } from './antiTroteService';

// Recusa do anti-trote (bloqueio ou teto de reservas futuras): a rota solta o horário segurado
export const CODIGO_RECUSA_TOTEM = 'recusa-totem';
import {
  blocosDoIntervalo,
  chaveTravaProfissional,
  chaveVagaSala,
  validarDisponibilidadeProfissional,
  vagasLivresSala,
  type DbOuTransacao,
} from './agendaService';
import { DURACAO_PADRAO_MIN, duracaoTotal, instanteNoFuso } from '../../shared/agenda';
import { versaoConsentimentoValida } from '../../shared/consentimento';
import { PREFIXO_TOTEM } from '../../shared/anamnese';
import { lerRespostas, resumoTexto, type ItemFicha } from '../../shared/formularioAnamnese';
import { criarFicha, listarCampos } from './formularioService';
import {
  LIMITE_OBSERVACAO,
  MENSAGEM_CPF_INVALIDO,
  MENSAGEM_TELEFONE_INVALIDO,
  apenasDigitos,
  cpfValido,
  normalizarNome,
  semSufixoDoTotem,
  normalizarTelefone,
  telefoneValido,
  variantesTelefone,
} from '../../shared/validadores';

// Regras de negócio do totem (reserva, confirmação e configuração), separadas das rotas HTTP

import { PAPEIS_ATENDIMENTO } from '../lib/usuarios';
import { NOME_CLIENTE_REMOVIDO, travarNomeCliente } from '../lib/clientes';
import { comissaoProporcional, valorDosServicos } from '../lib/valores';
import { ORIGEM_TOTEM } from '../lib/privacidade';

export { PAPEIS_ATENDIMENTO };
// Prazo para o gateway confirmar um pagamento online antes de o horário voltar para a grade
export const PRAZO_PAGAMENTO_MINUTOS = 30;

type ServicoResumo = { id: string; duracao: number | null; tempoHigienizacaoMin: number | null; preco: number; precoPorPessoa?: boolean };
type ServicoParticipacao = { minPessoas: number; maxPessoas: number; profissionalPorPessoa: boolean; usaSala: boolean };

const MENSAGEM_SO_UM_GRUPO = 'Serviços para mais de uma pessoa são reservados sozinhos. Escolha apenas esse serviço ou fale com a recepção.';

// Quantas pessoas vêm: só um serviço de casal/grupo define a faixa; os demais são sempre de 1 pessoa
export const lerPessoas = (servicos: ServicoParticipacao[], valor: unknown) => {
  const grupo = servicos.find((s) => s.maxPessoas > 1);
  if (!grupo) return 1;
  if (servicos.length > 1) throw new HttpError(400, MENSAGEM_SO_UM_GRUPO);
  const pessoas = valor === undefined || valor === '' ? grupo.minPessoas : Number(valor);
  if (!Number.isInteger(pessoas) || pessoas < grupo.minPessoas || pessoas > grupo.maxPessoas) {
    throw new HttpError(400, `Este serviço é para ${grupo.minPessoas === grupo.maxPessoas ? grupo.minPessoas : `${grupo.minPessoas} a ${grupo.maxPessoas}`} pessoas.`);
  }
  return pessoas;
};

// Quantos profissionais livres o horário precisa, e se precisa de sala
export const regrasDaReserva = (servicos: ServicoParticipacao[], pessoas: number) => ({
  pessoas,
  profissionais: servicos.some((s) => s.profissionalPorPessoa) ? pessoas : 1,
  usaSala: servicos.some((s) => s.usaSala),
});
export type RegrasReserva = ReturnType<typeof regrasDaReserva>;

// Total dividido entre os agendamentos de uma reserva, em centavos (a sobra vai para os primeiros)
export const dividirValor = (total: number, partes: number) => {
  const totalCentavos = Math.round(total * 100);
  const base = Math.floor(totalCentavos / partes);
  const sobra = totalCentavos - base * partes;
  return Array.from({ length: partes }, (_, i) => (base + (i < sobra ? 1 : 0)) / 100);
};

export type Acompanhante = { nome: string; cpf: string };

// Nome (mesma regra de quem reserva: só letras, 3 a 120) e CPF válido de cada acompanhante, sem CPF repetido
export const lerAcompanhantes = (valor: unknown, quantos: number, cpfTitular: string | null): Acompanhante[] => {
  if (quantos <= 0) return [];
  const lista = (Array.isArray(valor) ? valor : []).map((v) => {
    const item = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    return { nome: typeof item.nome === 'string' ? item.nome.replace(/\s+/g, ' ').trim() : '', cpf: apenasDigitos(item.cpf) };
  });
  const quem = quantos === 1 ? 'de quem vem com você' : `de cada um dos ${quantos} acompanhantes`;
  if (lista.length !== quantos || lista.some((a) => a.nome.length < 3 || a.nome.length > 120 || !/^[\p{L}][\p{L} .'-]*$/u.test(a.nome))) {
    throw new HttpError(400, `Informe o nome completo ${quem} (só letras).`);
  }
  if (lista.some((a) => !cpfValido(a.cpf))) throw new HttpError(400, `Informe um CPF válido ${quem}.`);
  const cpfs = lista.map((a) => a.cpf);
  if (new Set(cpfs).size !== cpfs.length || (cpfTitular && cpfs.includes(cpfTitular))) {
    throw new HttpError(400, 'Cada pessoa precisa de um CPF diferente.');
  }
  return lista;
};

// Lê os IDs de serviço da query/corpo (lista, texto separado por vírgula ou ID único)
export const lerIdsServicos = (servicoIds: unknown, servicoId: unknown): string[] => {
  const lista = Array.isArray(servicoIds)
    ? servicoIds
    : typeof servicoIds === 'string' ? servicoIds.split(',') : typeof servicoId === 'string' ? [servicoId] : [];
  return Array.from(new Set(lista.map((id) => String(id).trim()).filter(Boolean))).slice(0, 10);
};

// Duração do atendimento em si, sem a higienização
export const duracaoProduto = (s: { duracao: number | null }) => s.duracao || DURACAO_PADRAO_MIN;

export const resumoServicos = (servicos: ServicoResumo[], pessoas = 1) => {
  const duracaoTotalSlot = duracaoTotal(servicos);
  const duracaoTotalProdutos = servicos.reduce((soma, s) => soma + duracaoProduto(s), 0);
  const porPessoa = servicos.some((s) => s.precoPorPessoa);
  return {
    duracaoTotalProdutos,
    bufferHigienizacao: duracaoTotalSlot - duracaoTotalProdutos,
    duracaoTotalSlot,
    valorTotal: porPessoa ? Math.round(valorDosServicos(servicos) * pessoas * 100) / 100 : valorDosServicos(servicos),
  };
};

const cpfFormatado = (cpf: string) => cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');

// Identificação rápida: o que foi digitado vale como CPF (se for um CPF válido) e/ou telefone (se for um telefone válido)
export const documentoValido = (valor: unknown) => {
  const digitos = apenasDigitos(valor);
  return (digitos.length === 11 && cpfValido(digitos)) || telefoneValido(digitos);
};

/**
 * Cadastro ativo pelo CPF ou telefone digitado. Mais de um (telefone da família, por exemplo) não é escolhido no
 * escuro: vale como não encontrado e a pessoa preenche os dados, como cliente nova.
 */
export const clienteDoDocumento = async (db: DbOuTransacao, valor: unknown) => {
  const digitos = apenasDigitos(valor);
  const ou: Prisma.ClienteWhereInput[] = [];
  if (digitos.length === 11 && cpfValido(digitos)) ou.push({ cpf: { in: [digitos, cpfFormatado(digitos)] } });
  if (telefoneValido(digitos)) ou.push({ telefone: { in: variantesTelefone(digitos) } });
  if (ou.length === 0) return null;
  const achados = await db.cliente.findMany({ where: { removidoEm: null, OR: ou }, take: 2, select: { id: true, nome: true, telefone: true } });
  return achados.length === 1 ? achados[0] : null;
};

// consentimentoEm/consentimentoVersao: só lerClienteTotem preenche, depois de conferir a autorização do cliente
export type ClienteTotem = {
  nome: string; telefone: string; cpf: string | null; observacoesSaude: string;
  consentimentoEm: Date; consentimentoVersao: string;
  // Respostas do formulário configurável, já validadas (ficha do totem); sem ela, só a linha de texto antiga
  ficha?: { itens: ItemFicha[]; versao: number };
  // Identificação rápida: só o CPF/telefone (dígitos) de um cadastro existente; nome e telefone vêm do banco
  documento?: string;
};

// A tela atual não deixa enviar sem a caixa marcada: quem chega aqui é um totem aberto desde antes da caixa existir
export const MENSAGEM_CONSENTIMENTO_AUSENTE = 'Esta tela está desatualizada. Recarregue a página do totem e marque a autorização de uso dos dados para concluir a reserva.';

// Valida os dados do cliente digitados no totem
export const lerClienteTotem = (entrada: unknown): ClienteTotem => {
  const cliente = (entrada && typeof entrada === 'object' ? entrada : {}) as Record<string, unknown>;
  const nome = typeof cliente.nome === 'string' ? cliente.nome.replace(/\s+/g, ' ').trim() : '';
  const telefone = normalizarTelefone(cliente.telefone);
  const cpf = cliente.cpf ? apenasDigitos(cliente.cpf) : '';
  const observacoesSaude = typeof cliente.observacoesSaude === 'string' ? cliente.observacoesSaude.trim() : '';
  // Dado de saúde só com consentimento específico e registrado (LGPD art. 11): sem ele, ou com versão desconhecida, a reserva não é criada
  const versao = cliente.consentimentoVersao;
  if (cliente.consentimento !== true || !versaoConsentimentoValida(versao)) {
    throw new HttpError(400, MENSAGEM_CONSENTIMENTO_AUSENTE);
  }
  if (observacoesSaude.length > LIMITE_OBSERVACAO) throw new HttpError(400, `As observações de saúde devem ter no máximo ${LIMITE_OBSERVACAO} caracteres.`);
  if (typeof cliente.documento === 'string' && cliente.documento) {
    if (!documentoValido(cliente.documento)) throw new HttpError(400, 'Informe um CPF ou telefone válido.');
    return { nome: '', telefone: '', cpf: null, observacoesSaude, consentimentoEm: new Date(), consentimentoVersao: versao, documento: apenasDigitos(cliente.documento) };
  }

  if (nome.length < 3 || nome.length > 120) throw new HttpError(400, 'Informe seu nome completo (3 a 120 caracteres).');
  if (!/^[\p{L}][\p{L} .'-]*$/u.test(nome)) throw new HttpError(400, 'O nome deve conter apenas letras.');
  if (normalizarNome(nome) === normalizarNome(NOME_CLIENTE_REMOVIDO)) throw new HttpError(400, 'Informe o seu nome completo.');
  if (!telefoneValido(telefone)) throw new HttpError(400, MENSAGEM_TELEFONE_INVALIDO);
  if (cpf && !cpfValido(cpf)) throw new HttpError(400, `${MENSAGEM_CPF_INVALIDO} Ou deixe o campo em branco.`);
  return { nome, telefone, cpf: cpf || null, observacoesSaude, consentimentoEm: new Date(), consentimentoVersao: versao };
};

export const validarConfigAutoatendimento = (entrada: unknown) => {
  const body = (entrada && typeof entrada === 'object' ? entrada : {}) as Record<string, unknown>;
  const dados: Record<string, unknown> = {};
  const inteiro = (campo: string, min: number, max: number) => {
    if (body[campo] === undefined) return;
    const valor = Number(body[campo]);
    if (!Number.isInteger(valor) || valor < min || valor > max) throw new HttpError(400, `O campo ${campo} deve ser um número inteiro entre ${min} e ${max}.`);
    dados[campo] = valor;
  };
  for (const campo of ['ativo', 'exigirPagamento', 'permitirCancelamento']) {
    if (body[campo] === undefined) continue;
    if (typeof body[campo] !== 'boolean') throw new HttpError(400, `O campo ${campo} deve ser verdadeiro ou falso.`);
    dados[campo] = body[campo];
  }
  if (body.percentualSinal !== undefined) {
    const valor = Number(body.percentualSinal);
    if (!Number.isFinite(valor) || valor < 0 || valor > 100) throw new HttpError(400, 'O percentual do sinal deve estar entre 0 e 100.');
    dados.percentualSinal = valor;
  }
  // Reserva temporária curta: cada uma trava profissional e sala, então um teto alto facilita travar a agenda
  inteiro('tempoLockMinutos', 2, 20);
  inteiro('tempoMinimoCancelamentoHoras', 0, 168);
  inteiro('limiteAgendamentosFuturos', 0, 50);
  for (const campo of ['instrucoesCheckin', 'mensagemBoasVindas']) {
    const valor = body[campo];
    if (valor === undefined) continue;
    if (typeof valor !== 'string' || valor.length > 500) throw new HttpError(400, `O campo ${campo} deve ter no máximo 500 caracteres.`);
    dados[campo] = valor.trim();
  }
  return dados;
};

/**
 * Profissionais (um, ou um por pessoa) e sala (só se algum serviço usa) livres no horário. Os sugeridos pelo
 * front passam pelas mesmas checagens dos demais.
 */
export const escolherProfissionalESala = async (
  inicio: Date,
  servicos: Parameters<typeof validarDisponibilidadeProfissional>[3],
  duracaoMin: number,
  preferencia: { terapeutaIds?: unknown; terapeutaId?: unknown; salaId?: unknown },
  regras: RegrasReserva,
) => {
  // terapeutaId: totem aberto antes desta versão
  const sugeridos = (Array.isArray(preferencia.terapeutaIds) ? preferencia.terapeutaIds : [preferencia.terapeutaId])
    .filter((id): id is string => typeof id === 'string' && id !== '');
  const salaId = typeof preferencia.salaId === 'string' && preferencia.salaId ? preferencia.salaId : undefined;

  const candidatos = await prisma.colaborador.findMany({
    where: { ativo: true, papel: { in: PAPEIS_ATENDIMENTO }, ...(sugeridos.length > 0 ? { id: { in: sugeridos } } : {}) },
    orderBy: { nome: 'asc' },
  });
  const terapeutas: typeof candidatos = [];
  for (const colab of candidatos) {
    if (terapeutas.length === regras.profissionais) break;
    if (!(await validarDisponibilidadeProfissional(prisma, colab.id, inicio, servicos, { origem: 'totem' }))) terapeutas.push(colab);
  }
  if (terapeutas.length < regras.profissionais) return { erro: 'Este horário acabou de ficar indisponível. Por favor, escolha outro.' } as const;
  if (!regras.usaSala) return { terapeutas, sala: null };

  const salas = await prisma.sala.findMany({ where: { ativa: true, ...(salaId ? { id: salaId } : {}) }, orderBy: { numero: 'asc' } });
  for (const s of salas) {
    if ((await vagasLivresSala(prisma, s, inicio, duracaoMin)) >= regras.pessoas) return { terapeutas, sala: s };
  }
  return { erro: 'Todas as salas estão ocupadas neste horário. Por favor, escolha outro.' } as const;
};

/**
 * Trava atômica de todos os blocos de 30 min ocupados (profissional + sala); desfaz tudo se algum falhar.
 * Retorna as chaves travadas, ou null se outro cliente pegou o horário.
 */
export const travarHorario = async (
  data: string, inicioMin: number, duracaoMin: number, terapeutaIds: string[],
  sala: { id: string; capacidade: number; pessoas: number } | null, sessionToken: string, ttlSegundos: number,
) => {
  const blocos = blocosDoIntervalo(inicioMin, inicioMin + duracaoMin);
  const adquiridas: string[] = [];
  const desfazer = async () => {
    for (const k of adquiridas) await redisService.releaseLock(k, sessionToken);
    return null;
  };
  for (const chave of blocos.flatMap((t) => terapeutaIds.map((id) => chaveTravaProfissional(data, t, id)))) {
    if (!(await redisService.acquireLock(chave, ttlSegundos, sessionToken))) return desfazer();
    adquiridas.push(chave);
  }
  // Sala: uma vaga por pessoa em cada bloco, entre as vagas que ainda não têm dono
  for (const t of blocos.filter(() => sala)) {
    let obtidas = 0;
    for (let vaga = 0; sala && vaga < sala.capacidade && obtidas < sala.pessoas; vaga += 1) {
      const chave = chaveVagaSala(data, t, sala.id, vaga);
      if (await redisService.acquireLock(chave, ttlSegundos, sessionToken)) {
        adquiridas.push(chave);
        obtidas += 1;
      }
    }
    if (sala && obtidas < sala.pessoas) return desfazer();
  }
  return adquiridas;
};

export const liberarReserva = async (sessionToken: string, sessao: { lockKeys?: string[] }) => {
  for (const chave of sessao.lockKeys ?? []) await redisService.releaseLock(chave, sessionToken);
  await redisService.deleteKey(`reserva:${sessionToken}`);
};

// Como a reserva será paga: online (aguarda o gateway), no local, ou sem custo (nada a cobrar)
export const calcularCobranca = (
  sessao: { exigirPagamento?: boolean; valorTotal: number; valorSinal: number },
  tipoPagamento: 'sinal' | 'integral',
) => {
  const valorOnline = tipoPagamento === 'integral' ? sessao.valorTotal : sessao.valorSinal;
  const comPagamentoOnline = sessao.exigirPagamento !== false && valorOnline > 0;
  if (comPagamentoOnline) {
    return { comPagamentoOnline, valorACobrar: valorOnline, statusPagamento: 'aguardando_pagamento', rotuloVoucher: 'aguardando_pagamento' } as const;
  }
  return sessao.valorTotal > 0
    ? { comPagamentoOnline, valorACobrar: 0, statusPagamento: 'pendente_no_local', rotuloVoucher: 'A Pagar na Recepção' } as const
    : { comPagamentoOnline, valorACobrar: 0, statusPagamento: 'sem_custo', rotuloVoucher: 'Sem custo' } as const;
};

export type Cobranca = ReturnType<typeof calcularCobranca>;

// Reserva temporária do totem guardada no Redis entre a escolha do horário e a confirmação
export type SessaoReservaTotem = {
  sessionToken: string;
  servicoIds: string[];
  servicosNomes: string[];
  servicoNome: string;
  servicoId: string;
  data: string;
  horario: string;
  // Primeiro profissional (o do agendamento principal); terapeutaIds tem todos, um por pessoa quando o serviço pede
  terapeutaId: string;
  terapeutaIds: string[];
  // Sem sala quando nenhum serviço usa
  salaId: string | null;
  terapeutaNome: string;
  salaNome: string;
  pessoas: number;
  // Nomes de acompanhantes a pedir na identificação (0 = não pede)
  acompanhantesPedidos: number;
  duracao: number;
  bufferHigienizacao: number;
  duracaoTotalSlot: number;
  valorTotal: number;
  valorSinal: number;
  exigirPagamento: boolean;
  percentualSinal: number;
  instrucoesCheckin: string | null;
  tempoLockMinutos: number;
  lockKeys: string[];
  lockExpiresAt: number;
  // Preenchidos pelo gateway de pagamento, quando houver integração (ver configService.gatewayPagamento)
  pixCopiaECola?: string;
  pixQrCode?: string;
  cartaoOnlineDisponivel?: boolean;
  /** Referência enviada ao gateway e devolvida no webhook (não é o sessionToken) */
  referenciaPagamento?: string;
};

type SessaoReserva = Pick<SessaoReservaTotem, 'servicoIds' | 'data' | 'horario' | 'terapeutaId' | 'salaId' | 'valorTotal' | 'referenciaPagamento'>
  & Partial<Pick<SessaoReservaTotem, 'terapeutaIds' | 'pessoas'>>;

// Acompanhante pelo CPF: cadastro existente é só vinculado (nada dele volta para a tela, e a resposta é a mesma de um
// cadastro novo); sem cadastro, cria um com nome e CPF. Nome já usado por outra pessoa ganha sufixo interno, como no titular
const clienteDoAcompanhante = async (tx: Prisma.TransactionClient, acompanhante: Acompanhante, ocupados: Set<string>) => {
  await travarChave(tx, `cpf:${acompanhante.cpf}`);
  // Só reaproveita quando o nome também confere: o CPF digitado por outra pessoa não liga o cadastro de alguém a um
  // atendimento que ela não marcou (nome diferente ganha um cadastro à parte, como o titular)
  const mesmoCpf = await tx.cliente.findMany({ where: { removidoEm: null, cpf: { in: [acompanhante.cpf, cpfFormatado(acompanhante.cpf)] } }, select: { id: true, nome: true } });
  const existente = mesmoCpf.find((c) => normalizarNome(semSufixoDoTotem(c.nome)) === normalizarNome(acompanhante.nome));
  if (existente) return existente.id;
  const base = acompanhante.nome.slice(0, 95).trimEnd();
  let nome = acompanhante.nome;
  for (let tentativa = 1; ocupados.has(normalizarNome(nome)); tentativa += 1) {
    nome = `${base} (CPF final ${acompanhante.cpf.slice(-2)})${tentativa > 1 ? ` ${tentativa}` : ''}`;
  }
  await travarNomeCliente(tx, normalizarNome(nome));
  ocupados.add(normalizarNome(nome));
  return (await tx.cliente.create({ data: { nome, cpf: acompanhante.cpf }, select: { id: true } })).id;
};

/**
 * Cria o agendamento de uma reserva do totem, revalidando o horário no banco (a recepção pode ter usado
 * o horário enquanto o cliente preenchia os dados).
 *
 * Cadastro existente é reaproveitado quando nome e telefone conferem (e o CPF também, se os dois lados o têm).
 * Quem está no totem não provou ser o dono do cadastro: por isso nada da ficha é mostrado, nenhuma resposta
 * revela agenda dele, a anamnese digitada não entra na ficha de um cadastro existente (só no agendamento; num
 * cadastro novo vai também para a ficha) e a ficha só abre após o check-in na recepção.
 */
export const criarAgendamentoTotem = async (
  sessao: SessaoReserva,
  cliente: ClienteTotem,
  opcoes: { sessionToken: string; cobranca: Cobranca; metodoPagamento: string; acompanhantes?: Acompanhante[]; limiteFuturos?: number },
) => {
  // Sessão gravada antes desta versão (reserva em andamento durante a atualização): um profissional
  const terapeutaIds = sessao.terapeutaIds?.length ? sessao.terapeutaIds : [sessao.terapeutaId];
  const servicos = await prisma.servico.findMany({ where: { id: { in: sessao.servicoIds }, ativo: true } });
  if (servicos.length !== sessao.servicoIds.length) throw new HttpError(409, 'Um dos serviços escolhidos saiu do catálogo. Escolha os serviços novamente.');
  const inicio = instanteNoFuso(sessao.data, sessao.horario);
  // A declaração do cliente fica numa linha só: é a linha inteira que a regra de forja (shared/anamnese.ts) protege.
  // O \s do JS não cobre o NEL (U+0085), que a regra de linha do shared conta como quebra
  const observacao = cliente.observacoesSaude
    ? `${PREFIXO_TOTEM}${sessao.data}]: ${cliente.observacoesSaude.replace(/[\s\u0085]+/g, ' ').trim()}`
    : null;

  return transacaoComTravas(async (tx) => {
    // Em ordem: duas reservas de casal com os mesmos profissionais não travam uma à outra
    for (const id of [...terapeutaIds].sort()) await travarAgenda(tx, id);
    // Sala só é ocupada pelo totem: a trava dela serializa duas reservas de profissionais diferentes na mesma sala
    if (sessao.salaId) await travarChave(tx, `sala:${sessao.salaId}`);

    for (const id of terapeutaIds) {
      const indisponivel = await validarDisponibilidadeProfissional(tx, id, inicio, servicos, { sessaoPropria: opcoes.sessionToken, origem: 'totem' });
      if (indisponivel) throw new HttpError(409, 'Este horário acabou de ser ocupado. Por favor, escolha outro horário.');
    }
    const sala = sessao.salaId ? await tx.sala.findUnique({ where: { id: sessao.salaId }, select: { id: true, capacidade: true } }) : null;
    if (sala && (await vagasLivresSala(tx, sala, inicio, duracaoTotal(servicos), { sessaoPropria: opcoes.sessionToken })) < (sessao.pessoas ?? 1)) {
      throw new HttpError(409, 'A sala deste horário acabou de ser ocupada. Por favor, escolha outro horário.');
    }

    // Além do limite por dispositivo/IP (em /reservar-slot), há teto de reservas futuras e bloqueio pelo telefone (abaixo).
    // As duas recusas usam a mesma mensagem neutra (nada revela reservas ou bloqueio do número). Sem código por SMS,
    // quem digita o número de outra pessoa pode esbarrar no teto dela: aceito como custo do anti-trote.
    // Cliente que volta é reconhecida por nome + telefone, e pelo CPF quando os dois lados o têm. Nada é recusado
    // (homônimo com outro telefone, CPF divergente): a recusa revelaria se o nome ou o CPF já estão cadastrados.
    // Quem não confere ganha um cadastro à parte, com sufixo interno, para não ligar a reserva (e, no check-in, a
    // ficha) à pessoa errada nem quebrar a unicidade de nomes; a recepção unifica se for a mesma pessoa.
    // O sufixo leva só os 2 últimos dígitos do telefone, o mesmo que a máscara de privacidade mostra.
    const base = cliente.nome.slice(0, 95).trimEnd();
    const nomesAceitos = [normalizarNome(cliente.nome), normalizarNome(base)];
    let existente: { id: string; telefone?: string | null } | undefined;
    if (cliente.documento) {
      // Identificação rápida: o cadastro é relido aqui (a tela só soube que existe); sumiu ou ficou ambíguo, a pessoa preenche os dados
      existente = (await clienteDoDocumento(tx, cliente.documento)) ?? undefined;
      if (!existente) throw new HttpError(409, 'Não encontramos o cadastro deste CPF ou telefone e o horário foi liberado. Escolha o horário de novo e preencha seus dados.', 'documento-nao-encontrado');
    } else {
      // Antes da busca por telefone: o mesmo envio repetido (duas abas, nova tentativa) acha o cadastro do primeiro
      for (const n of [...new Set(nomesAceitos)].sort()) await travarNomeCliente(tx, n);
      const nomeBase = (n: string) => normalizarNome(semSufixoDoTotem(n));
      const mesmoCpf = (c: { cpf: string | null }) => !!c.cpf && !!cliente.cpf && apenasDigitos(c.cpf) === cliente.cpf;
      const candidatos = (await tx.cliente.findMany({ where: { removidoEm: null, telefone: { in: variantesTelefone(cliente.telefone) } } }))
        .filter((c) => nomesAceitos.includes(nomeBase(c.nome)) && (!c.cpf || !cliente.cpf || mesmoCpf(c)));
      // Mais de um (o original e um à parte): primeiro o do mesmo CPF, depois o de nome sem sufixo
      existente = candidatos.find(mesmoCpf) ?? candidatos.find((c) => normalizarNome(c.nome) === nomesAceitos[0]) ?? candidatos[0];
    }
    if (existente) {
      // A exclusão trava o nome com sufixo, não o nome digitado: a trava do cadastro garante que ele ainda está ativo
      await travarChave(tx, `cliente:${existente.id}`);
      if (!(await tx.cliente.findFirst({ where: { id: existente.id, removidoEm: null }, select: { id: true } }))) existente = undefined;
    }
    // Anti-trote, pelo telefone (o do cadastro na identificação rápida): o nome digitado não importa. A trava do
    // telefone faz duas confirmações simultâneas do mesmo número contarem uma depois da outra
    const telefoneReserva = apenasDigitos(cliente.documento ? existente?.telefone : cliente.telefone);
    if (telefoneReserva) await travarChave(tx, `telefone:${telefoneReserva}`);
    const cadastroBloqueado = !!existente && !!(await tx.cliente.findFirst({ where: { id: existente.id, bloqueadoAutoatendimento: true }, select: { id: true } }));
    if (cadastroBloqueado || await telefoneBloqueado(tx, telefoneReserva)) throw new HttpError(403, MENSAGEM_RECUSA_NEUTRA, CODIGO_RECUSA_TOTEM);
    if (telefoneReserva && await excedeLimiteFuturos(tx, telefoneReserva, opcoes.limiteFuturos ?? 0)) {
      // Mesma recusa do bloqueio: a resposta não diz que o telefone já tem horários marcados
      throw new HttpError(403, MENSAGEM_RECUSA_NEUTRA, CODIGO_RECUSA_TOTEM);
    }
    // Uma leitura só da carteira, feita sempre: com um laço consulta-por-nome, uma cadeia longa de homônimos
    // ("... 2", "... 3", ...) seguraria a agenda do profissional, e o tempo de resposta diria se o nome já é cliente
    const ocupados = new Set((await tx.cliente.findMany({ where: { removidoEm: null }, select: { nome: true } })).map((c) => normalizarNome(c.nome)));
    let nomeCadastro = cliente.nome;
    if (!existente) {
      const sufixoBase = `${base} (tel. final ${cliente.telefone.slice(-2)})`;
      for (let tentativa = 1; ocupados.has(normalizarNome(nomeCadastro)); tentativa += 1) {
        nomeCadastro = tentativa === 1 ? sufixoBase : `${sufixoBase} ${tentativa}`;
      }
    }
    const dbCliente = existente
      // Com o formulário novo, a ficha do cadastro novo é a FichaPreenchida: a linha de texto fica só no agendamento
      // (repetida na observação do cliente, apareceria duas vezes na ficha da equipe)
      ?? await tx.cliente.create({ data: { nome: nomeCadastro, telefone: cliente.telefone, cpf: cliente.cpf, observacao: cliente.ficha?.itens.length ? null : observacao } });
    const gravarFicha = async (agendamentoId: string) => {
      if (!cliente.ficha || cliente.ficha.itens.length === 0) return;
      // Cadastro existente: fica só no agendamento (mesma regra da linha de texto acima)
      await criarFicha(tx, { clienteId: dbCliente.id, agendamentoId, canal: 'totem', itens: cliente.ficha.itens, versao: cliente.ficha.versao, vinculadaAoCliente: !existente,
        consentimento: { em: cliente.consentimentoEm, versao: cliente.consentimentoVersao } });
    };
    // De propósito, o totem NÃO recusa horário sobreposto de cliente que já existe (a agenda interna recusa): qualquer
    // recusa, mesmo com a mensagem de horário ocupado, diria a quem sabe nome e telefone de alguém que essa pessoa
    // tem atendimento naquela hora. A sobreposição aparece na agenda e a recepção resolve no check-in.

    const acompanhanteIds: string[] = [];
    for (const a of opcoes.acompanhantes ?? []) acompanhanteIds.push(await clienteDoAcompanhante(tx, a, ocupados));

    // Um profissional por pessoa: um agendamento para cada, com o valor dividido (relatório por profissional certo)
    const valores = dividirValor(sessao.valorTotal, terapeutaIds.length);
    const comum = {
      data: inicio,
      status: 'scheduled',
      clienteId: dbCliente.id,
      salaId: sessao.salaId,
      statusPagamento: opcoes.cobranca.statusPagamento,
      // Sem confirmação do gateway até este prazo, a limpeza automática cancela e libera o horário (todos da reserva)
      lockExpiresAt: opcoes.cobranca.comPagamentoOnline ? new Date(Date.now() + PRAZO_PAGAMENTO_MINUTOS * 60_000) : null,
      metodoPagamento: opcoes.cobranca.comPagamentoOnline ? opcoes.metodoPagamento : 'presencial_no_local',
      reservaOrigem: ORIGEM_TOTEM,
      consentimentoDadosEm: cliente.consentimentoEm,
      consentimentoVersao: cliente.consentimentoVersao,
      observacoesSaude: cliente.observacoesSaude || null,
      quantidadePessoas: sessao.pessoas ?? 1,
      servicos: { connect: servicos.map((s) => ({ id: s.id })) },
      acompanhantes: { connect: acompanhanteIds.map((id) => ({ id })) },
    };
    const agendamento = await tx.agendamento.create({
      data: {
        ...comum,
        colaboradorId: terapeutaIds[0],
        valorTotal: valores[0],
        // Proporcional ao valor da reserva (o preço de quando o cliente escolheu), mesma regra da agenda interna
        valorComissao: comissaoProporcional(valores[0], servicos),
        // O sinal e a cobrança ficam só no principal
        valorSinal: opcoes.cobranca.valorACobrar,
        reservaToken: opcoes.sessionToken,
        referenciaPagamento: sessao.referenciaPagamento ?? null,
      } satisfies Prisma.AgendamentoUncheckedCreateInput,
    });
    for (let i = 1; i < terapeutaIds.length; i += 1) {
      await tx.agendamento.create({
        data: {
          ...comum,
          colaboradorId: terapeutaIds[i],
          // O profissional de cada acompanhante tem ele como cliente do atendimento
          clienteId: acompanhanteIds[i - 1] ?? dbCliente.id,
          valorTotal: valores[i],
          valorComissao: comissaoProporcional(valores[i], servicos),
          valorSinal: 0,
          reservaPrincipalId: agendamento.id,
        } satisfies Prisma.AgendamentoUncheckedCreateInput,
      });
    }
    await gravarFicha(agendamento.id);
    return agendamento;
  });
};

/**
 * Valida as respostas do formulário enviadas pelo totem (só campos visíveis no totem) e monta a linha de texto
 * antiga a partir delas, para quem ainda lê Agendamento.observacoesSaude. Sem "respostas" (totem aberto antes
 * desta versão), o texto digitado segue como antes.
 */
export const aplicarFichaDoTotem = async (cliente: ClienteTotem, respostas: unknown): Promise<ClienteTotem> => {
  if (respostas === undefined) return cliente;
  const { campos, versao } = await listarCampos();
  const { itens, erro } = lerRespostas(campos, respostas, 'totem');
  if (erro) throw new HttpError(400, erro);
  const observacoesSaude = resumoTexto(itens).slice(0, LIMITE_OBSERVACAO);
  return { ...cliente, observacoesSaude, ficha: { itens, versao } };
};

