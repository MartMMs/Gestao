// Carrega o .env da raiz antes de qualquer outro módulo (imports ESM rodam em ordem)
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const producao = process.env.NODE_ENV === 'production';

// URL de integração externa (gateway, WhatsApp): vazia desliga. Em produção só HTTPS, porque leva token e dados de cliente
const lerUrlIntegracao = (nome: string): string => {
  const valor = (process.env[nome] || '').trim();
  if (!valor) return '';
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    // Sem repetir o valor: a URL pode trazer credencial (usuário:senha@ ou ?token=) e iria para o log do boot
    throw new Error(`${nome} inválida: informe uma URL completa (https://...).`);
  }
  if (url.protocol !== 'https:' && (producao || url.protocol !== 'http:')) throw new Error(`${nome} precisa usar https://.`);
  return url.toString();
};

// Validade do token: "30m", "2h", "1d" ou segundos. Nunca passa de 12h (token não é revogável antes de expirar).
const JWT_EXPIRES_MAX_SEGUNDOS = 12 * 60 * 60;
const lerValidadeToken = (valor: string | undefined): number => {
  const texto = (valor || '2h').trim();
  const casamento = /^(\d+)\s*([smhd]?)$/i.exec(texto);
  if (!casamento) throw new Error(`JWT_EXPIRES_IN inválido ("${texto}"). Use, por exemplo, 30m, 2h ou 7200.`);
  const fator = { '': 1, s: 1, m: 60, h: 3600, d: 86_400 }[casamento[2].toLowerCase() as '' | 's' | 'm' | 'h' | 'd'];
  return Math.min(Number(casamento[1]) * fator, JWT_EXPIRES_MAX_SEGUNDOS);
};

// TRUST_PROXY aceita só número de saltos (1, 2) ou lista de IPs/sub-redes; "true" deixaria o cliente forjar o IP
const lerTrustProxy = (valor: string | undefined): number | string[] | undefined => {
  const texto = (valor || '').trim();
  if (!texto) return undefined;
  if (/^\d+$/.test(texto)) return Number(texto);
  if (/^(true|false|yes|no)$/i.test(texto)) {
    throw new Error('TRUST_PROXY não aceita "true": informe o número de proxies (ex.: 1) ou os IPs deles.');
  }
  return texto.split(',').map((ip) => ip.trim()).filter(Boolean);
};

// Limite numérico: inteiro maior que zero, senão o padrão (um negativo travaria todo login com 429)
const inteiroPositivo = (valor: string | undefined, padrao: number) => {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero > 0 ? numero : padrao;
};

// Configuração lida uma vez; o restante do servidor usa este objeto em vez de process.env
// Duas conexões: DATABASE_URL (migrações e Super Admin; pode passar pelo RLS) e DATABASE_APP_URL (role kore_app,
// NOBYPASSRLS: o RLS isola as empresas). Sem a segunda em dev, usa a primeira e avisa: o isolamento fica só no código
const databaseAppUrl = process.env.DATABASE_APP_URL || process.env.DATABASE_URL || '';
if (!process.env.DATABASE_APP_URL && process.env.NODE_ENV !== 'test') {
  console.warn('[env] DATABASE_APP_URL não definida: usando DATABASE_URL (o RLS não isola se essa role for superusuário ou BYPASSRLS).');
}

export const config = {
  databaseAppUrl,
  producao,
  porta: Number(process.env.PORT) || 3333,
  corsOrigins: (process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean),
  trustProxy: lerTrustProxy(process.env.TRUST_PROXY),
  jwtExpiraEmSegundos: lerValidadeToken(process.env.JWT_EXPIRES_IN),
  redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  limpezaAgendamentosDias: Number(process.env.LIMPEZA_AGENDAMENTOS_DIAS ?? 30),
  totemMaxReservasPorIp: Number(process.env.TOTEM_MAX_RESERVAS_POR_IP) || 5,
  // Teto diário por IP: o de 10 min sozinho deixa um robô lotar a agenda num dia. O totem da recepção (todos os
  // clientes atrás do mesmo IP) pode precisar de um valor maior
  totemMaxIdentificacoesPorIp: inteiroPositivo(process.env.TOTEM_MAX_IDENTIFICACOES_POR_IP, 10),
  totemMaxReservasPorIpDia: inteiroPositivo(process.env.TOTEM_MAX_RESERVAS_POR_IP_DIA, 40),
  // Confirmações de reserva por telefone a cada 10 min (um trote troca de IP, mas repete o número)
  totemMaxConfirmacoesPorTelefone: inteiroPositivo(process.env.TOTEM_MAX_CONFIRMACOES_POR_TELEFONE, 3),
  // Cloudflare Turnstile no totem: sem a chave secreta, a verificação fica desligada
  turnstileSecretKey: (process.env.TURNSTILE_SECRET_KEY || '').trim(),
  turnstileSiteKey: (process.env.TURNSTILE_SITE_KEY || '').trim(),
  // Erros de login por IP antes do bloqueio de 15 min (no CI todos os testes saem do mesmo IP)
  loginMaxTentativasIp: inteiroPositivo(process.env.LOGIN_MAX_TENTATIVAS_IP, 60),
  // Desafios de prova de trabalho emitidos por IP por minuto (toda uma recepção atrás do mesmo IP divide este teto)
  loginMaxDesafiosPorMinutoIp: inteiroPositivo(process.env.LOGIN_MAX_DESAFIOS_POR_MINUTO_IP, 120),
  totemMaxRequisicoesPorMinuto: Number(process.env.TOTEM_MAX_REQUISICOES_POR_MINUTO) || 60,
  pagamentoWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET || '',
  pagamentoGatewayUrl: lerUrlIntegracao('PAYMENT_GATEWAY_URL'),
  pagamentoGatewayToken: process.env.PAYMENT_GATEWAY_TOKEN || '',
  whatsappUrl: lerUrlIntegracao('WHATSAPP_WEBHOOK_URL'),
  whatsappToken: process.env.WHATSAPP_WEBHOOK_TOKEN || '',
  // Encarregado (DPO) da plataforma nos Termos/Privacidade; vazio = contato padrão do texto
  contatoPrivacidadeEmail: (process.env.CONTATO_PRIVACIDADE_EMAIL || '').trim(),
  // Contas de teste grátis criadas por IP por hora na página /kore (o e2e sobe esse teto)
  trialMaxPorIpHora: inteiroPositivo(process.env.TRIAL_MAX_POR_IP_HORA, 3),
  // E somando todos os IPs, por dia
  trialMaxPorDia: inteiroPositivo(process.env.TRIAL_MAX_POR_DIA, 50),
  // Botão "pedir upgrade" do Meu Plano (wa.me); só dígitos com DDI
  whatsappSuporte: (process.env.WHATSAPP_SUPORTE || '').replace(/\D/g, ''),
  // Super Admin (/api/master): segredo próprio, separado do JWT das empresas. Fora de produção, um fixo de desenvolvimento
  jwtMasterSecret: process.env.JWT_MASTER_SECRET || (producao ? '' : 'dev-master-secret-nao-usar-em-producao-0123456789'),
};

// Em produção, falha no boot em vez de rodar com padrões pensados para a rede local de desenvolvimento
// Banco fora desta máquina sem NODE_ENV definido quase sempre é produção esquecida: o servidor subiria com CORS
// aberto para a rede local e limites de login em memória (zeram a cada restart). Ambiente de desenvolvimento
// com banco remoto declara NODE_ENV=development.
const HOSTS_LOCAIS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const bancoRemoto = () => {
  try {
    return !HOSTS_LOCAIS.has(new URL(process.env.DATABASE_URL || '').hostname);
  } catch {
    return false;
  }
};

const AMBIENTES_CONHECIDOS = new Set(['production', 'development', 'test']);

export const validarConfigProducao = (): string[] => {
  if (!producao) {
    const ambiente = process.env.NODE_ENV;
    // "prod", "staging" etc. cairiam no modo de desenvolvimento (CORS aberto, limites em memória) sem avisar
    if (ambiente && !AMBIENTES_CONHECIDOS.has(ambiente)) {
      return [`NODE_ENV="${ambiente}" não é reconhecido. Use production, development ou test.`];
    }
    return !ambiente && bancoRemoto()
      ? ['NODE_ENV não definido com banco remoto. Use NODE_ENV=production no servidor (ou NODE_ENV=development para desenvolver com banco remoto).']
      : [];
  }
  const erros: string[] = [];
  if (config.corsOrigins.length === 0) erros.push('CORS_ORIGINS é obrigatório em produção (ex.: https://app.suaempresa.com).');
  // Sem a conexão própria da aplicação, as rotas rodariam com a role que ignora o RLS: uma empresa leria os dados das outras
  if (!process.env.DATABASE_APP_URL) erros.push('DATABASE_APP_URL é obrigatório em produção (role kore_app, NOBYPASSRLS): sem ela as empresas não ficam isoladas.');
  if ((process.env.JWT_MASTER_SECRET || '').length < 32) erros.push('JWT_MASTER_SECRET (32+ caracteres) é obrigatório em produção para o painel do Super Admin.');
  if (!process.env.REDIS_URL) erros.push('REDIS_URL é obrigatório em produção (limites de tentativas e travas do totem).');
  // Valores do CI (1000) copiados para o servidor deixariam a força bruta por IP praticamente livre
  if (config.loginMaxTentativasIp > 200) erros.push('LOGIN_MAX_TENTATIVAS_IP acima de 200 não é aceito em produção.');
  if (config.loginMaxDesafiosPorMinutoIp > 300) erros.push('LOGIN_MAX_DESAFIOS_POR_MINUTO_IP acima de 300 não é aceito em produção.');
  // Sem token, o servidor subiria e só falharia (401 do provedor) com o cliente na frente do totem
  if (config.pagamentoGatewayUrl && !config.pagamentoGatewayToken) erros.push('PAYMENT_GATEWAY_TOKEN é obrigatório quando PAYMENT_GATEWAY_URL está definida.');
  if (config.whatsappUrl && !config.whatsappToken) erros.push('WHATSAPP_WEBHOOK_TOKEN é obrigatório quando WHATSAPP_WEBHOOK_URL está definida.');
  return erros;
};
