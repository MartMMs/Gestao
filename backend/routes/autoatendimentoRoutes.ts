import { idEmpresa } from '../lib/contexto';
import { Router, Request } from 'express';
import crypto from 'node:crypto';
import { prisma, prismaSistema } from '../db';
import { definirEmpresa } from '../lib/contexto';
import { metaDaEmpresa } from '../services/tenantService';
import { config as ambiente } from '../env';
import { registrarAuditoria } from '../lib/auditoria';
import { valoresGravados } from '../lib/valores';
import { usuarioGerenciaAgenda, verificarSupervisorToken, verificarToken } from '../auth';
import { redisService } from '../services/redisService';
import { communicationService } from '../services/communicationService';
import { empresaPublica, comDisponibilidadePagamento, gatewayPagamento, getAutoatendimentoConfig, getEmpresaConfig, pagamentoOnlineDisponivel } from '../services/configService';
import {
  agendamentosDoDia,
  blocosDoIntervalo,
  chaveTravaProfissional,
  vagasLivresSala,
  erroElegibilidade,
  habilidadeBarra,
  existeTrava,
  mensagemIndisponibilidadeEscala, mensagemForaDoTurno,
  verificarCLTInterjornadaEmMemoria,
} from '../services/agendaService';
import { diaNoTotem } from '../services/escalaService';
import { HttpError, ServicoIndisponivelError, responderErro, ipDoCliente } from '../lib/http';
import { redactSensitiveData } from '../../shared/redact';
import {
  PAPEIS_ATENDIMENTO,
  type SessaoReservaTotem,
  calcularCobranca,
  criarAgendamentoTotem,
  CODIGO_RECUSA_TOTEM,
  duracaoProduto,
  escolherProfissionalESala,
  lerClienteTotem,
  aplicarFichaDoTotem,
  clienteDoDocumento,
  documentoValido,
  lerAcompanhantes,
  lerIdsServicos,
  lerPessoas,
  liberarReserva,
  regrasDaReserva,
  resumoServicos,
  travarHorario,
  validarConfigAutoatendimento,
} from '../services/autoatendimentoService';
import { buscarServicosPorId } from '../services/servicoService';
import type { Eventos } from '../lib/eventos';
import {
  diaDaSemana,
  lerFuncionamento,
  funcionamentoNaData,
  abreNaData,
  almocoNoHorario,
  avisosDeFechamento,
  mensagemCasaFechada,
  diaNoPlural,
  INTERVALO_SLOT_TOTEM_MIN,
  dataValida,
  duracaoServico,
  horarioParaMinutos,
  horarioValido,
  instanteNoFuso,
  intervalosSobrepoem,
  minutosParaHorario,
  partesNoFuso,
  validarHorarioAgendamento,
} from '../../shared/agenda';
import { apenasDigitos, cpfValido, normalizarTelefone, semSufixoDoTotem } from '../../shared/validadores';
import { ESCOPOS } from '../../shared/escopos';
import { formularioPublico } from '../../shared/formularioAnamnese';
import { listarCampos } from '../services/formularioService';
import { MENSAGEM_TURNSTILE, recusarPorExcesso, verificarTurnstile } from '../services/antiTroteService';

const TTL_RESULTADO_SEGUNDOS = 15 * 60;
const TTL_CONFIRMACAO_SEGUNDOS = 120;
// Limites contra quem tenta travar a agenda com reservas em massa
const HORIZONTE_RESERVA_DIAS = 60;
const MAX_RESERVAS_POR_IP = ambiente.totemMaxReservasPorIp;
// Requisições por minuto por IP nas rotas públicas do totem
const MAX_REQUISICOES_POR_MINUTO = ambiente.totemMaxRequisicoesPorMinuto;
const JANELA_RESERVAS_SEGUNDOS = 10 * 60;
// Consultas de "já tenho cadastro?" por IP na janela de reservas: o bastante para errar a digitação algumas vezes,
// pouco para varrer telefones ou CPFs. Totem físico (todos no mesmo IP) aumenta via TOTEM_MAX_IDENTIFICACOES_POR_IP
const MAX_IDENTIFICACOES_POR_IP = ambiente.totemMaxIdentificacoesPorIp;
const MAX_RESERVAS_POR_IP_DIA = ambiente.totemMaxReservasPorIpDia;
const MAX_CONFIRMACOES_POR_TELEFONE = ambiente.totemMaxConfirmacoesPorTelefone;
// Só vai para o front quando a verificação está ligada no servidor (as duas chaves definidas)
const TURNSTILE_SITE_KEY = ambiente.turnstileSecretKey ? ambiente.turnstileSiteKey : '';
if (ambiente.producao && !ambiente.turnstileSecretKey) console.warn('[TOTEM] TURNSTILE_SECRET_KEY vazia: o link público aceita reservas sem o desafio anti-robô.');
// Uma reserva do totem não ocupa mais que isto (até 10 serviços somados travariam um profissional o dia todo)
const DURACAO_MAXIMA_TOTEM_MIN = 4 * 60;
const MENSAGEM_DURACAO_MAXIMA = `Pelo totem, cada reserva pode ter até ${DURACAO_MAXIMA_TOTEM_MIN / 60} horas. Escolha menos serviços ou fale com a recepção.`;

// Serviço escondido do totem continua ativo para a equipe: o pedido direto pela API também é recusado
const doTotem = async (servicoIds: unknown, servicoId: unknown) => {
  const servicos = await buscarServicosPorId(prisma, lerIdsServicos(servicoIds, servicoId));
  if (servicos.some((s) => !s.visivelNoTotem)) throw new HttpError(404, 'Algum dos serviços escolhidos não está mais disponível.');
  return servicos;
};

const limiteDeData = () => {
  const limite = new Date(Date.now() + HORIZONTE_RESERVA_DIAS * 86_400_000);
  return partesNoFuso(limite).data;
};

// Janela aceita entre o carimbo de tempo assinado e o relógio do servidor (barra reenvio de chamadas antigas)
const WEBHOOK_TOLERANCIA_SEGUNDOS = 5 * 60;
// Diferença de arredondamento tolerada ao comparar o valor pago com o cobrado
const TOLERANCIA_VALOR = 0.01;

// Assinatura = HMAC-SHA256 de `${timestamp}.${corpo}`; timestamp em segundos no cabeçalho x-webhook-timestamp
const assinaturaValida = (req: Request, segredo: string) => {
  const assinatura = String(req.headers['x-webhook-signature'] || '');
  const timestamp = Number(req.headers['x-webhook-timestamp']);
  if (!Number.isInteger(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > WEBHOOK_TOLERANCIA_SEGUNDOS) return false;
  const corpo = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from('');
  const esperada = crypto.createHmac('sha256', segredo).update(`${timestamp}.`).update(corpo).digest('hex');
  return assinatura.length === esperada.length && crypto.timingSafeEqual(Buffer.from(assinatura), Buffer.from(esperada));
};

// Texto do voucher a partir da configuração real do totem (o cancelamento é feito pela recepção)
const politicaCancelamento = (config: { permitirCancelamento: boolean; tempoMinimoCancelamentoHoras: number }) =>
  config.permitirCancelamento
    ? `Cancelamento gratuito pela recepção até ${config.tempoMinimoCancelamentoHoras} hora(s) antes do horário agendado. Tolerância de atraso de 10 minutos.`
    : 'Esta reserva não permite cancelamento gratuito. Fale com a recepção em caso de imprevisto.';

// Resposta da confirmação guardada para repetir o mesmo resultado (idempotência)
type ResultadoConfirmacao = {
  sucesso: boolean;
  agendamentoId: string;
  aguardandoPagamento: boolean;
  voucher: ReturnType<typeof communicationService.generateVoucher>;
  // Telefone ou documento de quem confirmou: só quem repete o mesmo recebe o resultado de novo (não vai na resposta)
  identificador?: string;
};

// O que identifica quem confirmou: o CPF/telefone da identificação rápida ou o telefone digitado
const identificadorDe = (cliente: { documento?: unknown; telefone?: unknown } | undefined) =>
  apenasDigitos(cliente?.documento) || normalizarTelefone(cliente?.telefone);

export function createAutoatendimentoRouter(eventos: Eventos) {
  const router = Router();

  // Rate limit por IP para as rotas públicas. O webhook fica fora: o gateway chama de poucos IPs fixos e um 429
  // faria confirmações de pagamento se perderem (ele é protegido pela assinatura HMAC com timestamp).
  router.use(async (req, res, next) => {
    try {
      // Webhook: só as chamadas com assinatura inválida contam no limite (ver a rota); chamadas legítimas do gateway
      // nunca recebem 429 por causa de tráfego de terceiros
      if (req.path === '/webhook-pagamento') return next();
      const ip = ipDoCliente(req);
      const check = await redisService.rateLimit(`ratelimit:autoatendimento:${ip}`, MAX_REQUISICOES_POR_MINUTO, 60);
      if (!check.allowed) {
        return recusarPorExcesso(res, 'Muitas tentativas em pouco tempo. Por favor, aguarde um minuto e tente novamente.', 60);
      }
      next();
    } catch (error) {
      responderErro(res, error, 'Erro ao verificar limite de requisições.');
    }
  });

  router.get('/empresa', async (_req, res) => {
    try {
      // Comissão é assunto interno: o totem não usa
      const { usarComissao: _interno, ...publica } = empresaPublica(await getEmpresaConfig());
      res.json(publica);
    } catch (error) {
      responderErro(res, error, 'Falha ao buscar dados da empresa.');
    }
  });

  // Formulário de anamnese do totem: lista branca dos campos ativos de "ambos" e "apenas_totem" (shared/formularioAnamnese)
  router.get('/formulario', async (_req, res) => {
    try {
      if (!(await metaDaEmpresa(idEmpresa()))?.moduloAnamnese) return res.status(404).json({ erro: 'Página não encontrada.' });
      res.json(formularioPublico((await listarCampos()).campos));
    } catch (error) {
      responderErro(res, error, 'Falha ao buscar o formulário do totem.');
    }
  });

  router.get('/config', async (_req, res) => {
    try {
      const empresa = await getEmpresaConfig();
      // Modo solo: só id e nome de quem atende (o totem pula a escolha de profissional)
      const profissionalUnico = empresa.modoSolo
        ? await prisma.colaborador.findFirst({ where: { ativo: true, papel: { in: PAPEIS_ATENDIMENTO } }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } })
        : null;
      res.json({
        ...comDisponibilidadePagamento(await getAutoatendimentoConfig()),
        ...(TURNSTILE_SITE_KEY ? { turnstileSiteKey: TURNSTILE_SITE_KEY } : {}),
        modoSolo: empresa.modoSolo,
        profissionalUnico,
        // Só datas e o aviso público (texto puro): nada de clientes nem anotações internas
        avisosFechados: avisosDeFechamento(lerFuncionamento(empresa), partesNoFuso(new Date()).data, 14),
      });
    } catch (error) {
      responderErro(res, error, 'Falha ao buscar configurações de autoatendimento.');
    }
  });

  router.put('/config', verificarSupervisorToken, async (req, res) => {
    try {
      const dados = validarConfigAutoatendimento(req.body ?? {});
      const atual = await getAutoatendimentoConfig();
      const config = await prisma.configuracaoAutoatendimento.update({ where: { empresaId: idEmpresa() }, data: dados });
      await registrarAuditoria(req, { acao: 'totem.cobranca', alvo: 'Cobrança do totem', antes: atual, depois: config, campos: ['exigirPagamento', 'percentualSinal'] });
      eventos.emitirConfigAutoatendimento(comDisponibilidadePagamento(config));
      eventos.notificarMudanca();
      res.json(comDisponibilidadePagamento(config));
    } catch (error) {
      responderErro(res, error, 'Falha ao salvar configurações de autoatendimento.');
    }
  });

  router.get('/servicos', async (_req, res) => {
    try {
      const servicos = await prisma.servico.findMany({ where: { ativo: true, visivelNoTotem: true }, orderBy: [{ ordem: 'asc' }, { nome: 'asc' }] });
      // Regras de quem atende (profissionais, cargos, habilidades) e comissão são internas: o catálogo público não as leva
      res.json(servicos.map(({
        profissionaisPermitidos: _ids, comissaoPercentual: _comissao, cargosPermitidos: _cargos, empresaId: _empresa, ...s
      }) => s));
    } catch (error) {
      responderErro(res, error, 'Falha ao buscar catálogo de serviços.');
    }
  });

  /**
   * Identificação rápida: diz só se existe um cadastro (um só) com este CPF ou telefone. Nunca devolve nome, iniciais
   * ou contato; a reserva liga o agendamento a ele na confirmação. Limite próprio por IP contra consulta em massa.
   */
  router.post('/identificar', async (req, res) => {
    try {
      const limite = await redisService.rateLimit(`ratelimit:identificar:${ipDoCliente(req)}`, MAX_IDENTIFICACOES_POR_IP, JANELA_RESERVAS_SEGUNDOS);
      if (!limite.allowed) {
        return recusarPorExcesso(res, 'Muitas consultas seguidas neste dispositivo. Aguarde alguns minutos ou preencha seus dados.', JANELA_RESERVAS_SEGUNDOS);
      }
      if (!documentoValido(req.body?.documento)) return res.status(400).json({ erro: 'Informe um CPF ou telefone com DDD válido.' });
      res.json({ encontrado: Boolean(await clienteDoDocumento(prisma, req.body.documento)) });
    } catch (error) {
      responderErro(res, error, 'Erro ao consultar o cadastro.');
    }
  });

  router.get('/salas', async (_req, res) => {
    try {
      res.json(await prisma.sala.findMany({ where: { ativa: true }, orderBy: { numero: 'asc' } }));
    } catch (error) {
      responderErro(res, error, 'Falha ao buscar espaços e salas.');
    }
  });

  // Disponibilidade: para cada horário, o primeiro profissional e a primeira sala livres
  router.get('/disponibilidade', async (req, res) => {
    try {
      const { data } = req.query;
      if (!dataValida(data)) return res.status(400).json({ erro: 'Informe uma data válida (AAAA-MM-DD).' });
      const hoje = partesNoFuso(new Date()).data;
      if (data < hoje) return res.status(400).json({ erro: 'Escolha uma data a partir de hoje.' });
      if (data > limiteDeData()) {
        return res.status(400).json({ erro: `Reservas pelo totem podem ser feitas com até ${HORIZONTE_RESERVA_DIAS} dias de antecedência.` });
      }

      // Totem desligado: avisa já na grade, não só ao tocar em reservar
      if (!(await getAutoatendimentoConfig()).ativo) {
        return res.status(403).json({ erro: 'O autoatendimento está temporariamente desativado pela administração.', desativado: true });
      }
      const servicos = await doTotem(req.query.servicoIds, req.query.servicoId);
      const regras = regrasDaReserva(servicos, lerPessoas(servicos, req.query.pessoas));
      const resumo = resumoServicos(servicos, regras.pessoas);
      // Avisa já na escolha (não só ao reservar) que a soma dos serviços passa do limite do totem
      if (resumo.duracaoTotalSlot > DURACAO_MAXIMA_TOTEM_MIN) return res.status(400).json({ erro: MENSAGEM_DURACAO_MAXIMA });

      const referenciaDiaMs = new Date(`${data}T12:00:00Z`).getTime();
      const janelaCltMs = 48 * 3_600_000;

      const [colaboradores, salas, agendamentos, escalas, agendamentosVizinhos] = await Promise.all([
        prisma.colaborador.findMany({
          where: { ativo: true, papel: { in: PAPEIS_ATENDIMENTO } },
          include: { bloqueios: { where: { data } }, habilidadesCadastradas: { where: { ativa: true }, select: { id: true } } },
          orderBy: { nome: 'asc' },
        }),
        // Nenhuma busca quando o serviço não usa sala
        regras.usaSala ? prisma.sala.findMany({ where: { ativa: true }, orderBy: { numero: 'asc' } }) : [],
        agendamentosDoDia(prisma, data),
        prisma.escalaOverride.findMany({ where: { data } }),
        prisma.agendamento.findMany({
          where: {
            status: { notIn: ['cancelled', 'no_show'] },
            data: { gte: new Date(referenciaDiaMs - janelaCltMs), lte: new Date(referenciaDiaMs + janelaCltMs) },
          },
          include: { servicos: true },
          orderBy: { data: 'asc' },
        }),
      ]);

      const agendamentosPorColab = new Map<string, typeof agendamentosVizinhos>();
      for (const ag of agendamentosVizinhos) {
        const lista = agendamentosPorColab.get(ag.colaboradorId) ?? [];
        lista.push(ag);
        agendamentosPorColab.set(ag.colaboradorId, lista);
      }

      const empresa = await getEmpresaConfig();
      const ajustes = new Map(escalas.map((e) => [e.colaboradorId, e]));
      const diaDaEscala = new Map(colaboradores.map((c) => [c.id, diaNoTotem(c, data, ajustes.get(c.id), Boolean(empresa.modoSolo))]));
      const checarHabilidade = habilidadeBarra(empresa.exigenciaHabilidades, 'totem');
      const elegiveis = colaboradores.filter((c) => !mensagemIndisponibilidadeEscala(diaDaEscala.get(c.id) ?? null) && !erroElegibilidade(c, servicos, { checarHabilidade }));
      const agora = new Date();
      const funcionamento = lerFuncionamento(empresa);
      const horarioDoDia = funcionamentoNaData(funcionamento, data);

      const slots: Array<{
        horario: string;
        disponivel: boolean;
        terapeuta?: { id: string; nome: string; especialidade: string };
        // Um por pessoa quando o serviço pede; o primeiro é o "terapeuta"
        terapeutas?: Array<{ id: string; nome: string }>;
        sala?: { id: string; nome: string; numero: number | null };
        motivoIndisponibilidade?: string;
      }> = [];

      // Primeiro horário alinhado aos 30 min do totem (abertura 08:15 começa em 08:30; sem isso nenhum horário passaria)
      const primeiroHorario = Math.ceil(horarioParaMinutos(horarioDoDia.abertura) / INTERVALO_SLOT_TOTEM_MIN) * INTERVALO_SLOT_TOTEM_MIN;
      // Último encaixe: sem permissão, o atendimento inteiro cabe antes do fechamento; com ela, basta começar antes
      const ultimoInicio = horarioParaMinutos(horarioDoDia.fechamento) - (funcionamento.passarFechamento ? 1 : resumo.duracaoTotalSlot);
      for (let inicio = primeiroHorario; inicio <= ultimoInicio; inicio += INTERVALO_SLOT_TOTEM_MIN) {
        const horario = minutosParaHorario(inicio);
        // Horários que já passaram não são oferecidos
        if (validarHorarioAgendamento(data, horario, resumo.duracaoTotalSlot, { agora, intervaloMin: INTERVALO_SLOT_TOTEM_MIN, funcionamento, comAntecedencia: true })) continue;
        const fim = inicio + resumo.duracaoTotalSlot;
        const blocos = blocosDoIntervalo(inicio, fim);

        const livres: typeof elegiveis = [];
        for (const colab of elegiveis) {
          if (livres.length === regras.profissionais) break;
          const bloqueado = colab.bloqueios.some((b) =>
            intervalosSobrepoem(inicio, fim, horarioParaMinutos(b.horaInicio), horarioParaMinutos(b.horaFim)));
          if (bloqueado) continue;
          if (mensagemForaDoTurno(diaDaEscala.get(colab.id) ?? null, inicio, fim)) continue;
          if (agendamentos.some((ag) => ag.colaboradorId === colab.id && intervalosSobrepoem(inicio, fim, ag.inicioMin, ag.fimMin))) continue;
          if (await existeTrava(blocos.map((t) => chaveTravaProfissional(data, t, colab.id)))) continue;
          // Mesma regra de CLT usada na reserva: evita oferecer horário que seria recusado em seguida
          if (verificarCLTInterjornadaEmMemoria(agendamentosPorColab.get(colab.id) ?? [], instanteNoFuso(data, horario), resumo.duracaoTotalSlot)) continue;
          livres.push(colab);
        }
        const terapeuta = livres.length === regras.profissionais ? livres[0] : null;

        let sala: (typeof salas)[number] | null = null;
        if (terapeuta && regras.usaSala) {
          for (const s of salas) {
            // Capacidade: cabe enquanto houver uma vaga por pessoa (agendados + reservas em andamento)
            if ((await vagasLivresSala(prisma, s, instanteNoFuso(data, horario), resumo.duracaoTotalSlot, { agendados: agendamentos })) < regras.pessoas) continue;
            sala = s;
            break;
          }
        }

        slots.push(terapeuta && (sala || !regras.usaSala)
          ? {
            horario,
            disponivel: true,
            terapeuta: { id: terapeuta.id, nome: terapeuta.nome, especialidade: terapeuta.especialidade },
            terapeutas: livres.map((c) => ({ id: c.id, nome: c.nome })),
            ...(sala ? { sala: { id: sala.id, nome: sala.nome, numero: sala.numero } } : {}),
          }
          : {
            horario,
            disponivel: false,
            motivoIndisponibilidade: !terapeuta
              ? (regras.profissionais > 1 ? `Sem ${regras.profissionais} profissionais livres no horário` : 'Sem profissional disponível no horário')
              : 'Todas as salas ocupadas no horário',
          });
      }

      res.json({
        data,
        servicos: servicos.map((s) => ({
          id: s.id, nome: s.nome, preco: s.preco, duracao: duracaoProduto(s), tempoHigienizacaoMin: duracaoServico(s) - duracaoProduto(s),
        })),
        servico: {
          id: servicos[0].id,
          nome: servicos.map((s) => s.nome).join(' + '),
          preco: resumo.valorTotal,
          duracao: resumo.duracaoTotalProdutos,
          tempoHigienizacaoMin: resumo.bufferHigienizacao,
        },
        ...resumo,
        pessoas: regras.pessoas,
        slots,
        ...(slots.length === 0 ? {
          // Dia fechado não é dia lotado: o cliente precisa saber que não adianta tentar outro horário
          mensagem: abreNaData(funcionamento, data)
            ? 'Não há horários disponíveis para esta data.'
            : horarioDoDia.especial?.fechado ? mensagemCasaFechada(funcionamento, data) : `Não abrimos ${diaNoPlural(diaDaSemana(data))}.`,
        } : {}),
      });
    } catch (error) {
      responderErro(res, error, 'Erro ao calcular disponibilidade.');
    }
  });

  // Reserva temporária: trava profissional e sala no Redis enquanto o cliente conclui o cadastro
  router.post('/reservar-slot', async (req, res) => {
    try {
      const { data, horario, terapeutaId, terapeutaIds, salaId } = req.body ?? {};
      if (!dataValida(data) || !horarioValido(horario)) return res.status(400).json({ erro: 'Informe data e horário válidos.' });
      if (data > limiteDeData()) {
        return res.status(400).json({ erro: `Reservas pelo totem podem ser feitas com até ${HORIZONTE_RESERVA_DIAS} dias de antecedência.` });
      }

      const ip = ipDoCliente(req);
      const reservasDoIp = await redisService.rateLimit(`ratelimit:reservas:${ip}`, MAX_RESERVAS_POR_IP, JANELA_RESERVAS_SEGUNDOS);
      if (!reservasDoIp.allowed) {
        return recusarPorExcesso(res, 'Muitas reservas seguidas neste dispositivo. Aguarde alguns minutos ou peça ajuda na recepção.', JANELA_RESERVAS_SEGUNDOS);
      }

      const config = await getAutoatendimentoConfig();
      if (!config.ativo) {
        return res.status(403).json({ erro: 'O autoatendimento está temporariamente desativado pela administração.', desativado: true });
      }

      const servicos = await doTotem(req.body.servicoIds, req.body.servicoId);
      const regras = regrasDaReserva(servicos, lerPessoas(servicos, req.body.pessoas));
      const resumo = resumoServicos(servicos, regras.pessoas);
      if (resumo.duracaoTotalSlot > DURACAO_MAXIMA_TOTEM_MIN) return res.status(400).json({ erro: MENSAGEM_DURACAO_MAXIMA });
      const funcionamentoReserva = lerFuncionamento(await getEmpresaConfig());
      const erroHorario = validarHorarioAgendamento(data, horario, resumo.duracaoTotalSlot, {
        agora: new Date(),
        intervaloMin: INTERVALO_SLOT_TOTEM_MIN,
        funcionamento: funcionamentoReserva,
        comAntecedencia: true,
      });
      // Dia fechado e almoço são conflito com a agenda (409), não pedido malformado
      const conflito = !abreNaData(funcionamentoReserva, data) || almocoNoHorario(funcionamentoReserva, data, horario, resumo.duracaoTotalSlot);
      if (erroHorario) return res.status(conflito ? 409 : 400).json({ erro: erroHorario });

      const inicio = instanteNoFuso(data, horario);
      const inicioMin = horarioParaMinutos(horario);

      const escolha = await escolherProfissionalESala(inicio, servicos, resumo.duracaoTotalSlot, { terapeutaId, terapeutaIds, salaId }, regras);
      if ('erro' in escolha) return res.status(409).json({ erro: escolha.erro });
      const { terapeutas, sala } = escolha;

      const sessionToken = crypto.randomUUID();
      const ttlSegundos = Math.max(120, (config.tempoLockMinutos || 10) * 60);
      const lockKeys = await travarHorario(data, inicioMin, resumo.duracaoTotalSlot, terapeutas.map((t) => t.id), sala && { id: sala.id, capacidade: sala.capacidade, pessoas: regras.pessoas }, sessionToken, ttlSegundos);
      if (!lockKeys) {
        return res.status(409).json({ erro: 'Este horário acabou de ser selecionado por outro cliente. Por favor, escolha outro.' });
      }
      // Teto de 24 h: conta só horários de fato segurados (tentativa recusada ou horário tomado não gastam a cota,
      // então ninguém tira o totem do ar por um dia com pedidos inválidos)
      const reservasDoDia = await redisService.rateLimit(`ratelimit:reservas-dia:${ip}`, MAX_RESERVAS_POR_IP_DIA, 24 * 3600);
      if (!reservasDoDia.allowed) {
        await liberarReserva(sessionToken, { lockKeys });
        return recusarPorExcesso(res, 'Este dispositivo atingiu o limite de reservas das últimas 24 horas. Para marcar mais, fale com a recepção.', 24 * 3600);
      }

      // Sem gateway conectado, nada é cobrado online (ver pagamentoOnlineDisponivel)
      const cobraOnline = config.exigirPagamento && pagamentoOnlineDisponivel();
      const valorSinal = cobraOnline
        ? Math.round(resumo.valorTotal * (config.percentualSinal / 100) * 100) / 100
        : 0;
      const lockExpiresAt = Date.now() + ttlSegundos * 1000;
      const sessao: SessaoReservaTotem = {
        sessionToken,
        servicoIds: servicos.map((s) => s.id),
        servicosNomes: servicos.map((s) => s.nome),
        servicoNome: servicos.map((s) => s.nome).join(' + '),
        servicoId: servicos[0].id,
        data,
        horario,
        terapeutaId: terapeutas[0].id,
        terapeutaIds: terapeutas.map((t) => t.id),
        salaId: sala?.id ?? null,
        terapeutaNome: terapeutas.map((t) => t.nome).join(', '),
        salaNome: sala?.nome ?? '',
        pessoas: regras.pessoas,
        acompanhantesPedidos: regras.pessoas > 1 && servicos.some((s) => s.pedirDadosAcompanhantes) ? regras.pessoas - 1 : 0,
        duracao: resumo.duracaoTotalProdutos,
        bufferHigienizacao: resumo.bufferHigienizacao,
        duracaoTotalSlot: resumo.duracaoTotalSlot,
        valorTotal: resumo.valorTotal,
        valorSinal,
        exigirPagamento: cobraOnline,
        percentualSinal: config.percentualSinal,
        instrucoesCheckin: config.instrucoesCheckin,
        tempoLockMinutos: Math.round(ttlSegundos / 60),
        lockKeys,
        lockExpiresAt,
      };
      // Com pagamento online, a cobrança (código Pix etc.) vem do gateway do banco; o totem nunca monta uma
      if (cobraOnline && gatewayPagamento) {
        // Uma cobrança para cada opção do checkout (sinal ou integral): o código mostrado tem o valor que o cliente escolher
        // Referência própria: o sessionToken lê, confirma e cancela a reserva, então não vai para terceiros
        const referencia = crypto.randomUUID();
        sessao.referenciaPagamento = referencia;
        try {
          const sinal = await gatewayPagamento.criarCobranca({ referencia, valor: valorSinal, descricao: sessao.servicoNome });
          const integral = await gatewayPagamento.criarCobranca({ referencia, valor: resumo.valorTotal, descricao: `${sessao.servicoNome} (integral)` });
          Object.assign(sessao, sinal, { pixCopiaEColaIntegral: integral.pixCopiaECola, pixQrCodeIntegral: integral.pixQrCode });
        } catch (erro) {
          // Sem cobrança o cliente não consegue pagar: solta o horário na hora, em vez de deixá-lo preso até expirar
          // shortcut: se o sinal foi criado e o integral falhou, a cobrança do sinal fica aberta no gateway (o código não
          // aparece na tela, e um pagamento nela dá 404 no webhook); acrescentar cancelarCobranca ao contrato quando o
          // provedor real oferecer
          await liberarReserva(sessionToken, { lockKeys });
          console.error('[PAGAMENTO] Falha ao criar a cobrança:', erro instanceof Error ? erro.message : erro);
          throw new ServicoIndisponivelError();
        }
      }
      await redisService.setSession(`reserva:${sessionToken}`, sessao, ttlSegundos);

      eventos.avisarEquipe('slot_temporariamente_reservado', { data, horario });
      const { lockKeys: _chaves, ...detalhes } = sessao;
      res.status(201).json({ sucesso: true, sessionToken, lockExpiresAt, tempoRestanteSegundos: ttlSegundos, detalhes });
    } catch (error) {
      responderErro(res, error, 'Erro ao reservar horário.');
    }
  });

  router.get('/sessao/:sessionToken', async (req, res) => {
    try {
      const chave = `reserva:${req.params.sessionToken}`;
      const sessao = await redisService.getSession<SessaoReservaTotem>(chave);
      if (!sessao) return res.status(404).json({ erro: 'Sessão expirada ou não encontrada. O horário foi liberado.', expirado: true });
      const ttl = await redisService.getTtl(chave);
      const { lockKeys: _chaves, ...publica } = sessao;
      res.json({ ...publica, tempoRestanteSegundos: Math.max(0, ttl), expirado: ttl <= 0 });
    } catch (error) {
      responderErro(res, error, 'Erro ao consultar sessão.');
    }
  });

  /**
   * Confirma a reserva e cria o agendamento.
   * - O pagamento NUNCA é marcado como pago aqui: com pagamento online o status fica "aguardando_pagamento"
   *   até o gateway confirmar pelo webhook assinado.
   * - Idempotente: repetir a chamada com o mesmo sessionToken devolve o mesmo resultado.
   * - Não revela dados de clientes já cadastrados.
   */
  router.post('/confirmar-pagamento', async (req, res) => {
    const sessionToken = typeof req.body?.sessionToken === 'string' ? req.body.sessionToken : '';
    if (!sessionToken) return res.status(400).json({ erro: 'Reserva não informada.' });
    const chaveResultado = `resultado:${sessionToken}`;
    const chaveConfirmacao = `confirmacao:${sessionToken}`;

    try {
      // Repetição da mesma confirmação devolve o mesmo resultado, mas só para quem informa o mesmo telefone/documento
      const anterior = await redisService.getSession<ResultadoConfirmacao>(chaveResultado);
      if (anterior) {
        // Resultado gravado antes desta versão não tem identificador: vale o telefone do voucher
        const esperado = anterior.identificador ?? anterior.voucher?.clienteTelefone;
        if (!esperado || identificadorDe(req.body.cliente) !== esperado) {
          return res.status(409).json({ erro: 'Esta reserva já foi confirmada.' });
        }
        const { identificador: _id, ...publico } = anterior;
        return res.status(201).json(publico);
      }

      const cliente = await aplicarFichaDoTotem(lerClienteTotem(req.body.cliente), req.body.cliente?.respostas);
      // Antes do limite por telefone: um robô sem o desafio não gasta a cota do número de outra pessoa
      if (!(await verificarTurnstile(req.body.turnstileToken, req.ip))) throw new HttpError(403, MENSAGEM_TURNSTILE, 'turnstile');
      const porTelefone = await redisService.rateLimit(`ratelimit:confirmar-telefone:${identificadorDe(req.body.cliente)}`, MAX_CONFIRMACOES_POR_TELEFONE, JANELA_RESERVAS_SEGUNDOS);
      if (!porTelefone.allowed) {
        return recusarPorExcesso(res, 'Muitas tentativas de agendamento para este contato. Aguarde alguns minutos ou fale conosco pelo WhatsApp.', JANELA_RESERVAS_SEGUNDOS);
      }
      const tipoPagamento = req.body.tipoPagamento === 'integral' ? 'integral' : 'sinal';
      const metodoPagamento = req.body.metodoPagamento === 'cartao' ? 'cartao' : 'pix';

      if (!(await redisService.acquireLock(chaveConfirmacao, TTL_CONFIRMACAO_SEGUNDOS, sessionToken))) {
        return res.status(409).json({ erro: 'Sua confirmação já está sendo processada. Aguarde alguns segundos.' });
      }

      try {
        const sessao = await redisService.getSession<SessaoReservaTotem>(`reserva:${sessionToken}`);
        if (!sessao) {
          const config = await getAutoatendimentoConfig();
          return res.status(410).json({
            erro: `O tempo de reserva (${config.tempoLockMinutos} minutos) terminou e o horário foi liberado. Escolha um novo horário.`,
            expirado: true,
          });
        }

        // Telefone de 11 dígitos não conta como CPF do titular (só um documento que passa no dígito verificador)
        const cpfTitular = cliente.cpf ?? (cliente.documento && cpfValido(cliente.documento) ? cliente.documento : null);
        const acompanhantes = lerAcompanhantes(req.body.cliente?.acompanhantes, sessao.acompanhantesPedidos ?? 0, cpfTitular);
        // Sem valor a cobrar (serviço gratuito ou sinal de 0%) não há pagamento online a esperar
        const cobranca = calcularCobranca(sessao, tipoPagamento);
        let agendamento;
        try {
          const { limiteAgendamentosFuturos } = await getAutoatendimentoConfig();
          agendamento = await criarAgendamentoTotem(sessao, cliente, { sessionToken, cobranca, metodoPagamento, acompanhantes, limiteFuturos: limiteAgendamentosFuturos });
        } catch (error) {
          // Reserva já virou agendamento (o resultado guardado no Redis se perdeu): não cria outro
          if ((error as { code?: string })?.code === 'P2002') throw new HttpError(409, 'Esta reserva já foi confirmada.');
          // Sem isto, uma reserva segurada testaria CPFs/telefones à vontade (409 = sem cadastro): cada tentativa
          // gasta a cota do /identificar e a reserva, que custa uma das reservas do IP
          if (error instanceof HttpError && error.codigo === 'documento-nao-encontrado') {
            await redisService.rateLimit(`ratelimit:identificar:${ipDoCliente(req)}`, MAX_IDENTIFICACOES_POR_IP, JANELA_RESERVAS_SEGUNDOS);
            await liberarReserva(sessionToken, sessao);
          }
          // Bloqueio ou teto de reservas futuras: o horário segurado volta para a agenda
          if (error instanceof HttpError && error.codigo === CODIGO_RECUSA_TOTEM) await liberarReserva(sessionToken, sessao);
          throw error;
        }

        const voucher = communicationService.generateVoucher({
          id: agendamento.id,
          // Identificação rápida: o voucher da tela não mostra nada do cadastro (quem digitou pode não ser o dono)
          clienteNome: cliente.nome,
          clienteTelefone: cliente.documento ? '' : cliente.telefone,
          terapiaNome: sessao.servicoNome,
          duracaoMin: sessao.duracao,
          data: sessao.data,
          horario: sessao.horario,
          terapeutaNome: sessao.terapeutaNome,
          salaNome: sessao.salaNome,
          valorTotal: sessao.valorTotal,
          valorSinal: cobranca.valorACobrar,
          statusPagamento: cobranca.rotuloVoucher,
          orientacoesCheckIn: sessao.instrucoesCheckin ? [sessao.instrucoesCheckin] : undefined,
          politicaCancelamento: politicaCancelamento(await getAutoatendimentoConfig()),
          pessoas: sessao.pessoas,
          // Só o nome que a pessoa digitou (o CPF não volta para a tela)
          acompanhantes: acompanhantes.map((a) => a.nome),
          // Ficha obrigatória: avisa quando alguém desta reserva não respondeu as perguntas no totem. Não consulta fichas
          // antigas de propósito: a resposta diria a quem digitou um telefone ou CPF se aquela pessoa já tem ficha aqui
          fichaPendente: (await getEmpresaConfig()).exigirAnamnese && (!cliente.ficha?.itens.length || acompanhantes.length > 0),
        });
        const resposta = { sucesso: true, agendamentoId: agendamento.id, aguardandoPagamento: cobranca.comPagamentoOnline, voucher };
        // A confirmação por WhatsApp vai para o contato do cadastro, com o nome dele (fora da tela)
        const doCadastro = cliente.documento
          ? await prisma.cliente.findUnique({ where: { id: agendamento.clienteId }, select: { nome: true, telefone: true } })
          : null;
        const voucherEnvio = doCadastro
          ? { ...voucher, clienteNome: semSufixoDoTotem(doCadastro.nome), clienteTelefone: doCadastro.telefone ?? '' }
          : voucher;

        // O agendamento já existe: daqui em diante, falhas (ex.: Redis fora) não podem esconder o voucher do cliente
        try {
          await liberarReserva(sessionToken, sessao);
          await redisService.setSession(chaveResultado, { ...resposta, identificador: identificadorDe(req.body.cliente) }, TTL_RESULTADO_SEGUNDOS);
          // Sem esperar: um provedor lento não pode atrasar o voucher na tela do totem. Sem telefone no cadastro, nada é enviado
          if (voucherEnvio.clienteTelefone) communicationService.enviarConfirmacao(voucherEnvio).catch((erro: unknown) => {
            console.error('[WHATSAPP] Falha ao enviar a confirmação:', erro instanceof Error ? erro.message : 'erro desconhecido');
          });
        } catch (error) {
          console.error('[TOTEM] Agendamento criado, mas a finalização falhou:', redactSensitiveData(error));
        }

        // Eventos sem dados pessoais: as telas apenas recarregam
        eventos.notificarMudanca(ESCOPOS.reservaTotem);
        eventos.avisarEquipe('novo_agendamento_autoatendimento', { data: sessao.data, horario: sessao.horario });

        res.status(201).json(resposta);
      } finally {
        // A trava expira sozinha (TTL); falhar aqui não pode virar uma segunda resposta
        await redisService.releaseLock(chaveConfirmacao, sessionToken).catch(() => {});
      }
    } catch (error) {
      responderErro(res, error, 'Erro ao confirmar o agendamento.');
    }
  });

  router.post('/cancelar-reserva', async (req, res) => {
    try {
      const sessionToken = typeof req.body?.sessionToken === 'string' ? req.body.sessionToken : '';
      if (!sessionToken) return res.status(400).json({ erro: 'Reserva não informada.' });
      const sessao = await redisService.getSession<SessaoReservaTotem>(`reserva:${sessionToken}`);
      if (sessao) {
        await liberarReserva(sessionToken, sessao);
        eventos.notificarMudanca(ESCOPOS.reservaTotem);
      }
      res.json({ sucesso: true, mensagem: 'Reserva cancelada e horário liberado.' });
    } catch (error) {
      responderErro(res, error, 'Erro ao cancelar reserva.');
    }
  });

  /**
   * Webhook do gateway de pagamento. Exige `x-webhook-timestamp` (segundos, até 5 min de diferença) e
   * `x-webhook-signature` = HMAC-SHA256 de `${timestamp}.${corpo}` com PAYMENT_WEBHOOK_SECRET.
   * Corpo: { event: 'payment.succeeded', agendamentoId | referencia, valorPago, tipo: 'sinal' | 'integral' }
   * `referencia` é o que o gateway recebeu ao criar a cobrança (aleatória, gravada em referenciaPagamento).
   * Só confirma uma vez (reenvios não mudam nada) e o valor pago precisa cobrir o valor cobrado.
   */
  router.post('/webhook-pagamento', async (req, res) => {
    try {
      const segredo = ambiente.pagamentoWebhookSecret;
      if (!segredo) return res.status(503).json({ erro: 'Webhook de pagamento não configurado.' });
      if (!assinaturaValida(req, segredo)) {
        const limite = await redisService.rateLimit(`ratelimit:webhook-invalido:${ipDoCliente(req)}`, 60, 60);
        return limite.allowed ? res.status(401).json({ erro: 'Assinatura inválida.' }) : res.status(429).json({ erro: 'Muitas chamadas ao webhook.' });
      }

      const { event, valorPago, tipo, referencia } = req.body ?? {};
      const idInformado: unknown = req.body?.agendamentoId;
      if (event !== 'payment.succeeded') return res.json({ received: true });
      if (typeof idInformado !== 'string' && typeof referencia !== 'string') return res.status(400).json({ erro: 'agendamentoId ou referencia obrigatório.' });
      if (tipo !== 'sinal' && tipo !== 'integral') return res.status(400).json({ erro: 'tipo deve ser "sinal" ou "integral".' });
      const valor = Number(valorPago);
      if (!Number.isFinite(valor) || valor <= 0) return res.status(400).json({ erro: 'valorPago inválido.' });

      // O webhook (assinado pelo gateway) não traz empresa: ela vem do próprio agendamento
      const filtroWebhook = typeof idInformado === 'string' ? { id: idInformado } : { referenciaPagamento: referencia as string };
      const dono = await prismaSistema.agendamento.findUnique({ where: filtroWebhook, select: { empresaId: true } });
      if (!dono) return res.status(404).json({ erro: 'Agendamento não encontrado.' });
      definirEmpresa(dono.empresaId);
      const agendamento = await prisma.agendamento.findUnique({
        where: filtroWebhook,
        select: { id: true, valorSinal: true, valorTotal: true, statusPagamento: true, status: true, referenciaPagamento: true },
      });
      if (!agendamento) return res.status(404).json({ erro: 'Agendamento não encontrado.' });
      // Os dois informados precisam ser do mesmo agendamento
      if (typeof idInformado === 'string' && typeof referencia === 'string' && agendamento.referenciaPagamento !== referencia) {
        return res.status(404).json({ erro: 'Agendamento não encontrado.' });
      }
      const agendamentoId = agendamento.id;
      // Reenvio de um pagamento já registrado (mesmo tipo) não muda nada, nem depois de cancelado
      const jaRegistrado = agendamento.statusPagamento === 'integral_pago' || agendamento.statusPagamento === 'pago_apos_expirar'
        || (tipo === 'sinal' && agendamento.statusPagamento === 'sinal_pago');
      if (jaRegistrado) return res.json({ received: true, atualizado: false });
      // Integral depois do sinal: o cliente paga só o restante
      const esperado = tipo === 'integral'
        ? (agendamento.statusPagamento === 'sinal_pago' ? (agendamento.valorTotal ?? 0) - (agendamento.valorSinal ?? 0) : agendamento.valorTotal)
        : agendamento.valorSinal;
      // Agendamento sem valor a cobrar nunca é "pago" pelo gateway
      if (esperado === null || esperado <= 0) return res.status(422).json({ erro: 'Este agendamento não tem valor a cobrar online.' });
      if (valor + TOLERANCIA_VALOR < esperado) {
        return res.status(422).json({ erro: 'Valor pago menor que o valor cobrado.' });
      }

      const novoStatus = tipo === 'integral' ? 'integral_pago' : 'sinal_pago';
      // Só confirma reserva ATIVA. O filtro por status torna a confirmação idempotente (reenvio não altera nada);
      // integral depois do sinal completa o pagamento em vez de ser descartado.
      const atualizado = await prisma.agendamento.updateMany({
        where: {
          id: agendamentoId,
          // Concluído também: o cliente pode pagar no fim do atendimento
          status: { in: ['scheduled', 'completed'] },
          statusPagamento: tipo === 'integral' ? { in: ['aguardando_pagamento', 'sinal_pago'] } : 'aguardando_pagamento',
        },
        data: { statusPagamento: novoStatus },
      });
      if (atualizado.count > 0) {
        // Reserva com um profissional por pessoa: os agendamentos ligados ficam com o mesmo pagamento
        await prisma.agendamento.updateMany({
          where: { reservaPrincipalId: agendamentoId, statusPagamento: { in: ['aguardando_pagamento', 'sinal_pago'] } },
          data: { statusPagamento: novoStatus },
        });
        eventos.notificarMudanca(ESCOPOS.reservaTotem);
        return res.json({ received: true, atualizado: true });
      }

      // Pagamento para reserva que expirou ou foi cancelada pela equipe: o cliente pagou e ficou sem horário.
      // Marca o agendamento e avisa a equipe para devolver ou remarcar, em vez de responder 200 sem deixar rastro.
      const tardio = await prisma.agendamento.updateMany({
        where: {
          id: agendamentoId,
          OR: [
            { statusPagamento: 'expirado' },
            { status: { in: ['cancelled', 'no_show'] }, statusPagamento: { in: ['aguardando_pagamento', 'sinal_pago'] } },
          ],
        },
        data: { statusPagamento: 'pago_apos_expirar' },
      });
      if (tardio.count > 0) {
        await prisma.agendamento.updateMany({ where: { reservaPrincipalId: agendamentoId }, data: { statusPagamento: 'pago_apos_expirar' } });
        console.warn(`[PAGAMENTO] Pagamento recebido para reserva expirada ou cancelada (agendamento ${agendamentoId}). Requer devolução ou remarcação.`);
        eventos.notificarMudanca(ESCOPOS.reservaTotem);
        eventos.avisarEquipe('pagamento_apos_expirar', { agendamentoId });
      }
      res.json({ received: true, atualizado: false, pagamentoTardio: tardio.count > 0 });
    } catch (error) {
      responderErro(res, error, 'Erro ao processar webhook.');
    }
  });

  // Reimpressão do voucher pela recepção/supervisão (contém telefone completo do cliente)
  router.get('/voucher/:agendamentoId', verificarToken, async (req, res) => {
    try {
      if (!usuarioGerenciaAgenda(req)) return res.status(403).json({ erro: 'Apenas a recepção ou supervisores podem reimprimir vouchers.' });
      const ag = await prisma.agendamento.findUnique({
        where: { id: req.params.agendamentoId },
        include: { cliente: true, colaborador: true, sala: true, servicos: true },
      });
      if (!ag) return res.status(404).json({ erro: 'Agendamento não encontrado.' });

      const { data, horario } = partesNoFuso(ag.data);
      res.json(communicationService.generateVoucher({
        id: ag.id,
        // O voucher vai para o cliente: sem o sufixo interno de cadastro à parte
        clienteNome: semSufixoDoTotem(ag.cliente.nome),
        clienteTelefone: ag.cliente.telefone || '',
        terapiaNome: ag.servicos.map((s) => s.nome).join(' + ') || 'Atendimento',
        duracaoMin: ag.servicos.reduce((soma, s) => soma + (s.duracao || 60), 0) || 60,
        data,
        horario,
        terapeutaNome: ag.colaborador.nome,
        salaNome: ag.sala?.nome || '',
        valorTotal: valoresGravados(ag).valor,
        valorSinal: ag.valorSinal || 0,
        statusPagamento: ag.statusPagamento || 'pendente',
      }));
    } catch (error) {
      responderErro(res, error, 'Erro ao obter voucher.');
    }
  });

  return router;
}
