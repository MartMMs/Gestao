import { getApiUrl } from '../../config/api';

// Painel do Super Admin: login próprio em cookie HttpOnly só de /api/master (o JS não vê o token).
// Na aba fica só a marca "logado" para abrir direto no painel; o servidor é quem decide (401 = tela de login)
const CHAVE = 'kore-master-logado';
export const tokenMaster = () => sessionStorage.getItem(CHAVE);
export const sairMaster = () => {
  sessionStorage.removeItem(CHAVE);
  void fetch(`${getApiUrl()}/master/sair`, { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' } }).catch(() => undefined);
};

export class ErroMaster extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

export const chamarMaster = async <T,>(caminho: string, init: { method?: string; body?: unknown } = {}): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`${getApiUrl()}/master${caminho}`, {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  } catch {
    throw new ErroMaster('Sem conexão com o servidor.', 0);
  }
  const dados = await res.json().catch(() => ({}));
  if (res.status === 401 && caminho !== '/login') sessionStorage.removeItem(CHAVE);
  if (!res.ok) throw new ErroMaster(dados?.erro || 'Falha na operação.', res.status, dados?.code);
  return dados as T;
};

export const entrarMaster = async (email: string, senha: string, codigo?: string) => {
  const r = await chamarMaster<{ nome: string }>('/login', { method: 'POST', body: { email, senha, ...(codigo ? { codigo } : {}) } });
  sessionStorage.setItem(CHAVE, '1');
  return r;
};

export type EmpresaMaster = {
  id: string; nome: string; slug: string; segmento: string; status: 'ativa' | 'trial' | 'suspensa'; trialAte: string | null;
  planoCodigo: string; planoNome: string; limiteProfissionais: number; profissionaisInclusos: number;
  moduloAutoatendimento: boolean; moduloWhatsapp: boolean; moduloAnamnese: boolean; moduloRh: boolean;
  descontoPercentual: number; valorMensalCustomCentavos: number | null;
  proprietario: { nome: string; email: string | null } | null;
  // WhatsApp de quem criou a conta pelo teste grátis (/kore)
  contatoWhatsapp?: string | null;
  resumo: { totalCentavos: number; profissionais: { ativos: number; limite: number | null } };
};
export type ResumoMaster = { ativas: number; trial: number; suspensas: number; total: number; mrrCentavos: number };
export type CatalogoMaster = {
  planos: Record<string, { nome: string; profissionaisInclusos: number; limiteProfissionais: number; valorBaseCentavos: number; valorPorProfissionalExtraCentavos: number }>;
  segmentos: Record<string, { nome: string }>;
};

// Gestão de uma empresa (Central Master)
export type UsuarioMaster = {
  id: string; nome: string; email: string | null; usuario: string | null; papel: 'admin' | 'supervisor' | 'receptionist' | 'collaborator';
  ativo: boolean; proprietario: boolean; trocarSenha: boolean;
};
export type AparenciaMaster = import('../company/loginAparenciaApi').AparenciaLogin & { nomeEmpresa: string; modoSolo: boolean } & Record<keyof PerfilMaster, string | null>;
export type PerfilMaster = { slogan: string; termoAtendimento: string; termoProfissional: string; termoEspaco: string; termoServico: string };

/** Upload de imagem do login (corpo binário): o chamarMaster só manda JSON */
export const enviarImagemMaster = async (empresaId: string, tipo: 'capa' | 'logo', arquivo: File): Promise<AparenciaMaster> => {
  const res = await fetch(`${getApiUrl()}/master/empresas/${empresaId}/imagem/${tipo}`, {
    method: 'POST', credentials: 'include', body: arquivo, headers: { 'Content-Type': arquivo.type, 'X-Requested-With': 'XMLHttpRequest' },
  }).catch(() => { throw new ErroMaster('Sem conexão com o servidor.', 0); });
  const dados = await res.json().catch(() => ({}));
  if (!res.ok) throw new ErroMaster(dados?.erro || 'Falha ao enviar a imagem.', res.status, dados?.code);
  return dados;
};
