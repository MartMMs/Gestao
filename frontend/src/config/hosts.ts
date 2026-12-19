import { EMPRESA_PADRAO_SLUG } from '@shared/loginAparencia';
import { slugValido } from '@shared/slug';
// O totem de autoatendimento roda num subdomínio próprio (ex.: autoatendimento.suaempresa.com.br).
// Nele só existe o fluxo público: sem login e sem acesso ao portal da equipe. Como o localStorage é por origem,
// a sessão da equipe nunca fica acessível no aparelho do totem.
// Importante: o isolamento da sessão depende de o totem estar num SUBDOMÍNIO (outra origem).
// Servir o totem num caminho do mesmo host (app.x.com/autoatendimento) não separa o localStorage.
import { readEnv } from './env';

const PREFIXO_TOTEM = 'autoatendimento.';
const PREFIXO_TV = 'tv.';

// Host configurado (lista separada por vírgula) ou, sem configuração, qualquer host que comece com o prefixo padrão
function hostCorresponde(hostname: string, configuracao: string | undefined, prefixoPadrao: string): boolean {
  const host = hostname.toLowerCase();
  if (!host) return false;
  const configurados = (configuracao || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (configurados.length > 0) return configurados.includes(host);
  return host.startsWith(prefixoPadrao);
}

const hostAtual = () => (typeof window !== 'undefined' ? window.location.hostname : '');

// Atalho de teste pelo IP (sem subdomínio): /totem e /painel. Mesma origem do portal, então SEM isolamento de sessão:
// num aparelho onde alguém da equipe entrou, o totem rodaria com o cookie dela. Por isso só vale no desenvolvimento
// ou com VITE_ATALHO_CAMINHOS=1 no build (teste pelo IP); em produção, use os subdomínios.
export function noCaminho(caminho: string, pathname = typeof window !== 'undefined' ? window.location.pathname : ''): boolean {
  const env = readEnv();
  if (!env.DEV && env.VITE_ATALHO_CAMINHOS !== '1') return false;
  return pathname === caminho || pathname.startsWith(`${caminho}/`);
}

export function isAutoatendimentoHost(hostname = hostAtual()): boolean {
  return hostCorresponde(hostname, readEnv().VITE_AUTOATENDIMENTO_HOST, PREFIXO_TOTEM);
}

/** Painel de TV da recepção em subdomínio próprio (ex.: tv.suaempresa.com.br): abre direto na TV. */
export function isTvHost(hostname = hostAtual()): boolean {
  return hostCorresponde(hostname, readEnv().VITE_TV_HOST, PREFIXO_TV);
}

/** Endereço do totem para o botão da tela de login; vazio = abre o totem dentro do próprio portal (desenvolvimento). */
export function getAutoatendimentoUrl(): string | null {
  const env = readEnv();
  const url = env.VITE_AUTOATENDIMENTO_URL?.trim();
  if (!url) {
    // Em produção, abrir o totem dentro do portal deixa os dois na mesma origem: avisa quem implantou
    if (env.PROD) console.warn('[TOTEM] VITE_AUTOATENDIMENTO_URL não configurada: o totem abre dentro do portal, sem isolamento de sessão.');
    return null;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    // cai no aviso abaixo
  }
  console.warn('[TOTEM] VITE_AUTOATENDIMENTO_URL inválida (use http:// ou https://): o totem abre dentro do portal.');
  return null;
}

// Nunca é slug de empresa: a API responde 404 e o totem mostra "Confira o link de agendamento"
const SLUG_INVALIDO = '-';

/**
 * Empresa do link de agendamento: agendar.dominio/<slug> (ou /totem/<slug> no atalho de desenvolvimento).
 * Só o link sem nada depois da barra usa a empresa padrão (null). Maiúscula e acento são corrigidos; um nome que não
 * pode ser de empresa vira 404: cair na padrão faria o cliente agendar em outra empresa sem perceber.
 */
export function slugDaUrl(pathname = typeof window !== 'undefined' ? window.location.pathname : ''): string | null {
  const partes = pathname.split('/').filter(Boolean);
  const candidato = partes[0] === 'totem' ? partes[1] : partes[0];
  return candidato ? lerSlug(candidato) : null;
}

/** Pedaço do link como slug: corrige maiúscula e acento; o que não pode ser empresa vira SLUG_INVALIDO */
export function lerSlug(candidato: string): string {
  let slug = candidato;
  try { slug = decodeURIComponent(candidato); } catch { /* % solto no link: segue como veio e vira inválido */ }
  slug = slug.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return slugValido(slug) ? slug : SLUG_INVALIDO;
}

/** Link público de agendamento de uma empresa (sem slug: o da empresa padrão). Sem VITE_AUTOATENDIMENTO_URL, o /totem do portal */
export function linkDeAgendamento(slug?: string): string {
  if (slug === EMPRESA_PADRAO_SLUG) slug = undefined; // a empresa padrão vive na raiz do totem
  const base = getAutoatendimentoUrl() ?? `${window.location.origin}/totem/`;
  return slug ? new URL(slug, base.endsWith('/') ? base : `${base}/`).toString() : base;
}

/** Página pública da Kore (/kore no host do painel). No host do totem, /kore seria lido como empresa: use a variável */
export function linkDaLandingKore(): string {
  const url = readEnv().VITE_KORE_LANDING_URL?.trim();
  return url && /^https?:\/\//.test(url) ? url : '/kore';
}
