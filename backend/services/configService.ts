import { idEmpresa } from '../lib/contexto';
import { metaDaEmpresa } from './tenantService';
import { lerAlmocos, partesNoFuso } from '../../shared/agenda';
import type { ConfiguracaoEmpresa } from '@prisma/client';
import { prisma } from '../db';
import { config as ambiente } from '../env';
import { criarGatewayHttp } from './gatewayPagamento';

// Configurações padrão criadas na primeira leitura (fonte única para API interna e totem)

export const EMPRESA_PADRAO = {
  id: 'default',
  nomeEmpresa: 'Kore Gestão',
  segmento: 'geral',
  slogan: 'Gestão inteligente e experiência de excelência para seus clientes.',
  icone: 'storefront',
  termoAtendimento: 'Atendimento',
  termoProfissional: 'Profissional',
  termoEspaco: 'Sala / Espaço',
  termoServico: 'Serviço',
  telefoneContato: null,
  emailContato: null,
  endereco: null,
  corTemaPrimaria: '#0f766e',
};

export const AUTOATENDIMENTO_PADRAO = {
  id: 'default',
  ativo: true,
  exigirPagamento: true,
  percentualSinal: 40,
  tempoLockMinutos: 10,
  permitirCancelamento: true,
  tempoMinimoCancelamentoHoras: 4,
  instrucoesCheckin: 'Chegue com 10 minutos de antecedência para recepção e confirmação do seu atendimento.',
  mensagemBoasVindas: 'Bem-vindo ao nosso autoatendimento. Reserve seu horário com facilidade.',
};

// Default antigo do schema (mudar exige migration): quem nunca trocou o nome passa a ver o padrão da plataforma
const NOME_LEGADO = 'OmniGestão - Atendimentos & Agendamentos';

export const getEmpresaConfig = async () => {
  const [empresa, meta] = await Promise.all([
    prisma.configuracaoEmpresa.upsert({
      where: { empresaId: idEmpresa() },
      update: {},
      // Empresa nova: a configuração dela nasce com os padrões (a da empresa padrão continua com o id 'default')
      create: { ...EMPRESA_PADRAO, id: idEmpresa() },
    }),
    metaDaEmpresa(idEmpresa()),
  ]);
  const config = empresa.nomeEmpresa === NOME_LEGADO ? { ...empresa, nomeEmpresa: EMPRESA_PADRAO.nomeEmpresa } : empresa;
  // Sem o módulo de anamnese no plano, a ficha nunca é exigida (nem no totem, nem na recepção)
  return meta && !meta.moduloAnamnese ? { ...config, exigirAnamnese: false } : config;
};

// Lista branca: só estes campos saem para quem não está logado (totem, TV, login) e no aviso em tempo real.
// Campo novo no schema fica de fora até ser incluído aqui (os textos do WhatsApp ficam em /whatsapp/mensagens, só admin)
const CAMPOS_EMPRESA_PUBLICOS = [
  'id', 'nomeEmpresa', 'segmento', 'slogan', 'icone', 'termoAtendimento', 'termoProfissional', 'termoEspaco', 'termoServico',
  'telefoneContato', 'emailContato', 'endereco', 'corTemaPrimaria', 'usarComissao', 'exigirAnamnese', 'exigenciaHabilidades', 'horaAbertura',
  'horaFechamento', 'horaLimiteAgendamento', 'diasFuncionamento', 'diasEspeciais',
  // Horário de atendimento (expediente e almoço) é o que o totem e a grade precisam para oferecer horários: público
  'modoSolo', 'meuHorario', 'almocosDoDia', 'antecedenciaMinimaMinutos', 'permitirPassarFechamento', 'atualizadoEm',
  // Marca da tela de login (pública por natureza: aparece antes de entrar)
  'loginCapaModo', 'loginCapaUrl', 'loginTitulo', 'loginSubtitulo', 'logoUrl',
] as const satisfies readonly (keyof ConfiguracaoEmpresa)[];

export type EmpresaPublica = Pick<ConfiguracaoEmpresa, (typeof CAMPOS_EMPRESA_PUBLICOS)[number]> & { whatsappAtivo: boolean };

export const empresaPublica = (empresa: ConfiguracaoEmpresa): EmpresaPublica => ({
  ...(Object.fromEntries(CAMPOS_EMPRESA_PUBLICOS.map((campo) => [campo, empresa[campo]])) as Pick<ConfiguracaoEmpresa, (typeof CAMPOS_EMPRESA_PUBLICOS)[number]>),
  // Confirmação da reserva pelo WhatsApp só sai com o provedor HTTP configurado (communicationService)
  whatsappAtivo: Boolean(ambiente.whatsappUrl),
  // Almoço de datas que já passaram não muda nada: só de hoje em diante
  almocosDoDia: lerAlmocos(empresa.almocosDoDia).filter((a) => a.data >= partesNoFuso(new Date()).data),
});

export const getAutoatendimentoConfig = () => prisma.configuracaoAutoatendimento.upsert({
  where: { empresaId: idEmpresa() },
  update: {},
  create: { ...AUTOATENDIMENTO_PADRAO, id: idEmpresa() },
});

// Integração com o banco: a cobrança (Pix "copia e cola" e, se houver, checkout de cartão) vem do adapter HTTP de
// gatewayPagamento.ts quando PAYMENT_GATEWAY_URL está definida. Sem ela, nada é cobrado online.
export type CobrancaGateway = { pixCopiaECola?: string; pixQrCode?: string; cartaoOnlineDisponivel?: boolean };
// Na sessão do totem: a cobrança do sinal fica nos campos acima e a do valor integral aqui
export type CobrancasDaReserva = CobrancaGateway & { pixCopiaEColaIntegral?: string; pixQrCodeIntegral?: string };
export type GatewayPagamento = {
  criarCobranca: (cobranca: { referencia: string; valor: number; descricao: string }) => Promise<CobrancaGateway>;
};
export const gatewayPagamento: GatewayPagamento | null = ambiente.pagamentoGatewayUrl
  ? criarGatewayHttp({ url: ambiente.pagamentoGatewayUrl, token: ambiente.pagamentoGatewayToken })
  : null;

// O pagamento online só vale com o gateway implementado E o segredo do webhook configurado (para receber as
// confirmações). Sem os dois, o botão "exigir pagamento" fica guardado, mas o totem confirma a reserva com
// pagamento na recepção, em vez de mostrar uma cobrança que ninguém vai aprovar e deixar a reserva expirar.
export const pagamentoOnlineDisponivel = () => Boolean(gatewayPagamento && ambiente.pagamentoWebhookSecret);

export const comDisponibilidadePagamento = <T extends { exigirPagamento: boolean }>(config: T) => ({
  ...config,
  pagamentoOnlineDisponivel: pagamentoOnlineDisponivel(),
});
