import { useEffect, useRef, useState } from 'react';

type Turnstile = {
  render: (el: HTMLElement, opcoes: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global { interface Window { turnstile?: Turnstile } }

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
// Bloqueador (AdBlock, Brave Shields, DNS) às vezes nem dispara onerror: sem a API em 7 s, conta como bloqueado
const PRAZO_CARREGAR_MS = 7000;
let carregando: Promise<Turnstile> | null = null;

// Um <script> só por página, mesmo com o widget montado de novo a cada tentativa
const carregarTurnstile = () => {
  carregando ??= new Promise<Turnstile>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const falhou = () => { carregando = null; reject(new Error('turnstile')); };
    const prazo = window.setTimeout(falhou, PRAZO_CARREGAR_MS);
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => { window.clearTimeout(prazo); if (window.turnstile) resolve(window.turnstile); else falhou(); };
    script.onerror = () => { window.clearTimeout(prazo); falhou(); };
    document.head.appendChild(script);
  });
  return carregando;
};

// "Tentar novamente": tira o script que falhou para o navegador buscar de novo (sem F5)
const descartarScript = () => {
  carregando = null;
  document.querySelectorAll(`script[src="${SCRIPT}"]`).forEach((s) => s.remove());
};

type Falha = 'bloqueado' | 'expirado' | null;

/**
 * Desafio anti-robô da Cloudflare (link público e trial). `onToken(null)` quando expira ou falha: o envio fica travado
 * até haver token. Se não carregar, mostra um aviso simples com "Tentar novamente" (e o WhatsApp da empresa, se houver).
 * Para um token novo depois de um envio (cada token vale uma vez), monte de novo com outra `key`.
 */
export function TurnstileWidget({ siteKey, onToken, whatsapp }: { siteKey: string; onToken: (token: string | null) => void; whatsapp?: string | null }) {
  const caixa = useRef<HTMLDivElement>(null);
  const aoToken = useRef(onToken);
  aoToken.current = onToken;
  const [falha, setFalha] = useState<Falha>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let id: string | null = null;
    let ativo = true;
    carregarTurnstile().then((turnstile) => {
      if (!ativo || !caixa.current) return;
      id = turnstile.render(caixa.current, {
        sitekey: siteKey,
        language: 'pt-BR',
        callback: (token: string) => { setFalha(null); aoToken.current(token); },
        'expired-callback': () => { aoToken.current(null); setFalha('expirado'); },
        'error-callback': () => { aoToken.current(null); setFalha('bloqueado'); },
      });
    }).catch(() => { if (ativo) { aoToken.current(null); setFalha('bloqueado'); } });
    return () => {
      ativo = false;
      if (id) window.turnstile?.remove(id);
    };
  }, [siteKey, tentativa]);

  const tentarDeNovo = () => {
    if (falha === 'bloqueado') descartarScript();
    setFalha(null);
    setTentativa((n) => n + 1);
  };
  const numeroWhats = whatsapp?.replace(/\D/g, '');

  return (
    <div className="flex flex-col items-center gap-2">
      <div ref={caixa} key={tentativa} className="flex justify-center min-h-[65px]" aria-label="Verificação de segurança" />
      {falha && (
        <div role="alert" className="w-full rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">{falha === 'expirado' ? 'A verificação de segurança expirou.' : 'A verificação de segurança não carregou.'}</p>
          {falha === 'bloqueado' && (
            <p className="mt-1">Se você usa bloqueador de anúncios ou o Brave, pause-o para este site e toque em Tentar novamente.</p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" onClick={tentarDeNovo} className="min-h-11 rounded-lg bg-amber-900 px-4 text-sm font-semibold text-white">
              {falha === 'expirado' ? 'Atualizar verificação' : 'Tentar novamente'}
            </button>
            {falha === 'bloqueado' && numeroWhats && numeroWhats.length >= 10 && (
              <a href={`https://wa.me/${numeroWhats.length <= 11 ? `55${numeroWhats}` : numeroWhats}`} target="_blank" rel="noopener noreferrer" className="text-sm underline">
                Agendar pelo WhatsApp
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
