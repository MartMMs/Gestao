// Página pública /kore (planos e teste grátis) e conta do proprietário (aceite dos Termos, primeiros passos)
import { getApiUrl } from '../../../config/api';
import { fetchApi } from '../../../api';

export type Plano = { nome: string; profissionaisInclusos: number; limiteProfissionais: number; valorBaseCentavos: number; valorPorProfissionalExtraCentavos: number };
export type InfoPublica = {
  planos: Record<'solo' | 'start' | 'pro' | 'scale', Plano>;
  segmentos: Record<string, string>;
  diasTrial: number;
  contatoPrivacidade: string;
  versaoTermos: string;
  turnstileSiteKey?: string;
};
export type NovoTrial = {
  nomeEmpresa: string; segmento: string; nomeProprietario: string; email: string; whatsapp: string; senha: string;
  sozinho: boolean; aceiteTermos: boolean; turnstileToken?: string | null;
};
export type ContaTermos = { proprietario: boolean; pendente: boolean; versao: string; contatoPrivacidade: string; trialAte?: string; slug?: string };

const publico = async <T,>(caminho: string, init: RequestInit = {}): Promise<T> => {
  const r = await fetch(`${getApiUrl()}${caminho}`, {
    ...init, credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', ...init.headers },
  });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof corpo?.erro === 'string' ? corpo.erro : 'Não foi possível concluir agora. Tente de novo.');
  return corpo as T;
};

export const lerInfoPublica = () => publico<InfoPublica>('/publico/info');

/** Cria a conta de teste; quem chama entra com o login do portal (handleLogin do AuthContext grava a sessão) */
export const criarTrial = (dados: NovoTrial) =>
  publico<{ slug: string; email: string }>('/publico/trial', { method: 'POST', body: JSON.stringify(dados) });

export const lerContaTermos = (token: string | null) => fetchApi('/conta/termos', token) as Promise<ContaTermos>;
export const aceitarTermos = (token: string | null) => fetchApi('/conta/termos', token, { method: 'POST', body: '{}' }) as Promise<{ pendente: false }>;

export const reais = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0 });
