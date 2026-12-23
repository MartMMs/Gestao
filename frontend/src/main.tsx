import React, { StrictMode, Component, ErrorInfo, ReactNode, Suspense, lazy } from 'react';
import {createRoot} from 'react-dom/client';
import * as Sentry from '@sentry/react';
import { sanitizarEvento, sanitizarTrilha } from './config/sentryPrivacidade';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './AuthContext';
import { ConfirmacaoSaidaHost } from './components/ConfirmacaoSaida';
import { isAutoatendimentoHost, noCaminho } from './config/hosts';
// Ícones do próprio build (sem depender do Google Fonts: sem internet viravam texto cru)
import 'material-symbols/outlined.css';
import './index.css';

// A cor por empresa foi aposentada (visual único da Kore): limpa a cópia antiga deixada no aparelho
try { localStorage.removeItem('gestao:cor-sistema'); } catch { /* sem localStorage */ }

// Libera os ícones quando a fonte deles termina de baixar (ver index.css): antes disso apareceriam como palavras.
// Se o download falhar, libera também: a palavra ("schedule") ao menos diz o que o botão faz; invisível não diria nada
const liberarIcones = () => document.documentElement.classList.add('icones-ok');
if (document.fonts?.load) {
  document.fonts.load('24px "Material Symbols Outlined"', 'spa').finally(liberarIcones).catch(() => {});
} else {
  liberarIcones(); // navegador sem a API de fontes: comportamento de antes
}

// Erros da tela chegam ao Sentry só com VITE_SENTRY_DSN no .env do build (sem ela, ficam só no console do aparelho)
const SENTRY_DSN: string = import.meta.env.VITE_SENTRY_DSN ?? '';

if (SENTRY_DSN) {
  // Inicialize o Sentry antes de renderizar a aplicação
  // LGPD: limpeza em config/sentryPrivacidade.ts (sem texto livre, sem query, sem cookies/cabeçalhos)
  Sentry.init({
    dsn: SENTRY_DSN,
    tracesSampleRate: 0.1,
    sendDefaultPii: false,
    beforeBreadcrumb: sanitizarTrilha,
    beforeSend: sanitizarEvento,
  });
}

// Contra clickjacking: o portal não funciona dentro de iframe de outro site (a CSP por meta tag não cobre isso;
// em produção, configure também o cabeçalho "Content-Security-Policy: frame-ancestors 'none'" no servidor web)
if (window.top && window.top !== window.self) {
  document.documentElement.innerHTML = '';
  throw new Error('Esta aplicação não pode ser aberta dentro de outro site.');
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      retry: 1,
    },
  },
});

// Portal e totem em chunks separados: o aparelho do totem não baixa o código do portal da equipe
const App = lazy(() => import('./App'));

// No subdomínio do totem o portal da equipe nem é carregado (sem botão de voltar ao login)
const AutoatendimentoStandalone = lazy(() => import('./features/autoatendimento/components/AutoatendimentoView')
  .then((module) => ({ default: module.AutoatendimentoView })));

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMsg: string;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  declare props: Readonly<ErrorBoundaryProps>;

  public state: ErrorBoundaryState = { 
    hasError: false, 
    errorMsg: '' 
  };

  constructor(props: ErrorBoundaryProps) {
    super(props);
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMsg: error.message || 'Um erro inesperado ocorreu.' };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Erro React Capturado:', error, errorInfo);
    
    // Registra o erro e a árvore de componentes onde ele ocorreu
    if (SENTRY_DSN) {
      Sentry.captureException(error, {
        extra: {
          componentStack: errorInfo.componentStack
        }
      });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-background p-4 font-sans">
          <div className="bg-red-50 p-8 rounded-3xl max-w-lg text-center border border-red-200 shadow-xl">
            <h1 className="text-2xl font-semibold tracking-tight text-red-600 mb-2">Algo deu errado nesta tela.</h1>
            <p className="text-gray-600 mb-4">Nenhum dado foi perdido. Recarregue a página; se o problema continuar, avise o suporte.</p>
            <details className="text-left text-xs text-gray-500">
              <summary className="cursor-pointer">Detalhes técnicos</summary>
              <code className="mt-2 block bg-white p-3 rounded-xl text-red-500 overflow-auto border border-red-100">{this.state.errorMsg}</code>
            </details>
            <button onClick={() => window.location.reload()} className="mt-6 bg-red-600 hover:bg-red-700 text-white px-6 py-2 rounded-xl font-bold uppercase tracking-wider transition-colors">
              Recarregar Página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Agendamento público segue o tema do aparelho do cliente (claro/escuro)
if (isAutoatendimentoHost() || noCaminho('/totem')) document.documentElement.classList.toggle('dark', window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
// Painel do Super Admin: /master no host do painel (nunca no do totem), sem a sessão da equipe
const ehPainelMaster = !isAutoatendimentoHost() && /^\/master(\/|$)/.test(window.location.pathname);
// Página pública da plataforma (planos e teste grátis): /kore no host do painel, sem a sessão da equipe
const ehLandingKore = !isAutoatendimentoHost() && /^\/kore\/?$/.test(window.location.pathname);
const KoreLandingLazy = lazy(() => import('./features/kore/components/KoreLandingView').then((m) => ({ default: m.KoreLandingView })));
const MasterViewLazy = lazy(() => import('./features/master/components/MasterView').then((m) => ({ default: m.MasterView })));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ConfirmacaoSaidaHost />
      <QueryClientProvider client={queryClient}>
        {ehLandingKore ? (
          <AuthProvider>
            <Suspense fallback={<div className="min-h-screen" />}>
              <KoreLandingLazy />
            </Suspense>
          </AuthProvider>
        ) : ehPainelMaster ? (
          <Suspense fallback={<div className="min-h-screen" role="status" aria-label="Carregando"><div className="skeleton h-1 w-full rounded-none" /></div>}>
            <MasterViewLazy />
          </Suspense>
        ) : isAutoatendimentoHost() || noCaminho('/totem') ? (
          <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm opacity-70">Carregando Totem de Autoatendimento...</div>}>
            <AutoatendimentoStandalone />
          </Suspense>
        ) : (
          <AuthProvider>
            <Suspense fallback={<div className="min-h-screen" role="status" aria-label="Carregando"><div className="skeleton h-1 w-full rounded-none" /></div>}>
              <App />
            </Suspense>
          </AuthProvider>
        )}
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
