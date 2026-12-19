import { useState } from 'react';
import { useAuth } from '../../../AuthContext';
import { useCompanyConfig, useModulos } from '../../../api';
import { MeuHorarioTab } from './MeuHorarioTab';
import { HorarioFuncionamentoCard } from './HorarioFuncionamentoCard';
import { CompanySettingsTab } from './CompanySettingsTab';
import { MeuPlanoCard } from './MeuPlanoCard';
import { WhatsappLembretesTab } from '../../appointments/components';

// Configurações operacionais no portal do Supervisor. Perfil/identidade da empresa e Modo Solo ficam só no /master
export function ConfiguracoesEmpresaTab({ setToastMessage }: { setToastMessage: (msg: string | null) => void }) {
  const { token } = useAuth();
  const { data: config } = useCompanyConfig(token);
  const modulos = useModulos();
  const secoes: [string, string, string][] = [
    ['horarios', 'Horários e agendamento', 'schedule'],
    ['regras', 'Regras de atendimento', 'rule'],
    ...(modulos.whatsapp ? [['whatsapp', 'WhatsApp', 'chat'] as [string, string, string]] : []),
    ['plano', 'Meu plano', 'workspace_premium'],
  ];
  const [secao, setSecao] = useState<string>('horarios');

  return (
    <div className="space-y-6">
      <div role="group" aria-label="Seções das configurações" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {secoes.map(([id, rotulo, icone]) => (
          <button key={id} type="button" aria-pressed={secao === id} onClick={() => setSecao(id)}
            className={`min-h-[44px] px-3 sm:px-4 rounded-2xl sm:rounded-full text-xs sm:text-sm font-semibold leading-tight text-center sm:whitespace-nowrap inline-flex items-center justify-center gap-2 min-w-0 border ${secao === id ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container text-on-surface-variant border-outline-variant/30'}`}>
            <span className="hidden sm:inline-flex material-symbols-outlined text-[18px]" aria-hidden="true">{icone}</span>{rotulo}
          </button>
        ))}
      </div>
      {secao === 'horarios' && (
        <>
          <MeuHorarioTab setToastMessage={setToastMessage} />
          {!config?.modoSolo && <HorarioFuncionamentoCard />}
        </>
      )}
      {secao === 'regras' && <CompanySettingsTab token={token} />}
      {secao === 'whatsapp' && modulos.whatsapp && <WhatsappLembretesTab token={token} />}
      {secao === 'plano' && <MeuPlanoCard />}
    </div>
  );
}
