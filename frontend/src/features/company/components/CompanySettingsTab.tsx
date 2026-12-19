import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../../AuthContext';
import { motion } from 'motion/react';
import { ConfiguracaoEmpresa } from '../../../types';
import { useCompanyConfig, useUpdateCompanyConfig } from '../../../api';
import { PersonalizarFormularioModal } from './PersonalizarFormularioModal';

/** Cor do banco quando ninguém escolheu (mantém o tema original do sistema) */



interface CompanySettingsTabProps {
  token: string | null;
}

export function CompanySettingsTab({ token }: CompanySettingsTabProps) {
  const { currentUser } = useAuth();
  const { data: config, isLoading } = useCompanyConfig(token);
  const updateMutation = useUpdateCompanyConfig(token);

  const [form, setForm] = useState<Partial<ConfiguracaoEmpresa>>({
    nomeEmpresa: 'Kore Gestão',
    segmento: 'geral',
    slogan: 'Gestão inteligente e experiência de excelência para seus clientes.',
    icone: 'storefront',
    termoAtendimento: 'Atendimento',
    termoProfissional: 'Profissional',
    termoEspaco: 'Sala / Espaço',
    termoServico: 'Serviço',
    telefoneContato: '',
    emailContato: '',
    endereco: '',
  });

  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [personalizando, setPersonalizando] = useState(false);
  const podePersonalizar = currentUser?.role === 'admin' || currentUser?.role === 'supervisor';

  // Config que o formulário mostrou por último e config nova vinda de outro aparelho enquanto havia edição aqui:
  // trocar o formulário calado apagava o que a pessoa estava digitando
  const baseRef = useRef<Partial<ConfiguracaoEmpresa> | null>(null);
  const formRef = useRef(form);
  formRef.current = form;
  const [configDeFora, setConfigDeFora] = useState<ConfiguracaoEmpresa | null>(null);

  useEffect(() => {
    // Mesma config já aplicada (StrictMode roda o efeito 2x): sem isso o aviso de conflito aparecia ao abrir
    if (!config || config === baseRef.current) return;
    const editado = baseRef.current !== null && JSON.stringify(formRef.current) !== JSON.stringify(baseRef.current);
    baseRef.current = config;
    if (editado && JSON.stringify(formRef.current) !== JSON.stringify(config)) {
      setConfigDeFora(config);
    } else {
      setForm(config);
      setConfigDeFora(null);
    }
  }, [config]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    try {
      // Só as regras deste formulário: o resto da config (horário, identidade, Modo Solo) não é regravado daqui
      const { usarComissao, exigirAnamnese, exigenciaHabilidades } = form;
      // Contato: só o que mudou. Um telefone antigo fora do formato não pode travar o resto do formulário
      const contato = Object.fromEntries((['telefoneContato', 'emailContato', 'endereco'] as const)
        .filter((campo) => (form[campo] ?? '') !== (baseRef.current?.[campo] ?? '')).map((campo) => [campo, form[campo]]));
      await updateMutation.mutateAsync({ usarComissao, exigirAnamnese, exigenciaHabilidades, ...contato });
      // O que acabou de ser salvo vira a base: a config recarregada entra sem aviso. Não null: salvar sem mudança
      // não recarrega nada, e a próxima config de fora apagaria o que fosse digitado depois
      baseRef.current = form;
      setConfigDeFora(null);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3500);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Não foi possível salvar as configurações.');
    }
  };

  if (isLoading) {
    return (
      <div role="status" aria-label="Carregando configurações da empresa" className="space-y-4 py-6">
        <div className="skeleton h-8 w-1/3" />
        <div className="grid gap-3 sm:grid-cols-2"><div className="skeleton h-11" /><div className="skeleton h-11" /><div className="skeleton h-11" /><div className="skeleton h-11" /></div>
        <div className="skeleton h-24" />
      </div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-outline-variant/20 pb-5">
        <div>
          <span className="text-[11px] font-bold tracking-[0.2em] uppercase text-primary bg-primary/10 px-3 py-1 rounded-full">
            Configurações
          </span>
          <h2 className="text-2xl sm:text-3xl font-headline text-on-surface mt-2">
            Regras de atendimento
          </h2>
          <p className="text-sm text-on-surface-variant font-body">
            Contato, comissão, ficha de anamnese e habilidades exigidas nos agendamentos.
          </p>
        </div>

        {saveSuccess && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex items-center gap-2 bg-primary/15 text-primary border border-primary/30 px-4 py-2 rounded-xl text-xs font-bold"
          >
            <span className="material-symbols-outlined text-lg">check_circle</span>
            Configurações salvas e aplicadas em tempo real!
          </motion.div>
        )}
      </div>

      {/* 2. Formulário de Configuração Detalhado */}
      <form onSubmit={handleSave} className="max-w-2xl">
        {/* Só regras de atendimento: nome, logo, segmento, terminologia e Modo Solo ficam no /master */}
        <div className="space-y-6">
          <fieldset className="bg-surface-container-low border border-outline-variant/30 rounded-2xl p-4 space-y-3">
            <legend className="sr-only">Contato da empresa</legend>
            <div>
              <span aria-hidden="true" className="block text-sm font-bold text-on-surface">Contato da empresa</span>
              <span className="block text-xs text-on-surface-variant">Aparece para o cliente no link de agendamento, nos lembretes e na Política de Privacidade.</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {([['telefoneContato', 'Telefone', 'tel', ''], ['emailContato', 'E-mail de contato', 'email', ''], ['endereco', 'Endereço', 'text', 'sm:col-span-2']] as const).map(([campo, rotulo, tipo, classe]) => (
                <label key={campo} className={`block text-xs font-bold text-on-surface-variant ${classe}`}>{rotulo}
                  <input type={tipo} maxLength={200} value={form[campo] ?? ''} onChange={(e) => setForm({ ...form, [campo]: e.target.value })}
                    className="mt-1 w-full min-h-11 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-sm font-normal text-on-surface focus:ring-1 focus:ring-primary outline-none" />
                </label>
              ))}
            </div>
          </fieldset>

          {/* Comissão é opcional: desligada, o campo some do cadastro de serviços */}
          <label className="flex items-start gap-3 bg-surface-container-low border border-outline-variant/30 rounded-2xl p-4 cursor-pointer">
            <input
              type="checkbox"
              checked={form.usarComissao !== false}
              disabled={currentUser?.role !== 'supervisor'}
              onChange={(e) => setForm({ ...form, usarComissao: e.target.checked })}
              className="mt-1 accent-primary"
            />
            <span>
              <span className="block text-sm font-bold text-on-surface">Trabalhar com comissão dos profissionais</span>
              <span className="block text-xs text-on-surface-variant">
                Ligado, o percentual aparece nos serviços e a comissão entra no relatório financeiro. Desligado, some dos dois;
                os percentuais já cadastrados não são apagados.{currentUser?.role !== 'supervisor' ? ' Somente a supervisão altera.' : ''}
              </span>
            </span>
          </label>

          <label className="flex items-start gap-3 bg-surface-container-low border border-outline-variant/30 rounded-2xl p-4 cursor-pointer">
            <input
              type="checkbox"
              checked={form.exigirAnamnese === true}
              onChange={(e) => setForm({ ...form, exigirAnamnese: e.target.checked })}
              className="mt-1 accent-primary"
            />
            <span>
              <span className="block text-sm font-bold text-on-surface">Exigir ficha de anamnese</span>
              <span className="block text-xs text-on-surface-variant">
                Ligado, não dá para cadastrar um cliente nem agendar para ele sem a ficha preenchida. O totem continua
                agendando sem ficha; esses clientes aparecem com o aviso "Sem ficha" na lista e na agenda.
              </span>
              {podePersonalizar && (
                <button type="button" onClick={(e) => { e.preventDefault(); setPersonalizando(true); }}
                  className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-primary text-primary text-xs font-bold">
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">edit_note</span>
                  Personalizar formulário
                </button>
              )}
            </span>
          </label>
          {personalizando && <PersonalizarFormularioModal onClose={() => setPersonalizando(false)} />}

          <fieldset className="bg-surface-container-low border border-outline-variant/30 rounded-2xl p-4">
            <legend className="sr-only">Exigir habilidades nos agendamentos</legend>
            <span aria-hidden="true" className="block text-sm font-bold text-on-surface">Exigir habilidades nos agendamentos</span>
            <span className="block text-xs text-on-surface-variant mb-2">Vale para serviços com a regra "Por habilidade".</span>
            {([
              ['sempre', 'Exigir sempre', 'O totem só oferece quem tem a habilidade e a agenda da equipe recusa quem não tem.'],
              ['apenas_totem', 'Só no totem', 'O totem só oferece quem tem a habilidade; na agenda da equipe dá para agendar com um aviso amarelo.'],
              ['desligado', 'Desligado', 'Nenhum agendamento exige habilidade (as regras dos serviços ficam guardadas).'],
            ] as const).map(([valor, rotulo, texto]) => (
              <label key={valor} className="flex items-start gap-3 py-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="exigenciaHabilidades"
                  value={valor}
                  checked={(form.exigenciaHabilidades ?? 'sempre') === valor}
                  onChange={() => setForm({ ...form, exigenciaHabilidades: valor })}
                  className="mt-1 accent-primary"
                />
                <span>
                  <span className="block text-sm font-bold text-on-surface">{rotulo}</span>
                  <span className="block text-xs text-on-surface-variant">{texto}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {configDeFora && (
            <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-on-surface">
              A configuração foi alterada em outra tela ou aparelho. Salvar agora substitui a alteração de lá.{' '}
              <button type="button" className="font-bold underline" onClick={() => { setForm(configDeFora); setConfigDeFora(null); }}>
                Descartar o que mudei aqui e carregar a versão nova
              </button>
            </p>
          )}
          {saveError && (
            <p role="alert" className="rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-xs text-error">{saveError}</p>
          )}

          <button
            type="submit"
            disabled={updateMutation.isPending}
            className="w-full py-3.5 bg-primary text-on-primary rounded-xl font-bold text-sm uppercase tracking-wider hover:bg-primary/90 transition-all shadow-md active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {updateMutation.isPending ? (
              <>
                <span className="material-symbols-outlined animate-spin text-lg">progress_activity</span>
                Salvando alterações...
              </>
            ) : (
              <>
                <span className="material-symbols-outlined text-lg">save</span>
                Salvar regras
              </>
            )}
          </button>
        </div>
      </form>
    </motion.div>
  );
}
