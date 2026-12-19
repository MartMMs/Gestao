import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LinksDocumentosLegais } from '../../../components/DocumentosLegais';
import { linkDeAgendamento } from '../../../config/hosts';
import { aceitarTermos, lerContaTermos } from '../services/koreService';

const CHAVE_RECOLHIDO = 'kore:primeiros-passos-recolhido';

/**
 * Só para o proprietário: pede o aceite dos Termos quando a empresa ainda não tem (contas criadas pelo /master antes
 * do auto-trial) e, na conta de teste, mostra o cartão "Primeiros passos" (recolhível; a escolha fica no aparelho).
 */
export function ContaProprietario({ token }: { token: string | null }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['conta-termos'], queryFn: () => lerContaTermos(token), staleTime: 10 * 60_000, retry: false });
  const [recolhido, setRecolhido] = useState(() => { try { return localStorage.getItem(CHAVE_RECOLHIDO) === '1'; } catch { return false; } });
  const [copiado, setCopiado] = useState(false);
  const [aceitando, setAceitando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  if (!data?.proprietario) return null;

  const alternar = () => {
    setRecolhido((r) => {
      try { localStorage.setItem(CHAVE_RECOLHIDO, r ? '0' : '1'); } catch { /* sem localStorage: vale só nesta tela */ }
      return !r;
    });
  };
  const link = data.slug ? linkDeAgendamento(data.slug) : null;
  const copiar = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { setCopiado(false); }
  };
  const aceitar = async () => {
    setAceitando(true);
    setErro(null);
    try {
      await aceitarTermos(token);
      await queryClient.invalidateQueries({ queryKey: ['conta-termos'] });
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível registrar o aceite.');
    } finally {
      setAceitando(false);
    }
  };

  return (
    <>
      {data.pendente && (
        <div role="dialog" aria-modal="true" aria-labelledby="aceite-termos-titulo" className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-md space-y-4 rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-6 shadow-xl">
            <h2 id="aceite-termos-titulo" className="text-lg font-bold text-on-surface">Termos de Uso e Privacidade</h2>
            <p className="text-sm text-on-surface-variant">
              Antes de continuar, confirme que leu os documentos. Sua empresa é a controladora dos dados dos clientes e a
              plataforma Kore é a operadora. Encarregado (DPO) da plataforma: {data.contatoPrivacidade}.
            </p>
            <LinksDocumentosLegais className="text-sm text-on-surface" />
            {erro && <p role="alert" className="text-sm font-bold text-error">{erro}</p>}
            <button type="button" onClick={aceitar} disabled={aceitando}
              className="w-full min-h-11 rounded-md bg-primary px-4 text-sm font-bold text-on-primary disabled:opacity-60">
              {aceitando ? 'Registrando...' : 'Li e aceito'}
            </button>
          </div>
        </div>
      )}

      {data.trialAte && (
        <section aria-labelledby="primeiros-passos-titulo" className="mb-6 rounded-lg border border-outline-variant/25 bg-surface-container-low p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id="primeiros-passos-titulo" className="font-bold text-on-surface">
              Primeiros passos <span className="font-normal text-sm text-on-surface-variant">· teste grátis até {new Date(data.trialAte).toLocaleDateString('pt-BR')}</span>
            </h2>
            <button type="button" onClick={alternar} aria-expanded={!recolhido} className="min-h-11 px-2 text-sm font-semibold text-primary underline-offset-2 hover:underline">
              {recolhido ? 'Mostrar' : 'Recolher'}
            </button>
          </div>
          {!recolhido && (
            <ol className="mt-3 grid gap-3 text-sm text-on-surface sm:grid-cols-3">
              <li className="rounded-md border border-outline-variant/25 bg-surface-container-lowest p-3"><b>1. Confira os horários</b><br /><span className="text-on-surface-variant">Na aba Empresa, ajuste os dias e horários de funcionamento.</span></li>
              <li className="rounded-md border border-outline-variant/25 bg-surface-container-lowest p-3"><b>2. Ajuste os serviços</b><br /><span className="text-on-surface-variant">Já criamos 2 serviços de exemplo na aba Serviços: troque nomes, preços e duração.</span></li>
              <li className="rounded-md border border-outline-variant/25 bg-surface-container-lowest p-3 min-w-0">
                <b>3. Divulgue seu link</b><br />
                <span className="block truncate text-on-surface-variant" title={link ?? ''}>{link}</span>
                <button type="button" onClick={copiar} className="mt-2 min-h-11 rounded-md border border-outline-variant/40 px-3 text-xs font-bold">
                  {copiado ? 'Link copiado' : 'Copiar link de agendamento'}
                </button>
              </li>
            </ol>
          )}
        </section>
      )}
    </>
  );
}
