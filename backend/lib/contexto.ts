import { HttpError } from './http';
import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Empresa da requisição (ou da tarefa em segundo plano). Toda consulta do Prisma da aplicação roda com ela no
 * app.empresa_id da transação; sem empresa, o RLS não devolve nada e não deixa gravar (fail-closed).
 * Mutável dentro da requisição: começa na empresa padrão (rotas públicas sem :slug) e a autenticação troca pela do
 * usuário (vinda do banco, nunca do body/query).
 */
export type Contexto = { empresaId: string | null };
export const contexto = new AsyncLocalStorage<Contexto>();

export const empresaAtual = () => contexto.getStore()?.empresaId ?? null;
export const definirEmpresa = (empresaId: string | null) => {
  const store = contexto.getStore();
  if (!store) throw new Error('definirEmpresa fora de um contexto de requisição.');
  store.empresaId = empresaId;
};
/** Roda fn presa a uma empresa (tarefas em segundo plano, Super Admin agindo numa empresa) */
export const naEmpresa = <T>(empresaId: string, fn: () => Promise<T>) => contexto.run({ empresaId }, fn);

/** Empresa do contexto, obrigatória: sem ela a operação falha fechado (não há "empresa qualquer") */
export const idEmpresa = () => {
  const id = empresaAtual();
  if (!id) throw new HttpError(403, 'Operação sem empresa definida.');
  return id;
};
