import React from 'react';
import { useModal } from '../../../hooks/useModal';
import { linkDeAgendamento } from '../../../config/hosts';
import { formatarReais } from '../../../utils/formatters';
import { type EmpresaMaster, type UsuarioMaster } from '../masterApi';

export const reais = (centavos: number) => formatarReais(centavos / 100);
export const BOTAO = 'min-h-[44px] sm:min-h-[40px] px-3.5 rounded-md text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors';
export const PRIMARIO = `${BOTAO} kore-cta`;
export const SECUNDARIO = `${BOTAO} kore-btn-sec`;
export const PERIGO = `${BOTAO} bg-[var(--k-perigo)] text-white hover:opacity-90`;
export const CAMPO = 'w-full min-h-[44px] sm:min-h-[40px] rounded-md border border-[var(--k-borda)] bg-[var(--k-bg)] px-3 text-sm text-[var(--k-texto)] placeholder:text-[var(--k-suave)] focus:outline-none focus:ring-2 focus:ring-[var(--k-anel)] focus:border-[var(--k-suave)]';
export const CARTAO = 'bg-[var(--k-surf)] border border-[var(--k-borda)] rounded-lg';
export const NUM = 'font-mono tabular-nums';
export const MODULOS = [
  ['moduloAutoatendimento', 'Autoatendimento', 'AA'], ['moduloWhatsapp', 'WhatsApp', 'WA'], ['moduloAnamnese', 'Anamnese', 'AN'], ['moduloRh', 'RH', 'RH'],
] as const;
export type CampoModulo = (typeof MODULOS)[number][0];
// Papéis da empresa: Supervisor (o máximo do cliente), Recepção e Profissional. `admin` só aparece em conta legada
export const PAPEIS: Partial<Record<UsuarioMaster['papel'], string>> = { supervisor: 'Supervisor', receptionist: 'Recepção', collaborator: 'Profissional' };
export const nomePapel = (p: UsuarioMaster['papel']) => PAPEIS[p] ?? 'Supervisor (legado)';
const STATUS_ROTULO: Record<string, string> = { ativa: 'Ativa', trial: 'Trial', suspensa: 'Suspensa' };
export const testeVencido = (e: EmpresaMaster) => e.status === 'trial' && e.trialAte !== null && new Date(e.trialAte).getTime() < Date.now();
export const rotuloStatus = (e: EmpresaMaster) => (testeVencido(e) ? 'Teste vencido' : STATUS_ROTULO[e.status] ?? e.status);
export const STATUS_PONTO: Record<string, string> = { ativa: '#22C55E', trial: '#EAB308', suspensa: '#71717A' };
export { EMPRESA_PADRAO_SLUG as SLUG_PADRAO } from '@shared/loginAparencia';

/** Link público de agendamento da empresa: a mesma regra do totem (a empresa padrão vai sem slug) */
/** Tela de login da empresa no portal */
export const linkLogin = (slug: string) => `/login/${slug}`;
export const linkAgendamento = (slug: string) => linkDeAgendamento(slug);

export const copiar = async (texto: string) => {
  try { await navigator.clipboard.writeText(texto); return true; } catch { return false; }
};
export const mensagem = (err: unknown, padrao: string) => (err instanceof Error ? err.message : padrao);

export function Modal({ titulo, onClose, children, largo = false }: { titulo: string; onClose: () => void; children: React.ReactNode; largo?: boolean }) {
  useModal(true, onClose);
  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div role="dialog" aria-modal="true" aria-label={titulo}
        className={`bg-[var(--k-surf)] text-[var(--k-texto)] border border-[var(--k-borda)] w-full ${largo ? 'sm:max-w-5xl' : 'sm:max-w-lg'} max-h-[94vh] overflow-y-auto rounded-t-lg sm:rounded-lg p-4 sm:p-6 space-y-4 shadow-2xl`}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold tracking-tight">{titulo}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="h-10 w-10 rounded-md inline-flex items-center justify-center text-[var(--k-suave)] hover:bg-[var(--k-hover)] hover:text-[var(--k-texto)]">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Aviso({ tom, children }: { tom: 'erro' | 'ok'; children: React.ReactNode }) {
  return tom === 'erro'
    ? <p role="alert" className="text-sm text-[var(--k-perigo)] border border-[var(--k-borda)] border-l-2 border-l-[var(--k-perigo)] rounded-md px-3 py-2 bg-[var(--k-bg)]">{children}</p>
    : <p role="status" className="text-sm text-[var(--k-texto)] border border-[var(--k-borda)] border-l-2 border-l-[#22C55E] rounded-md px-3 py-2 bg-[var(--k-bg)]">{children}</p>;
}

export function SenhaGerada({ titulo, para, senha, onClose }: { titulo: string; para: string; senha: string; onClose: () => void }) {
  return (
    <Modal titulo={titulo} onClose={onClose}>
      <p className="text-sm">{para}. Ela <strong>não aparece de novo</strong>; no primeiro acesso a pessoa cria a própria senha.</p>
      <code data-testid="senha-provisoria" className={`block ${NUM} text-base font-semibold bg-[var(--k-bg)] border border-[var(--k-borda)] px-3 py-2 rounded-md break-all`}>{senha}</code>
    </Modal>
  );
}
