import type { Breadcrumb, ErrorEvent } from '@sentry/react';
import { redactSensitiveData } from '@shared/redact';

// LGPD: nada que o Sentry recebe pode carregar nome de cliente. O redact mascara CPF, telefone e e-mail, mas não
// reconhece um nome solto numa frase: por isso texto livre (mensagem do erro, clique, console) não sai; o stack sim

const semQuery = (url?: string) => url?.split('?')[0];

/** "…/assets/SupervisorClientesTab-B3x9.js" ou "src/…/SupervisorClientesTab.tsx" -> "SupervisorClientesTab" */
const origemDoArquivo = (arquivo?: string) => {
  const nome = arquivo?.split(/[\\/]/).pop()?.split('?')[0].replace(/\.[cm]?[jt]sx?$/, '').replace(/-[A-Za-z0-9_]{6,}$/, '');
  return nome && /^[A-Za-z][\w.-]*$/.test(nome) ? nome : null;
};

type ExcecaoSentry = NonNullable<NonNullable<ErrorEvent['exception']>['values']>[number];

/** Tipo do erro + componente/arquivo do frame mais alto do app (frames vêm do mais antigo ao mais recente) */
export const resumoDaExcecao = (excecao: ExcecaoSentry) => {
  const frames = excecao.stacktrace?.frames ?? [];
  const topo = [...frames].reverse().find((f) => f.in_app !== false && origemDoArquivo(f.filename));
  const origem = origemDoArquivo(topo?.filename);
  const tipo = excecao.type || 'Error';
  return origem ? `${tipo} em ${origem}` : tipo;
};

export const sanitizarEvento = (event: ErrorEvent): ErrorEvent => {
  for (const excecao of event.exception?.values ?? []) excecao.value = resumoDaExcecao(excecao);
  if (event.message) event.message = 'Mensagem sanitizada';
  if (event.logentry) event.logentry = { message: 'Mensagem sanitizada' };
  if (event.request) {
    event.request.url = semQuery(event.request.url);
    delete event.request.query_string; delete event.request.cookies; delete event.request.headers;
  }
  if (event.transaction) event.transaction = semQuery(event.transaction);
  return redactSensitiveData(event) as ErrorEvent;
};

export const sanitizarTrilha = (crumb: Breadcrumb): Breadcrumb | null => {
  // Console: qualquer texto da tela pode ter ido para um log
  if (crumb.category === 'console') return null;
  // Clique: o seletor pode trazer texto/atributo do botão ou da linha da tabela (nome do cliente); fica só o fato
  if (crumb.category?.startsWith('ui.')) return { ...crumb, message: crumb.category, data: undefined };
  for (const campo of ['url', 'from', 'to'] as const) if (crumb.data?.[campo]) crumb.data[campo] = semQuery(String(crumb.data[campo]));
  return redactSensitiveData(crumb) as Breadcrumb;
};
