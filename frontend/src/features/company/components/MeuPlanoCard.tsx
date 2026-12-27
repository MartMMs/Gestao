import React, { useState } from 'react';
import { usePlano } from '../../../api';
import { formatarReais } from '../../../utils/formatters';

const reais = (centavos: number) => formatarReais(centavos / 100);

// Meu Plano & Uso: só leitura. Mudança de plano é com o suporte (botão do WhatsApp)
export function MeuPlanoCard() {
  const { data: plano, isLoading, isError } = usePlano();
  const [detalhes, setDetalhes] = useState(false);
  if (isLoading) return null;
  if (isError || !plano) return null;

  const { ativos, limite } = plano.profissionais;
  const uso = limite ? Math.min(100, Math.round((ativos / limite) * 100)) : null;
  const cortesia = plano.totalCentavos === 0;
  const mensagem = encodeURIComponent(cortesia
    ? `Olá! Quero conversar sobre uma alteração no meu plano ${plano.plano.nome} do Kore.`
    : `Olá! Quero ampliar o meu plano ${plano.plano.nome} do Kore (hoje com ${ativos} profissional(is)).`);
  const linkUpgrade = plano.whatsappSuporte ? `https://wa.me/${plano.whatsappSuporte}?text=${mensagem}` : null;

  return (
    <section aria-labelledby="meu-plano-titulo" className="bg-surface-container-low rounded-2xl p-4 sm:p-6 border border-outline-variant/20 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="meu-plano-titulo" className="text-lg font-headline text-primary flex items-center gap-2">
            <span className="material-symbols-outlined" aria-hidden="true">workspace_premium</span>
            Meu Plano & Uso
          </h2>
          <p className="text-sm text-on-surface-variant">Plano <strong className="text-on-surface">{plano.plano.nome}</strong></p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold text-on-surface" data-testid="plano-valor">{reais(plano.totalCentavos)}</p>
          {cortesia
            ? <span data-testid="plano-cortesia" className="inline-block mt-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant border border-outline-variant/40">Cortesia / Interno</span>
            : <p className="text-xs text-on-surface-variant">por mês</p>}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setDetalhes((v) => !v)}
        aria-expanded={detalhes}
        aria-controls="meu-plano-detalhes"
        className="min-h-[44px] text-sm font-semibold text-primary flex items-center gap-1"
      >
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{detalhes ? 'expand_less' : 'expand_more'}</span>
        {detalhes ? 'Esconder composição do valor' : 'Ver composição do valor'}
      </button>
      {detalhes && (
        <dl id="meu-plano-detalhes" className="text-sm grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
          {plano.valorCustom ? (
            <><dt>Valor combinado</dt><dd className="text-right">{reais(plano.totalCentavos)}</dd></>
          ) : (
            <>
              <dt>Plano base ({plano.profissionais.inclusos} profissional(is) inclusos)</dt><dd className="text-right">{reais(plano.valorBaseCentavos)}</dd>
              {plano.extras > 0 && <><dt>{plano.extras} profissional(is) extra(s)</dt><dd className="text-right">{reais(plano.valorExtrasCentavos)}</dd></>}
              {plano.modulos.filter((m) => m.valorCentavos > 0).map((m) => (
                <React.Fragment key={m.nome}><dt>{m.nome}</dt><dd className="text-right">{reais(m.valorCentavos)}</dd></React.Fragment>
              ))}
              {plano.descontoCentavos > 0 && <><dt>Desconto ({plano.descontoPercentual}%)</dt><dd className="text-right">−{reais(plano.descontoCentavos)}</dd></>}
              <dt className="font-bold">Total</dt><dd className="text-right font-bold">{reais(plano.totalCentavos)}</dd>
            </>
          )}
        </dl>
      )}

      <div>
        <div className="flex justify-between text-sm mb-1">
          <span>Profissionais</span>
          <span data-testid="plano-profissionais">{ativos}{limite ? ` de ${limite}` : ''}</span>
        </div>
        {uso !== null && (
          <div className="h-2 rounded-full bg-surface-container-high overflow-hidden" role="progressbar" aria-label="Profissionais em uso" aria-valuemin={0} aria-valuemax={limite ?? 0} aria-valuenow={ativos}>
            <div className={`h-full ${uso >= 100 ? 'bg-error' : 'bg-primary'}`} style={{ width: `${uso}%` }} />
          </div>
        )}
        {!plano.simulacaoMaisUm.permitido
          ? <p className="text-xs text-on-surface-variant mt-1">Limite do plano atingido.</p>
          : plano.simulacaoMaisUm.diferencaCentavos > 0 && <p className="text-xs text-on-surface-variant mt-1">Mais 1 profissional: +{reais(plano.simulacaoMaisUm.diferencaCentavos)}/mês</p>}
      </div>

      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
        {plano.modulos.map((m) => (
          <li key={m.nome} className="flex items-center gap-2">
            <span className={`material-symbols-outlined text-[20px] ${m.ativo ? 'text-primary' : 'text-on-surface-variant'}`} aria-hidden="true">{m.ativo ? 'check_circle' : 'block'}</span>
            <span>{m.nome}<span className="sr-only">{m.ativo ? ': incluído' : ': não incluído'}</span></span>
          </li>
        ))}
      </ul>

      {linkUpgrade && (cortesia ? (
        <a href={linkUpgrade} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center gap-2 px-3 rounded-xl text-sm font-semibold text-on-surface-variant underline underline-offset-4">
          Solicitar alteração de plano (WhatsApp)
        </a>
      ) : (
        <a href={linkUpgrade} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-xl bg-primary text-on-primary text-sm font-bold">
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">chat</span>
          Pedir upgrade pelo WhatsApp
        </a>
      ))}
    </section>
  );
}
