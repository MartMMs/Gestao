import { useEffect, useRef } from 'react';

type Turnstile = {
  render: (el: HTMLElement, opcoes: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global { interface Window { turnstile?: Turnstile } }

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let carregando: Promise<Turnstile> | null = null;

// Um <script> só por página, mesmo com o widget montado de novo a cada tentativa
const carregarTurnstile = () => {
  carregando ??= new Promise<Turnstile>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')));
    script.onerror = () => { carregando = null; reject(new Error('turnstile')); };
    document.head.appendChild(script);
  });
  return carregando;
};

/**
 * Desafio anti-robô da Cloudflare no link público. `onToken(null)` quando expira ou falha: a confirmação volta a
 * pedir o desafio. Para um token novo depois de um envio (cada token vale uma vez), monte de novo com outra `key`.
 */
export function TurnstileWidget({ siteKey, onToken, onErro }: { siteKey: string; onToken: (token: string | null) => void; onErro: (mensagem: string) => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const retornos = useRef({ onToken, onErro });
  retornos.current = { onToken, onErro };

  useEffect(() => {
    let id: string | null = null;
    let ativo = true;
    carregarTurnstile().then((turnstile) => {
      if (!ativo || !caixa.current) return;
      id = turnstile.render(caixa.current, {
        sitekey: siteKey,
        language: 'pt-BR',
        callback: (token: string) => retornos.current.onToken(token),
        'expired-callback': () => { retornos.current.onToken(null); retornos.current.onErro('A verificação expirou. Refaça o desafio para confirmar.'); },
        'error-callback': () => { retornos.current.onToken(null); retornos.current.onErro('Não foi possível carregar a verificação. Tente de novo.'); },
      });
    }).catch(() => { if (ativo) retornos.current.onErro('Não foi possível carregar a verificação anti-robô. Confira a conexão e tente de novo.'); });
    return () => {
      ativo = false;
      if (id) window.turnstile?.remove(id);
    };
  }, [siteKey]);

  return <div ref={caixa} className="flex justify-center min-h-[65px]" aria-label="Verificação anti-robô" />;
}
