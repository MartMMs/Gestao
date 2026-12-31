import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { KoreLogo } from '../../../components/KoreMarca';
import { useQuery } from '@tanstack/react-query';
import { emailValido } from '@shared/clientes';
import { termosPlataforma, CONTATO_PRIVACIDADE_PADRAO } from '@shared/documentosLegais';
import { validarSenha } from '@shared/senha';
import { normalizarTelefone, telefoneValido } from '@shared/validadores';
import { TurnstileWidget } from '../../autoatendimento/components/TurnstileWidget';
import { linkDeAgendamento } from '../../../config/hosts';
import { useAuth } from '../../../AuthContext';
import { criarTrial, lerInfoPublica, reais, type InfoPublica } from '../services/koreService';

// Página pública da plataforma (/kore): proposta, diferenciais reais, planos, FAQ e o teste grátis de 14 dias.
// Paleta sóbria da Kore (a mesma do /master): zinco com um acento vermelho, claro ou escuro conforme o aparelho
const TEMA = `
.kore-lp{--k-bg:var(--kore-bg);--k-surf:var(--kore-surface);--k-borda:var(--kore-border);--k-texto:var(--kore-text);--k-suave:var(--kore-muted);--k-acento:var(--kore-accent);--k-cta:var(--kore-accent);--k-cta-hover:var(--kore-accent-bright);--k-anel:rgba(155,19,19,.25)}
@media (prefers-color-scheme: dark){.kore-lp{--k-bg:var(--kore-dark-bg);--k-surf:var(--kore-dark-surface);--k-borda:var(--kore-dark-border);--k-texto:var(--kore-dark-text);--k-suave:var(--kore-dark-muted);--k-acento:var(--kore-soft);--k-cta:var(--kore-accent-bright);--k-cta-hover:var(--kore-accent);--k-anel:rgba(255,168,150,.25)}}
`;
const CARTAO = 'rounded-lg border border-[var(--k-borda)] bg-[var(--k-surf)]';
const BOTAO = 'inline-flex min-h-11 items-center justify-center rounded-md px-5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--k-anel)]';
const PRIMARIO = `${BOTAO} bg-[var(--k-cta)] text-white hover:bg-[var(--k-cta-hover)] disabled:opacity-50`;
const SECUNDARIO = `${BOTAO} border border-[var(--k-borda)] bg-[var(--k-surf)] text-[var(--k-texto)] hover:border-[var(--k-suave)]`;
const CAMPO = 'mt-1 w-full min-h-11 rounded-md border border-[var(--k-borda)] bg-[var(--k-bg)] px-3 text-base sm:text-sm text-[var(--k-texto)] focus:outline-none focus:ring-2 focus:ring-[var(--k-anel)]';

const DIFERENCIAIS = [
  { icone: 'event_available', titulo: 'Zero agendamento duplicado', texto: 'Cada horário é travado na hora de gravar. Dois atendentes (ou o cliente pelo link) nunca marcam o mesmo horário do mesmo profissional.' },
  { icone: 'shield', titulo: 'Link de agendamento anti-trote', texto: 'Cada número tem limite de reservas, e você tira do link quem marca e não aparece.' },
  { icone: 'health_and_safety', titulo: 'LGPD com anamnese segura', texto: 'Consentimento registrado com data e versão, ficha de saúde que a recepção não lê e registro de quem abriu a de cada cliente.' },
  { icone: 'groups', titulo: 'Modo Solo ou Equipe', texto: 'Trabalha sozinho? Uma tela simples. Tem equipe? Escala, folgas, trocas de turno e comissões.' },
];

const FAQ = [
  { p: 'Precisa de cartão para testar?', r: 'Não. Você cria a conta com e-mail e WhatsApp e testa por 14 dias a agenda, o link de agendamento, a equipe e os relatórios. Os lembretes por WhatsApp são liberados à parte. Para continuar depois, escolhe um plano.' },
  { p: 'Funciona no celular?', r: 'Sim. O painel e o link de agendamento funcionam no navegador do celular, do computador ou de um tablet na recepção, sem instalar nada.' },
  { p: 'Meus dados ficam isolados dos de outras empresas?', r: 'Sim. Cada empresa só lê os próprios dados, e quem garante essa separação é o banco de dados, não só a tela. Você é a controladora dos dados dos seus clientes; o Kore só opera o sistema para você.' },
  { p: 'Posso cancelar quando quiser?', r: 'Sim, sem multa e sem fidelidade. Antes de sair, você pode pedir a exportação dos seus dados.' },
];

const ORDEM_PLANOS = ['solo', 'start', 'pro', 'scale'] as const;
// Entrada (Solo/Start) focada em agenda e organização; WhatsApp é argumento de upgrade (ativado pelo /master)
const RECURSOS_EXTRAS: Record<(typeof ORDEM_PLANOS)[number], string[]> = {
  solo: ['Modo Solo: uma tela simples para quem atende sozinho'],
  start: ['Equipe, escala, folgas e comissões'],
  pro: ['Tudo do Start', 'Lembretes automáticos por WhatsApp*'],
  scale: ['Tudo do Pro para equipes grandes', 'Lembretes automáticos por WhatsApp*'],
};

function Icone({ nome, className = '' }: { nome: string; className?: string }) {
  return <span className={`material-symbols-outlined ${className}`} aria-hidden="true">{nome}</span>;
}

export function KoreLandingView() {
  const { data: info } = useQuery({ queryKey: ['kore-info'], queryFn: lerInfoPublica, staleTime: 5 * 60_000 });
  const [formAberto, setFormAberto] = useState(false);
  const formRef = useRef<HTMLElement>(null);
  const contato = info?.contatoPrivacidade ?? CONTATO_PRIVACIDADE_PADRAO;

  useEffect(() => { document.title = 'Kore · Agenda, equipe e clientes num só lugar'; }, []);
  const comecar = () => {
    setFormAberto(true);
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <div className="kore-lp min-h-screen overflow-x-hidden bg-[var(--k-bg)] text-[var(--k-texto)] antialiased" style={{ colorScheme: 'light dark' } as CSSProperties}>
      <style>{TEMA}</style>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5">
        <a href="/kore" aria-label="Kore, página inicial" className="inline-flex items-center gap-2 font-semibold tracking-tight">
          <KoreLogo tamanho="sm" />
        </a>
        <a href="/" className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-[var(--k-suave)] hover:text-[var(--k-texto)]">Entrar</a>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-10 sm:pt-16">
          <p className="text-sm font-medium text-[var(--k-acento)]">Para clínicas, spas, salões e estúdios</p>
          <h1 className="mt-3 max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Agenda, equipe e clientes num só lugar, sem horário duplicado.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-[var(--k-suave)] sm:text-lg">
            Seu cliente marca pelo link, a recepção confirma num toque e a ficha de anamnese chega protegida pela LGPD.
            Configure em minutos e teste {info?.diasTrial ?? 14} dias grátis, sem cartão.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <button type="button" className={PRIMARIO} onClick={comecar}>Começar {info?.diasTrial ?? 14} dias grátis</button>
            <a className={SECUNDARIO} href={linkDeAgendamento()} target="_blank" rel="noopener">
              Ver agendamento ao vivo <Icone nome="arrow_outward" className="ml-1.5 text-base" />
            </a>
          </div>
        </section>

        <section aria-labelledby="dif-titulo" className="border-y border-[var(--k-borda)] bg-[var(--k-surf)]">
          <div className="mx-auto max-w-6xl px-5 py-14">
            <h2 id="dif-titulo" className="text-2xl font-semibold tracking-tight">O que já vem pronto</h2>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {DIFERENCIAIS.map((d) => (
                <li key={d.titulo} className="rounded-lg border border-[var(--k-borda)] bg-[var(--k-bg)] p-5">
                  <Icone nome={d.icone} className="text-2xl text-[var(--k-acento)]" />
                  <h3 className="mt-3 font-semibold">{d.titulo}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--k-suave)]">{d.texto}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <Planos info={info} onComecar={comecar} />

        {formAberto && (
          <section ref={formRef} aria-labelledby="trial-titulo" className="mx-auto max-w-xl scroll-mt-6 px-5 pb-16">
            <FormularioTrial info={info} contato={contato} />
          </section>
        )}

        <section aria-labelledby="faq-titulo" className="mx-auto max-w-3xl px-5 pb-20">
          <h2 id="faq-titulo" className="text-2xl font-semibold tracking-tight">Perguntas frequentes</h2>
          <div className="mt-6 space-y-3">
            {FAQ.map((f) => (
              <details key={f.p} className={`${CARTAO} group p-4`}>
                <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-4 font-medium">
                  {f.p}
                  <Icone nome="expand_more" className="shrink-0 text-[var(--k-suave)] transition-transform group-open:rotate-180" />
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-[var(--k-suave)]">{f.r}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--k-borda)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-8 text-sm text-[var(--k-suave)] sm:flex-row sm:justify-between">
          <span>Kore · sistema de gestão para atendimentos com hora marcada</span>
          <span>Privacidade e encarregado (DPO): <a className="underline" href={`mailto:${contato}`}>{contato}</a></span>
        </div>
      </footer>
    </div>
  );
}

function Planos({ info, onComecar }: { info?: InfoPublica; onComecar: () => void }) {
  return (
    <section aria-labelledby="planos-titulo" className="mx-auto max-w-6xl px-5 py-16">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <h2 id="planos-titulo" className="text-2xl font-semibold tracking-tight">Planos e preços</h2>
        <p className="text-sm font-medium text-[var(--k-acento)]">Todos com {info?.diasTrial ?? 14} dias grátis, sem cartão</p>
      </div>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {info ? ORDEM_PLANOS.map((codigo) => {
          const p = info.planos[codigo];
          // Destaque visual sem selo de popularidade: "mais escolhido" só com clientes reais que o comprovem
          const destaque = codigo === 'start';
          return (
            <li key={codigo} className={`${CARTAO} flex flex-col p-5 ${destaque ? 'border-2 border-[var(--kore-accent)]' : ''}`}>
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">{p.nome}</h3>
                {destaque && <span className="rounded-md bg-[var(--kore-deep)] px-2 py-0.5 text-xs font-medium text-[var(--kore-soft)]">Recomendado para equipes</span>}
              </div>
              <p className="mt-4"><span className="text-3xl font-semibold tracking-tight">{reais(p.valorBaseCentavos)}</span><span className="text-sm text-[var(--k-suave)]">/mês</span></p>
              <ul className="mt-4 flex-1 space-y-2 text-sm text-[var(--k-suave)]">
                <li>{p.limiteProfissionais === 1 ? '1 profissional (você)' : `${p.profissionaisInclusos} profissionais inclusos`}</li>
                {p.valorPorProfissionalExtraCentavos > 0 && <li>+ {reais(p.valorPorProfissionalExtraCentavos)} por profissional extra</li>}
                <li>Agenda, clientes e link de agendamento anti-trote</li>
                {RECURSOS_EXTRAS[codigo].map((r) => (
                  <li key={r} className="flex items-start gap-1.5 text-[var(--k-texto)]"><Icone nome="add" className="text-base leading-5 text-[var(--k-acento)]" />{r}</li>
                ))}
              </ul>
              <button type="button" className={`${destaque ? PRIMARIO : SECUNDARIO} mt-5 w-full`} onClick={onComecar}>Testar grátis</button>
            </li>
          );
        }) : <li className="skeleton h-64 rounded-2xl sm:col-span-full" role="status" aria-label="Carregando planos" />}
      </ul>
      <p className="mt-4 text-xs text-[var(--k-suave)]">* Lembretes automáticos por WhatsApp: recurso dos planos Pro e Scale, liberado pela equipe Kore após conferir o número (protege a sua conta contra bloqueio). Nos outros planos, disponível como módulo adicional sob demanda. Valores mensais.</p>
    </section>
  );
}

function FormularioTrial({ info, contato }: { info?: InfoPublica; contato: string }) {
  const id = useId();
  const { handleLogin } = useAuth();
  const [dados, setDados] = useState({ nomeEmpresa: '', segmento: 'geral', nomeProprietario: '', email: '', whatsapp: '', senha: '', sozinho: false, aceiteTermos: false });
  const [token, setToken] = useState<string | null>(null);
  const [chaveDesafio, setChaveDesafio] = useState(0);
  const [verTermos, setVerTermos] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const mudar = (campo: keyof typeof dados) => (e: { target: { value: string; checked?: boolean; type?: string } }) =>
    setDados((d) => ({ ...d, [campo]: e.target.type === 'checkbox' ? Boolean(e.target.checked) : e.target.value }));
  const precisaDesafio = Boolean(info?.turnstileSiteKey);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    // Mesmas regras da API, para o erro aparecer antes de enviar
    if (dados.nomeEmpresa.trim().length < 2) return setErro('Informe o nome da empresa.');
    if (dados.nomeProprietario.trim().length < 3) return setErro('Informe o seu nome (3 letras ou mais).');
    if (!emailValido(dados.email.trim())) return setErro('Informe um e-mail válido.');
    if (!telefoneValido(normalizarTelefone(dados.whatsapp))) return setErro('Informe um WhatsApp válido com DDD.');
    const erroSenha = validarSenha(dados.senha);
    if (erroSenha) return setErro(erroSenha);
    if (!dados.aceiteTermos) return setErro('Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.');
    if (precisaDesafio && !token) return setErro('Confirme que você não é um robô.');
    setEnviando(true);
    setErro(null);
    try {
      const criado = await criarTrial({ ...dados, turnstileToken: token });
      await handleLogin(criado.email, dados.senha);
      window.location.assign('/');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível criar a conta agora.');
      // Cada token do desafio vale uma vez
      setToken(null);
      setChaveDesafio((k) => k + 1);
      setEnviando(false);
    }
  };

  const campo = (nome: keyof typeof dados, rotulo: string, props: Record<string, unknown> = {}) => (
    <label className="block text-sm font-medium" htmlFor={`${id}-${nome}`}>
      {rotulo}
      <input id={`${id}-${nome}`} className={CAMPO} value={dados[nome] as string} onChange={mudar(nome)} required {...props} />
    </label>
  );

  return (
    <form onSubmit={enviar} className={`${CARTAO} space-y-4 p-5 sm:p-6`} noValidate>
      <div>
        <h2 id="trial-titulo" className="text-xl font-semibold tracking-tight">Crie sua conta de teste</h2>
        <p className="mt-1 text-sm text-[var(--k-suave)]">{info?.diasTrial ?? 14} dias grátis. Sem cartão.</p>
      </div>
      {campo('nomeEmpresa', 'Nome da empresa', { autoComplete: 'organization', maxLength: 120 })}
      <label className="block text-sm font-medium" htmlFor={`${id}-segmento`}>
        Segmento
        <select id={`${id}-segmento`} className={CAMPO} value={dados.segmento} onChange={mudar('segmento')}>
          {Object.entries(info?.segmentos ?? { geral: 'Geral & Atendimentos' }).map(([codigo, nome]) => <option key={codigo} value={codigo}>{nome}</option>)}
        </select>
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="h-5 w-5 accent-[var(--k-texto)]" checked={dados.sozinho} onChange={mudar('sozinho')} />
        Trabalho sozinho(a), sem equipe
      </label>
      {campo('nomeProprietario', 'Seu nome', { autoComplete: 'name', maxLength: 120 })}
      {campo('email', 'E-mail (será o seu login)', { type: 'email', autoComplete: 'email', maxLength: 254 })}
      {campo('whatsapp', 'WhatsApp com DDD', { type: 'tel', autoComplete: 'tel', inputMode: 'tel', placeholder: '(11) 98765-4321' })}
      {campo('senha', 'Crie uma senha', { type: 'password', autoComplete: 'new-password', minLength: 8, 'aria-describedby': `${id}-senha-dica` })}
      <p id={`${id}-senha-dica`} className="-mt-2 text-xs text-[var(--k-suave)]">Pelo menos 8 caracteres.</p>

      <div className="rounded-md border border-[var(--k-borda)] p-3">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--k-texto)]" checked={dados.aceiteTermos} onChange={mudar('aceiteTermos')} />
          <span>Li e aceito os Termos de Uso e a Política de Privacidade. Minha empresa é a controladora dos dados dos clientes; o Kore é o operador.</span>
        </label>
        <button type="button" className="mt-2 min-h-11 pl-8 text-sm underline" aria-expanded={verTermos} onClick={() => setVerTermos((v) => !v)}>
          {verTermos ? 'Ocultar os termos' : 'Ler os termos'}
        </button>
        {verTermos && (
          <div className="mt-2 max-h-64 space-y-3 overflow-y-auto pl-8 pr-2 text-xs leading-relaxed text-[var(--k-suave)]">
            {termosPlataforma(contato).map((s) => (
              <section key={s.titulo}>
                <h3 className="font-semibold text-[var(--k-texto)]">{s.titulo}</h3>
                {s.texto?.map((t) => <p key={t} className="mt-1">{t}</p>)}
                {s.itens && <ul className="mt-1 list-disc pl-4">{s.itens.map((t) => <li key={t}>{t}</li>)}</ul>}
              </section>
            ))}
          </div>
        )}
      </div>

      {precisaDesafio && info?.turnstileSiteKey && (
        <TurnstileWidget key={chaveDesafio} siteKey={info.turnstileSiteKey} onToken={setToken} />
      )}
      {erro && <p role="alert" className="text-sm font-medium text-[var(--k-acento)]">{erro}</p>}
      <button type="submit" className={`${PRIMARIO} w-full`} disabled={enviando || (precisaDesafio && !token)}>{enviando ? 'Criando sua conta...' : 'Criar conta e entrar'}</button>
    </form>
  );
}
