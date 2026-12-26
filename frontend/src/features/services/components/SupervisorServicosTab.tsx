import React, { useEffect, useRef, useState } from 'react';
import { formatarReais } from '../../../utils/formatters';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { motion } from 'motion/react';
import { Habilidade, OpcoesServico, Service, ServiceEligibilityMode } from '../../../types';
import { isApiError, useCompanyConfig, useToggleServiceActive } from '../../../api';
import { useAuth } from '../../../AuthContext';
import { LIMITE_CATEGORIA, agruparCategorias, montarCategoria, separarCategoria } from '../utils/categorias';

const CATEGORIAS_SUGERIDAS = ['Atendimento', 'Consulta', 'Avaliação', 'Procedimento', 'Pacote', 'Outros'];
// Rótulo envolvendo o campo: o leitor de tela anuncia o nome de cada campo sem precisar de id
const ROTULO = 'block text-xs font-bold text-on-surface-variant';
const CAMPO = 'mt-1 w-full h-11 px-3 bg-surface-container-lowest border border-outline-variant/20 rounded-xl text-sm font-normal text-on-surface focus:ring-1 focus:ring-primary outline-none';
const LEGENDA = 'text-sm font-bold text-on-surface mb-1';

interface SupervisorServicosTabProps {
  services: Service[];
  filteredServices: Service[];
  serviceSearchTerm: string;
  setServiceSearchTerm: (value: string) => void;
  editingServiceId: string | null;
  cancelServiceEdit: () => void;
  handleServiceSubmit: (e: React.FormEvent) => void | Promise<void>;
  formatDuration: (minutes: number) => string;
  getEligibilitySummary: (service: Service) => string;
  onEditServiceCard: (service: Service) => void;
  onDeleteServiceCard: (serviceId: string) => unknown;
  // Quando o componente pai não tem diálogo próprio, a aba pede confirmação antes de excluir
  confirmarExclusao?: boolean;
  serviceIcons: string[];
  newServiceIcon: string;
  setNewServiceIcon: (value: string) => void;
  newServiceName: string;
  setNewServiceName: (value: string) => void;
  newServicePrice: string;
  setNewServicePrice: (value: string) => void;
  newServiceDuration: string;
  setNewServiceDuration: (value: string) => void;
  serviceEligibilityMode: ServiceEligibilityMode;
  setServiceEligibilityMode: (value: ServiceEligibilityMode) => void;
  newServiceCategoria: string;
  setNewServiceCategoria: (value: string) => void;
  newServiceTempoHigienizacao: string;
  setNewServiceTempoHigienizacao: (value: string) => void;
  newServiceComissao: string;
  setNewServiceComissao: (value: string) => void;
  serviceAllowedCargosInput: string;
  setServiceAllowedCargosInput: React.Dispatch<React.SetStateAction<string>>;
  // Regra "por habilidade": ids escolhidos entre as habilidades ativas cadastradas
  habilidadeIds: string[];
  setHabilidadeIds: React.Dispatch<React.SetStateAction<string[]>>;
  habilidadesAtivas: Habilidade[];
  serviceAllowedProfessionalsInput: string;
  setServiceAllowedProfessionalsInput: React.Dispatch<React.SetStateAction<string>>;
  availableCargos: string[];
  availableProfessionals: string[];
  appendRuleToken: (currentValue: string, nextToken: string) => string;
  newServiceDescription: string;
  setNewServiceDescription: (value: string) => void;
  opcoes: OpcoesServico;
  setOpcoes: React.Dispatch<React.SetStateAction<OpcoesServico>>;
}

type Participacao = 'individual' | 'casal' | 'grupo';
const PARTICIPACOES: Array<{ valor: Participacao; rotulo: string; icone: string; pessoas: Pick<OpcoesServico, 'minPessoas' | 'maxPessoas'> }> = [
  { valor: 'individual', rotulo: 'Individual', icone: 'person', pessoas: { minPessoas: 1, maxPessoas: 1 } },
  { valor: 'casal', rotulo: 'Casal', icone: 'group', pessoas: { minPessoas: 2, maxPessoas: 2 } },
  { valor: 'grupo', rotulo: 'Grupo', icone: 'groups', pessoas: { minPessoas: 2, maxPessoas: 6 } },
];
const participacaoDe = ({ minPessoas, maxPessoas }: OpcoesServico): Participacao =>
  maxPessoas <= 1 ? 'individual' : minPessoas === 2 && maxPessoas === 2 ? 'casal' : 'grupo';
const CAIXA = 'flex items-start gap-2.5 text-sm text-on-surface cursor-pointer';

export function SupervisorServicosTab({
  services,
  filteredServices,
  serviceSearchTerm,
  setServiceSearchTerm,
  editingServiceId,
  cancelServiceEdit,
  handleServiceSubmit,
  formatDuration,
  getEligibilitySummary,
  onEditServiceCard,
  onDeleteServiceCard,
  confirmarExclusao = false,
  serviceIcons,
  newServiceIcon,
  setNewServiceIcon,
  newServiceName,
  setNewServiceName,
  newServicePrice,
  setNewServicePrice,
  newServiceDuration,
  setNewServiceDuration,
  serviceEligibilityMode,
  setServiceEligibilityMode,
  newServiceCategoria,
  setNewServiceCategoria,
  newServiceTempoHigienizacao,
  setNewServiceTempoHigienizacao,
  newServiceComissao,
  setNewServiceComissao,
  serviceAllowedCargosInput,
  setServiceAllowedCargosInput,
  habilidadeIds,
  setHabilidadeIds,
  habilidadesAtivas,
  serviceAllowedProfessionalsInput,
  setServiceAllowedProfessionalsInput,
  availableCargos,
  availableProfessionals,
  appendRuleToken,
  newServiceDescription,
  setNewServiceDescription,
  opcoes,
  setOpcoes,
}: SupervisorServicosTabProps) {
  const participacao = participacaoDe(opcoes);
  const mudar = (parcial: Partial<OpcoesServico>) => setOpcoes((atual) => ({ ...atual, ...parcial }));
  // Campo numérico vazio vira 1 (o servidor recusa a faixa inválida com a mensagem certa)
  const pessoas = (valor: string) => Math.max(1, Math.trunc(Number(valor)) || 1);
  const [servicoParaExcluir, setServicoParaExcluir] = useState<Service | null>(null);
  // Clicar num serviço leva ao formulário (no celular ele fica abaixo da lista) já no campo nome
  const formRef = useRef<HTMLElement>(null);
  // Um envio por vez: o duplo clique em salvar mandava dois PUT/POST (o ref segura antes do próximo render)
  const [salvandoServico, setSalvandoServico] = useState(false);
  const salvandoRef = useRef(false);
  const enviarServico = async (event: React.FormEvent) => {
    event.preventDefault();
    if (salvandoRef.current) return;
    salvandoRef.current = true;
    setSalvandoServico(true);
    try {
      await handleServiceSubmit(event);
    } finally {
      salvandoRef.current = false;
      setSalvandoServico(false);
    }
  };
  useEffect(() => {
    if (!editingServiceId || !formRef.current) return;
    formRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    formRef.current.querySelector('input')?.focus({ preventScroll: true });
  }, [editingServiceId]);
  const { token, currentUser } = useAuth();
  // Comissão é definida só pelo admin (o servidor recusa a alteração vinda de outro papel)
  const podeEditarComissao = currentUser?.role === 'supervisor';
  const { data: empresa } = useCompanyConfig(token);
  const usarComissao = empresa?.usarComissao !== false;
  const alternarAtivo = useToggleServiceActive(token);
  const [avisoAtivo, setAvisoAtivo] = useState<string | null>(null);
  // Última troca feita, para o "Desfazer" do aviso (o botão de olho age com um clique)
  const [ultimaTroca, setUltimaTroca] = useState<{ id: string; ativo: boolean } | null>(null);
  const aplicarAtivo = async (id: string, ativo: boolean, desfazendo = false) => {
    try {
      const resposta = await alternarAtivo.mutateAsync({ id, ativo }) as { mensagem?: string };
      setAvisoAtivo(desfazendo ? 'Alteração desfeita.' : resposta?.mensagem ?? null);
      setUltimaTroca(desfazendo ? null : { id, ativo });
    } catch (error) {
      setAvisoAtivo(isApiError(error) ? error.message : 'Não foi possível alterar o serviço.');
      setUltimaTroca(null);
    }
  };
  const trocarAtivo = (srv: Service) => aplicarAtivo(srv.id, srv.ativo === false);
  // Categorias: as sugeridas, as que já existem nos serviços e a escolhida agora (recém-criada ainda não salva)
  const gruposCategoria = agruparCategorias([...CATEGORIAS_SUGERIDAS, ...services.map((s) => s.categoria ?? ''), newServiceCategoria]);
  const [criandoCategoria, setCriandoCategoria] = useState(false);
  const [novoGrupo, setNovoGrupo] = useState('');
  const [novaCategoria, setNovaCategoria] = useState('');
  const categoriaMontada = montarCategoria(novoGrupo, novaCategoria);
  const erroCategoria = categoriaMontada.length > LIMITE_CATEGORIA ? `Grupo e nome juntos passam de ${LIMITE_CATEGORIA} letras.` : null;
  const criarCategoria = () => {
    if (!categoriaMontada || erroCategoria) return;
    setNewServiceCategoria(categoriaMontada);
    setCriandoCategoria(false);
    setNovoGrupo('');
    setNovaCategoria('');
  };
  const [excluindo, setExcluindo] = useState(false);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);

  const confirmarExclusaoServico = async () => {
    if (!servicoParaExcluir) return;
    setExcluindo(true);
    setErroExclusao(null);
    try {
      await onDeleteServiceCard(servicoParaExcluir.id);
      setServicoParaExcluir(null);
    } catch (error) {
      setErroExclusao(error instanceof Error ? error.message : 'Não foi possível excluir o serviço.');
    } finally {
      setExcluindo(false);
    }
  };

  // Campo de texto da regra "quem pode atender" (cargo ou profissional); habilidade usa a lista cadastrada; nenhum no modo livre
  const regra = serviceEligibilityMode === 'livre' || serviceEligibilityMode === 'habilidade' ? null : {
    cargo: { rotulo: 'Cargos', valor: serviceAllowedCargosInput, alterar: setServiceAllowedCargosInput, opcoes: availableCargos.slice(0, 10), exemplo: 'Ex.: Atendente, Técnico' },
    profissional: { rotulo: 'Profissionais', valor: serviceAllowedProfessionalsInput, alterar: setServiceAllowedProfessionalsInput, opcoes: availableProfessionals, exemplo: 'Ex.: Ana Luiza, Marcos' },
  }[serviceEligibilityMode];

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
      <div className="xl:col-span-7 space-y-6">
        <div className="flex flex-col md:flex-row md:justify-between md:items-end gap-4 mb-4 border-b border-outline-variant/20 pb-4">
          <div>
            <h3 className="text-2xl font-headline text-primary">Menu de Serviços</h3>
            <p className="text-sm text-on-surface-variant">Gerencie tratamentos, durações, comissões e valores.</p>
            <p className="mt-1 text-xs text-on-surface-variant/80">
              {filteredServices.length} de {services.length} serviços · {services.filter((s) => s.ativo === false).length} fora de linha
            </p>
          </div>
          <div className="relative w-full md:max-w-xs">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px]">search</span>
            <input autoComplete="off"
              type="text"
              placeholder="Buscar serviço..."
              value={serviceSearchTerm}
              onChange={e => setServiceSearchTerm(e.target.value)}
              aria-label="Buscar serviço"
              className="w-full pl-10 pr-10 py-2 bg-surface-container-low border border-outline-variant/30 text-sm rounded-xl focus:ring-1 focus:ring-primary text-on-surface"
            />
            {serviceSearchTerm && (
              <button
                type="button"
                onClick={() => setServiceSearchTerm('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
                aria-label="Limpar busca de serviços"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            )}
          </div>
        </div>

        {avisoAtivo && (
          <div role="status" className="mb-3 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-on-surface flex justify-between gap-2">
            <span>{avisoAtivo}</span>
            <span className="flex items-center gap-3 shrink-0">
              {ultimaTroca && (
                <button type="button" disabled={alternarAtivo.isPending} onClick={() => aplicarAtivo(ultimaTroca.id, !ultimaTroca.ativo, true)} className="font-bold uppercase tracking-wide text-primary">
                  Desfazer
                </button>
              )}
              <button type="button" onClick={() => { setAvisoAtivo(null); setUltimaTroca(null); }} aria-label="Fechar aviso" className="text-on-surface-variant">✕</button>
            </span>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3">
          {/* Fora de linha vão para o fim da lista */}
          {[...filteredServices].sort((a, b) => Number(a.ativo === false) - Number(b.ativo === false)).map((srv) => {
            const isEditing = editingServiceId === srv.id;
            const eligibilityModeLabel = srv.modoElegibilidade === 'cargo'
              ? 'Por cargo'
              : srv.modoElegibilidade === 'habilidade'
                ? 'Por habilidade'
                : srv.modoElegibilidade === 'profissional'
                  ? 'Por profissional'
                  : null; // qualquer profissional: a frase abaixo já diz

            return (
              <div 
                key={srv.id} 
                onClick={() => onEditServiceCard(srv)}
                className={`p-4 rounded-2xl flex flex-col gap-2.5 transition-all ${srv.ativo === false ? 'opacity-60' : ''} ${
                  isEditing
                    ? 'bg-primary/5 border-primary ring-2 ring-primary/35 shadow-md'
                    : 'bg-surface-container-lowest border-outline-variant/15 hover:bg-surface-container-low hover:border-primary/30 shadow-sm'
                } group relative overflow-hidden border cursor-pointer`}
              >
                <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${isEditing ? 'bg-primary' : 'bg-primary/80'}`}></div>
                <div className="flex items-start gap-3.5 pl-2 min-w-0">
                  <div className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${isEditing ? 'bg-primary text-on-primary' : 'bg-primary-container/20 text-primary'}`}>
                    <span className="material-symbols-outlined text-[22px]">{srv.icone || 'design_services'}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap justify-between items-center gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <h4 className="font-headline text-base sm:text-lg text-on-surface truncate">{srv.nome}</h4>
                        {isEditing && <span className="shrink-0 text-[11px] uppercase tracking-widest font-bold text-on-primary bg-primary px-2 py-0.5 rounded-full">Editando</span>}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {srv.ativo === false && <span className="shrink-0 text-[11px] uppercase tracking-widest font-bold text-on-surface-variant bg-surface-container px-2 py-0.5 rounded-full">Fora de linha</span>}
                        {srv.categoria && <span className="shrink-0 text-[11px] uppercase tracking-widest font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full">{srv.categoria}</span>}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-1.5 text-sm text-on-surface-variant">
                      <span className="flex items-center gap-1 shrink-0 bg-surface-container px-2 py-0.5 rounded-lg text-xs">
                        <span className="material-symbols-outlined text-[14px]">schedule</span> 
                        {formatDuration(Number(srv.duracao || 60))}
                        {srv.tempoHigienizacaoMin ? <span className="text-[11px] opacity-70 ml-1">+ {srv.tempoHigienizacaoMin}min prep</span> : ''}
                      </span>
                      <span className="flex items-center gap-1 shrink-0 bg-surface-container px-2 py-0.5 rounded-lg text-xs">
                        <span className="material-symbols-outlined text-[14px]">payments</span> {formatarReais(Number(srv.preco))}
                      </span>
                      {usarComissao && Boolean(srv.comissaoPercentual) && Number(srv.comissaoPercentual) > 0 && (
                        <span className="flex items-center gap-1 shrink-0 bg-surface-container px-2 py-0.5 rounded-lg text-xs text-secondary">
                          <span className="material-symbols-outlined text-[14px]">percent</span> {srv.comissaoPercentual}%
                        </span>
                      )}
                      {eligibilityModeLabel && <span className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-widest text-primary">
                        <span className="material-symbols-outlined text-[14px]">verified_user</span>
                        {eligibilityModeLabel}
                      </span>}
                    </div>
                    {srv.modoElegibilidade === 'habilidade' && (srv.habilidadesPermitidas?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5" aria-label="Habilidades exigidas">
                        {srv.habilidadesPermitidas!.map((h) => (
                          <span key={h} className="text-[11px] px-2 py-0.5 rounded-full border border-primary/25 text-primary">{h}</span>
                        ))}
                      </div>
                    )}
                    {srv.descricao && (
                      <p className="text-xs text-on-surface-variant mt-1.5 line-clamp-2 italic">
                        {srv.descricao}
                      </p>
                    )}
                    <p className="text-[11px] text-on-surface-variant mt-1 line-clamp-1">
                      {getEligibilitySummary(srv)}
                    </p>
                  </div>
                </div>
                <div className="flex gap-1.5 justify-end border-t border-outline-variant/10 pt-2" onClick={(e) => e.stopPropagation()}>
                  <button onClick={(e) => { e.stopPropagation(); onEditServiceCard(srv); }} className="p-1.5 text-on-surface-variant hover:bg-primary-container/20 hover:text-primary rounded-full transition-colors" title="Editar" aria-label={`Editar ${srv.nome}`}><span className="material-symbols-outlined text-[20px]" aria-hidden="true">edit</span></button>
                  <button onClick={(e) => { e.stopPropagation(); trocarAtivo(srv); }} disabled={alternarAtivo.isPending} className="p-1.5 text-on-surface-variant hover:bg-primary-container/20 hover:text-primary rounded-full transition-colors" title={srv.ativo === false ? 'Voltar ao catálogo' : 'Tirar de linha (some do totem e de novos agendamentos)'} aria-label={srv.ativo === false ? `Voltar ${srv.nome} ao catálogo` : `Tirar ${srv.nome} de linha`}><span className="material-symbols-outlined text-[20px]" aria-hidden="true">{srv.ativo === false ? 'visibility' : 'visibility_off'}</span></button>
                  <button onClick={(e) => { e.stopPropagation(); if (confirmarExclusao) setServicoParaExcluir(srv); else onDeleteServiceCard(srv.id); }} className="p-1.5 text-on-surface-variant hover:bg-error-container/20 hover:text-error rounded-full transition-colors" title="Excluir" aria-label={`Excluir ${srv.nome}`}><span className="material-symbols-outlined text-[20px]" aria-hidden="true">delete</span></button>
                </div>
              </div>
            );
          })}
          {filteredServices.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-center bg-surface-container-lowest border border-outline-variant/20 rounded-3xl border-dashed">
              <div className="w-16 h-16 bg-primary-container/30 text-primary rounded-full flex items-center justify-center mb-4">
                <span className="material-symbols-outlined text-3xl">design_services</span>
              </div>
              <h4 className="text-lg font-headline text-on-surface mb-2">Seu menu de serviços está vazio.</h4>
              <p className="text-sm text-on-surface-variant max-w-xs">Adicione ou busque seu primeiro tratamento utilizando o painel.</p>
            </div>
          )}
        </div>
      </div>

      <section ref={formRef} aria-labelledby="form-servico-titulo" className="xl:col-span-5 bg-surface-container-low p-6 rounded-3xl border border-outline-variant/20 h-fit xl:sticky xl:top-24">
        <h3 id="form-servico-titulo" className="text-lg font-headline text-on-surface mb-5">{editingServiceId ? 'Editar serviço' : 'Novo serviço'}</h3>
        <form onSubmit={enviarServico} className="space-y-6">
          <fieldset className="space-y-4">
            <legend className={LEGENDA}>1. Básico</legend>
            <label className={ROTULO}>
              Nome <span className="text-error" aria-hidden="true">*</span>
              <input required type="text" value={newServiceName} onChange={e => setNewServiceName(e.target.value)} className={CAMPO} placeholder="Ex.: Avaliação inicial" />
            </label>
            <div>
              <label className={ROTULO}>
                Categoria
                <select
                  value={criandoCategoria ? '__nova__' : newServiceCategoria}
                  onChange={(e) => {
                    if (e.target.value === '__nova__') { setCriandoCategoria(true); return; }
                    setCriandoCategoria(false);
                    setNewServiceCategoria(e.target.value);
                  }}
                  className={CAMPO}
                >
                  <option value="">Sem categoria</option>
                  {gruposCategoria.map(({ grupo, categorias }) => (
                    <optgroup key={grupo} label={grupo}>
                      {categorias.map((c) => <option key={c} value={c}>{separarCategoria(c).nome}</option>)}
                    </optgroup>
                  ))}
                  <option value="__nova__">+ Criar categoria…</option>
                </select>
              </label>
              {criandoCategoria && (
                <div className="mt-2 p-3 rounded-xl border border-outline-variant/20 bg-surface-container-lowest space-y-2">
                  <p className="text-xs text-on-surface-variant">Não achou? Crie aqui: ela já fica escolhida neste serviço e o resto do formulário não se perde.</p>
                  <div className="grid grid-cols-2 gap-2">
                    <label className={ROTULO}>
                      Grupo <span className="font-normal">(opcional)</span>
                      <input list="grupos-categoria" value={novoGrupo} onChange={(e) => setNovoGrupo(e.target.value)} placeholder="Ex.: Massagens" className={CAMPO} />
                      <datalist id="grupos-categoria">{gruposCategoria.map(({ grupo }) => <option key={grupo} value={grupo} />)}</datalist>
                    </label>
                    <label className={ROTULO}>
                      Nome da categoria
                      <input value={novaCategoria} onChange={(e) => setNovaCategoria(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); criarCategoria(); } }} placeholder="Ex.: Relaxante" className={CAMPO} />
                    </label>
                  </div>
                  {erroCategoria && <p role="alert" className="text-xs text-error">{erroCategoria}</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setCriandoCategoria(false)} className="px-3 py-2 rounded-xl text-xs font-bold text-on-surface-variant hover:bg-surface-container">Cancelar</button>
                    <button type="button" onClick={criarCategoria} disabled={!categoriaMontada || Boolean(erroCategoria)} className="px-3 py-2 rounded-xl text-xs font-bold bg-primary text-on-primary disabled:opacity-50">Criar e usar</button>
                  </div>
                </div>
              )}
            </div>
            <div>
              <p className={ROTULO} id="icone-servico">Ícone</p>
              <div role="radiogroup" aria-labelledby="icone-servico" className="mt-1 flex flex-wrap gap-2">
                {serviceIcons.map(icon => (
                  <button key={icon} type="button" role="radio" aria-checked={newServiceIcon === icon} aria-label={icon} onClick={() => setNewServiceIcon(icon)} className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${newServiceIcon === icon ? 'bg-primary text-on-primary' : 'bg-surface-container-lowest text-on-surface-variant border border-outline-variant/20 hover:border-primary/50'}`}>
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{icon}</span>
                  </button>
                ))}
              </div>
            </div>
            <label className={ROTULO}>
              Descrição <span className="font-normal text-on-surface-variant">(opcional: aparece no totem)</span>
              <textarea value={newServiceDescription} onChange={e => setNewServiceDescription(e.target.value)} rows={2} className={`${CAMPO} h-auto py-2 resize-none`} placeholder="Ex.: Utiliza óleos essenciais e toalhas quentes" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className={ROTULO}>
                Preço (R$) <span className="text-error" aria-hidden="true">*</span>
                <input required type="number" inputMode="decimal" step="0.01" min="0" value={newServicePrice} onChange={e => setNewServicePrice(e.target.value)} className={CAMPO} placeholder="150,00" />
              </label>
              {usarComissao && (
                <label className={ROTULO}>
                  Comissão (%)
                  <input type="number" inputMode="decimal" step="0.1" min="0" max="100" value={newServiceComissao} onChange={e => setNewServiceComissao(e.target.value)} disabled={!podeEditarComissao} className={`${CAMPO} disabled:opacity-60`} placeholder={podeEditarComissao ? 'Sem comissão' : '—'} />
                  {!podeEditarComissao && <span className="block mt-1 text-[11px] font-normal text-on-surface-variant">Definida pelo administrador.</span>}
                </label>
              )}
              <label className={ROTULO}>
                Duração (min) <span className="text-error" aria-hidden="true">*</span>
                <input required type="number" inputMode="numeric" min="5" step="5" value={newServiceDuration} onChange={e => setNewServiceDuration(e.target.value)} className={CAMPO} placeholder="60" />
              </label>
            </div>
            {Number(newServiceDuration) > 0 && (
              <p className="text-xs text-on-surface-variant">
                Ocupa a agenda por <strong className="text-on-surface">{formatDuration(Number(newServiceDuration) + (Number(newServiceTempoHigienizacao) || 0))}</strong>
                {Number(newServiceTempoHigienizacao) > 0 ? ' (atendimento + preparo).' : '.'}
              </p>
            )}
            <label className={CAIXA}>
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={opcoes.visivelNoTotem} onChange={(e) => mudar({ visivelNoTotem: e.target.checked })} />
              <span>
                Aparece no totem de autoatendimento
                <span className="block text-xs text-on-surface-variant">Desmarcado, só a equipe agenda este serviço.</span>
              </span>
            </label>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className={LEGENDA}>2. Quem pode atender</legend>
            <label className={ROTULO}>
              Regra
              <select value={serviceEligibilityMode} onChange={(e) => setServiceEligibilityMode(e.target.value as ServiceEligibilityMode)} className={CAMPO}>
                <option value="livre">Qualquer profissional</option>
                <option value="cargo">Só alguns cargos</option>
                <option value="habilidade">Por habilidade</option>
                <option value="profissional">Só profissionais escolhidos</option>
              </select>
            </label>
            {serviceEligibilityMode === 'habilidade' && (
              <fieldset>
                <legend className={ROTULO}>Habilidades exigidas <span className="font-normal text-on-surface-variant">(basta o profissional ter uma)</span></legend>
                {habilidadesAtivas.length === 0 ? (
                  <p className="mt-1 text-xs text-on-surface-variant">Nenhuma habilidade ativa. Cadastre em Equipe → Habilidades.</p>
                ) : (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {habilidadesAtivas.map((h) => {
                      const marcada = habilidadeIds.includes(h.id);
                      return (
                        <label key={h.id} className={`min-h-9 inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full font-bold cursor-pointer border ${marcada ? 'bg-primary text-on-primary border-primary' : 'bg-primary/10 text-primary border-transparent hover:bg-primary/20'}`}>
                          <input type="checkbox" className="sr-only" checked={marcada} onChange={() => setHabilidadeIds((atual) => (marcada ? atual.filter((id) => id !== h.id) : [...atual, h.id]))} />
                          {marcada && <span className="material-symbols-outlined text-[14px]" aria-hidden="true">check</span>}
                          {h.nome}
                        </label>
                      );
                    })}
                  </div>
                )}
              </fieldset>
            )}
            {regra && (
              <div>
                <label className={ROTULO}>
                  {regra.rotulo} <span className="font-normal text-on-surface-variant">(separados por vírgula)</span>
                  <input type="text" value={regra.valor} onChange={(e) => regra.alterar(e.target.value)} className={CAMPO} placeholder={regra.exemplo} />
                </label>
                {regra.opcoes.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {regra.opcoes.map((opcao) => (
                      <button key={opcao} type="button" onClick={() => regra.alterar((prev) => appendRuleToken(prev, opcao))} className="text-xs px-2.5 py-1 rounded-full bg-primary/10 text-primary font-bold hover:bg-primary/20">
                        + {opcao}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </fieldset>

          <fieldset className="space-y-3">
            <legend className={LEGENDA}>3. Participação</legend>
            <div role="radiogroup" aria-label="Quantas pessoas por atendimento" className="grid grid-cols-3 gap-2">
              {PARTICIPACOES.map((p) => (
                <button
                  key={p.valor}
                  type="button"
                  role="radio"
                  aria-checked={participacao === p.valor}
                  onClick={() => mudar(p.pessoas)}
                  className={`h-11 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 border transition-colors ${participacao === p.valor ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container-lowest text-on-surface-variant border-outline-variant/20 hover:border-primary/50'}`}
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{p.icone}</span>
                  {p.rotulo}
                </button>
              ))}
            </div>
            {participacao !== 'individual' && (
              <div className="space-y-3 p-3 rounded-xl border border-outline-variant/20 bg-surface-container-lowest">
                {participacao === 'grupo' ? (
                  <div className="grid grid-cols-2 gap-3">
                    <label className={ROTULO}>
                      Mínimo de pessoas
                      <input type="number" inputMode="numeric" min="1" max="20" value={opcoes.minPessoas} onChange={(e) => mudar({ minPessoas: pessoas(e.target.value) })} className={CAMPO} />
                    </label>
                    <label className={ROTULO}>
                      Máximo de pessoas
                      <input type="number" inputMode="numeric" min="1" max="20" value={opcoes.maxPessoas} onChange={(e) => mudar({ maxPessoas: pessoas(e.target.value) })} className={CAMPO} />
                    </label>
                  </div>
                ) : (
                  <p className="text-xs text-on-surface-variant">Atendimento para 2 pessoas no mesmo horário.</p>
                )}
                <fieldset>
                  <legend className={ROTULO}>Profissionais</legend>
                  <div className="mt-1 space-y-2">
                    <label className={CAIXA}>
                      <input type="radio" name="profissionalPorPessoa" className="mt-0.5 h-4 w-4 accent-primary" checked={opcoes.profissionalPorPessoa} onChange={() => mudar({ profissionalPorPessoa: true })} />
                      <span>
                        Um profissional para cada pessoa
                        <span className="block text-xs text-on-surface-variant">Ex.: massagem a dois. Só há horário quando houver um profissional livre por pessoa.</span>
                      </span>
                    </label>
                    <label className={CAIXA}>
                      <input type="radio" name="profissionalPorPessoa" className="mt-0.5 h-4 w-4 accent-primary" checked={!opcoes.profissionalPorPessoa} onChange={() => mudar({ profissionalPorPessoa: false })} />
                      <span>
                        Um profissional atende todos
                        <span className="block text-xs text-on-surface-variant">Ex.: ofurô, aula ou atividade em grupo.</span>
                      </span>
                    </label>
                  </div>
                </fieldset>
                <label className={CAIXA}>
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={opcoes.precoPorPessoa} onChange={(e) => mudar({ precoPorPessoa: e.target.checked })} />
                  <span>
                    Preço por pessoa
                    <span className="block text-xs text-on-surface-variant">
                      {opcoes.precoPorPessoa ? 'O preço acima é multiplicado pela quantidade de pessoas.' : 'O preço acima vale para o atendimento inteiro.'}
                    </span>
                  </span>
                </label>
                <label className={CAIXA}>
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={opcoes.pedirDadosAcompanhantes} onChange={(e) => mudar({ pedirDadosAcompanhantes: e.target.checked })} />
                  <span>
                    Pedir nome e CPF dos acompanhantes
                    <span className="block text-xs text-on-surface-variant">Cada acompanhante ganha (ou é ligado a) um cadastro. Desmarcado, só quem reserva se identifica.</span>
                  </span>
                </label>
              </div>
            )}
          </fieldset>

          {/* Aberto sozinho quando o serviço já usa alguma opção avançada, para ela não ficar escondida na edição */}
          <details key={editingServiceId ?? 'novo'} open={opcoes.usaSala || Number(newServiceTempoHigienizacao) > 0} className="rounded-xl border border-outline-variant/20 bg-surface-container-lowest px-3 py-2">
            <summary className="cursor-pointer text-sm font-bold text-on-surface py-1">Opções avançadas</summary>
            <div className="space-y-3 pt-2">
              <label className={ROTULO}>
                Preparo / higienização (min)
                <input type="number" inputMode="numeric" min="0" step="5" value={newServiceTempoHigienizacao} onChange={e => setNewServiceTempoHigienizacao(e.target.value)} className={CAMPO} placeholder="0" />
                <span className="block mt-1 text-[11px] font-normal text-on-surface-variant">Tempo livre depois do atendimento. Use 0 quando não houver preparo.</span>
              </label>
              <label className={CAIXA}>
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={opcoes.usaSala} onChange={(e) => mudar({ usaSala: e.target.checked })} />
                <span>
                  Exige sala reservada
                  <span className="block text-xs text-on-surface-variant">Marque para serviços que ocupam uma sala (cabine, consultório). Desmarcado, basta o profissional estar livre.</span>
                </span>
              </label>
            </div>
          </details>

          <div className="flex gap-3">
            {editingServiceId && (
              <button type="button" onClick={cancelServiceEdit} className="flex-1 h-11 rounded-xl border border-outline-variant/30 text-sm font-bold text-on-surface hover:bg-surface-container">
                Cancelar
              </button>
            )}
            <button type="submit" disabled={salvandoServico} className="flex-1 h-11 bg-primary text-on-primary rounded-xl text-sm font-bold hover:bg-primary-dim disabled:opacity-60">
              {salvandoServico ? 'Salvando...' : editingServiceId ? 'Salvar alterações' : 'Adicionar serviço'}
            </button>
          </div>
        </form>
      </section>
      <ConfirmDialog
        open={Boolean(servicoParaExcluir)}
        title={`Excluir o serviço ${servicoParaExcluir?.nome ?? ''}?`}
        description={erroExclusao ?? 'O serviço será apagado. Se ele já foi usado em atendimentos, use "Tirar de linha" (ícone de olho) para escondê-lo sem perder o histórico.'}
        confirmLabel="Sim, excluir"
        confirmingLabel="Excluindo..."
        cancelLabel="Manter serviço"
        icon="delete"
        isSubmitting={excluindo}
        onClose={() => { setServicoParaExcluir(null); setErroExclusao(null); }}
        onConfirm={confirmarExclusaoServico}
      />
    </motion.div>
  );
}
