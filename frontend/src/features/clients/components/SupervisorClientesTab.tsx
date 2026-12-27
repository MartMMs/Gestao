import { formatarDataBR } from '@shared/datasBR';
import { diaISODe } from '@shared/datasBR';
import { Carregando } from '../../../components/Carregando';
import React, { useState } from 'react';
import { normalizarTexto } from '@shared/validadores';
import { motion } from 'motion/react';
import { Appointment, Client, Service } from '../../../types';
import { fichaOculta, formatAnamneseStorage, parseClientObservation, type AnamneseData } from '../../../utils/anamneseUtils';
import { useSearch } from '../../../hooks/useSearch';
import { confirmarSaida, useAlterado, useModal } from '../../../hooks/useModal';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { formatCpf, formatPhone, formatarReais } from '../../../utils/formatters';
import { getLocalTodayString } from '../../appointments/utils/appointmentCore';
import { useAuth } from '../../../AuthContext';
import { isApiError, useBloqueioAutoatendimento, useClientAppointments, useClients, useCompanyConfig } from '../../../api';
import { LIMITE_HISTORICO_CLIENTE } from '@shared/agendaJanela';
import { valorDoAtendimento } from '../../../utils/valorAtendimento';
import { NovoClienteModal } from './NovoClienteModal';
import { AvisoCliente } from '../../../components/AvisoCliente';
import { FichaAnamneseModal } from '../../../components/FichaAnamneseModal';
import { FichaNovaModal } from '../../../components/FichaNovaModal';
import { SeloAlertaClinico } from '../../../components/FichaFormulario';
import { ImportarClientesModal } from './ImportarClientesModal';
import { baixarClientesCsv } from '../utils/planilhaClientes';

interface SupervisorClientesTabProps {
  appointments: Appointment[];
  services: Service[];
  onEditClient?: (id: string, clientData: Partial<Client>) => Promise<boolean | void> | void;
  onDeleteClient?: (id: string) => Promise<unknown> | void;
  // Colaboradores só editam a anamnese; dados cadastrais ficam com supervisores
  somenteAnamnese?: boolean;
  setToastMessage?: (msg: string | null) => void;
}

const ITEMS_PER_PAGE = 10;
const SEM_CLIENTES: Client[] = [];

export function SupervisorClientesTab({ appointments, services, onEditClient, onDeleteClient, somenteAnamnese = false, setToastMessage }: SupervisorClientesTabProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [editingClientNote, setEditingClientNote] = useState('');
  const [editingClientAlergias, setEditingClientAlergias] = useState('');
  const [editingClientPreferencias, setEditingClientPreferencias] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [clientToDelete, setClientToDelete] = useState<string | null>(null);
  // Só o id: a ficha aberta acompanha a lista quando ela recarrega (alteração feita em outro aparelho)
  const [fichaClientId, setFichaClientId] = useState<string | null>(null);
  const [fichaRecepcao, setFichaRecepcao] = useState<{ id: string; nome: string } | null>(null);
  const [historyClient, setHistoryClient] = useState<Client | null>(null);
  const [historyFilter, setHistoryFilter] = useState<'all' | '7days' | 'month'>('all');
  const [abertoNovo, setAbertoNovo] = useState(false);
  const [abertoImportar, setAbertoImportar] = useState(false);

  // A agenda carregada cobre só o último ano; o histórico aberto busca o período todo do cliente
  const { token, currentUser } = useAuth();
  const ehRecepcao = currentUser?.role === 'receptionist';
  // Bloquear o agendamento online é decisão da gestão (a API também recusa os demais papéis)
  const gestao = currentUser?.role === 'admin' || currentUser?.role === 'supervisor';
  const [clienteBloqueio, setClienteBloqueio] = useState<Client | null>(null);
  const bloqueio = useBloqueioAutoatendimento(token);
  const { data: fullClientAppointments, isLoading: loadingClientHistory, isError: clientHistoryError } = useClientAppointments(token, historyClient?.id ?? null);
  // A aba lê a própria lista: o aviso de atualização e o de erro são da mesma consulta que ela mostra.
  // A primeira carga fica com o carregador global do App (ele só monta as telas com os clientes prontos)
  const { data: clients = SEM_CLIENTES, isFetching: atualizandoClientes, isError: erroClientes } = useClients(token);
  const exigirAnamnese = useCompanyConfig(token).data?.exigirAnamnese === true;

  const fichaClient = fichaClientId ? clients.find((c) => c.id === fichaClientId) ?? null : null;
  // Colaborador busca apenas por nome (nunca por CPF/telefone mascarado); recepção busca por nome, telefone ou código
  const filteredClients = useSearch(clients, searchTerm, (client) => {
    if (somenteAnamnese) return [client.nome];
    if (ehRecepcao) return [client.nome, client.telefone, client.codigo ? `#${client.codigo}` : undefined];
    return [client.nome, client.telefone, client.cpf, client.email ?? undefined, client.codigo ? `#${client.codigo}` : undefined];
  });
  const podeCadastrarCliente = !somenteAnamnese || ehRecepcao;
  const podeImportarPlanilha = !somenteAnamnese && !ehRecepcao;

  const normalizeValue = (value?: string) => normalizarTexto(value);
  const digitsOnly = (value?: string) => (value || '').replace(/\D/g, '');

  const getClientHistory = (client: Client) => {
    const clientName = normalizeValue(client.nome);
    const clientPhone = digitsOnly(client.telefone);
    const clientCpf = digitsOnly(client.cpf);

    // Junta o histórico completo (vindo do servidor) com a agenda já carregada, sem repetir
    const byId = new Map<string, Appointment>();
    for (const appointment of [...(fullClientAppointments || []), ...appointments]) byId.set(appointment.id, appointment);

    return Array.from(byId.values())
      .filter((appointment) => {
        if (appointment.clientId && appointment.clientId === client.id) return true;

        const appName = normalizeValue(appointment.clientName);
        const appPhone = digitsOnly(appointment.contact);
        const appCpf = digitsOnly(appointment.cpf);

        if (clientCpf && appCpf && clientCpf === appCpf) return true;
        if (clientPhone && appPhone && clientPhone === appPhone) return true;
        return clientName.length > 0 && appName === clientName;
      })
      .sort((a, b) => new Date(`${b.date}T${b.time || '00:00'}:00`).getTime() - new Date(`${a.date}T${a.time || '00:00'}:00`).getTime());
  };

  const getFilteredHistory = (history: Appointment[]) => {
    if (historyFilter === 'all') return history;

    const today = new Date();
    today.setHours(23, 59, 59, 999);

    if (historyFilter === '7days') {
      const sevenDaysAgo = new Date(today);
      sevenDaysAgo.setDate(today.getDate() - 7);
      sevenDaysAgo.setHours(0, 0, 0, 0);

      return history.filter((appointment) => {
        const date = new Date(`${appointment.date}T12:00:00`);
        return date >= sevenDaysAgo && date <= today;
      });
    }

    return history.filter((appointment) => {
      const date = new Date(`${appointment.date}T12:00:00`);
      return date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear();
    });
  };

  const getAppointmentValue = (appointment: Appointment) => valorDoAtendimento(appointment, services);

  const totalClients = filteredClients.length;
  const totalPages = Math.max(1, Math.ceil(totalClients / ITEMS_PER_PAGE));
  const currentClients = filteredClients.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchTerm(e.target.value);
    setCurrentPage(1);
  };

  const mostrarMensagem = (mensagem: string) => {
    setToastMessage?.(mensagem);
  };

  const mensagemDeErro = (error: unknown, padrao: string) => (error instanceof Error && error.message ? error.message : padrao);

  const extrairListaTexto = (texto?: string, lista?: string[]) => {
    if (lista && lista.length > 0) return lista;
    if (!texto || !texto.trim()) return [];
    return texto.split(',').map((item) => item.trim()).filter(Boolean);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient || !onEditClient || isSaving) return;
    setEditError(null);

    const parsedCurrent = parseClientObservation(editingClient.observacao);
    const updatedAnamData: AnamneseData = {
      ...parsedCurrent.anamData,
      alergia: editingClientAlergias.trim(),
      preferencia: editingClientPreferencias.trim(),
    };
    const finalObservation = formatAnamneseStorage(editingClientNote, updatedAnamData);

    setIsSaving(true);
    try {
      // Colaborador envia só a anamnese; recepção envia o telefone (e usa o modal da ficha para anamnese); supervisão envia tudo
      const payload: Partial<Client> = somenteAnamnese
        ? { observacao: finalObservation }
        : ehRecepcao
          ? { telefone: editingClient.telefone, naoReceberWhatsapp: editingClient.naoReceberWhatsapp === true, dataNascimento: editingClient.dataNascimento?.slice(0, 10) ?? '' }
          : {
            naoReceberWhatsapp: editingClient.naoReceberWhatsapp === true,
            dataNascimento: editingClient.dataNascimento?.slice(0, 10) ?? '',
            nome: editingClient.nome,
            telefone: editingClient.telefone,
            cpf: editingClient.cpf,
            email: editingClient.email ?? '',
            observacao: finalObservation,
          };
      const resultado = await onEditClient(editingClient.id, payload);
      if (resultado === false) throw new Error('Não foi possível atualizar o cliente.');
      mostrarMensagem('Cliente atualizado!');
      setEditingClient(null);
      setEditingClientNote('');
      setEditingClientAlergias('');
      setEditingClientPreferencias('');
      setEditError(null);
    } catch (error) {
      setEditError(mensagemDeErro(error, 'Não foi possível atualizar o cliente.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!clientToDelete || !onDeleteClient || isSaving) return;
    setIsSaving(true);
    try {
      const resultado = await onDeleteClient(clientToDelete);
      if (resultado === false) throw new Error('Não foi possível excluir o cliente.');
      // O servidor diz se o cadastro foi apagado ou só anonimizado (quando há histórico de atendimentos)
      const mensagem = (resultado as { mensagem?: unknown } | undefined)?.mensagem;
      mostrarMensagem(typeof mensagem === 'string' ? mensagem : 'Cliente excluído!');
      setClientToDelete(null);
    } catch (error) {
      mostrarMensagem(mensagemDeErro(error, 'Não foi possível excluir o cliente.'));
    } finally {
      setIsSaving(false);
    }
  };



  // Uma função de fechar (X, clique fora e Esc): não fecha durante o envio e pergunta se algo mudou
  const edicaoAlterada = useAlterado(!!editingClient, [editingClient, editingClientNote, editingClientAlergias, editingClientPreferencias]);
  const fecharEdicao = () => { if (!isSaving) confirmarSaida(edicaoAlterada, () => setEditingClient(null)); };
  useModal(!!editingClient, fecharEdicao);
  useModal(!!historyClient, () => setHistoryClient(null));

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
      <div className="bg-surface-container-lowest p-8 rounded-3xl border border-outline-variant/10 shadow-sm">
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center mb-6 gap-4">
          <div>
            <h3 className="text-2xl font-headline text-primary flex items-center gap-2">
              Base de Clientes
              {atualizandoClientes && (
                <span role="status" className="material-symbols-outlined animate-spin text-[18px] text-on-surface-variant" aria-label="Atualizando lista">progress_activity</span>
              )}
            </h3>
            <p className="text-sm text-on-surface-variant">Gerencie o cadastro e histórico dos seus clientes.</p>
          </div>
          <div className="flex w-full xl:w-auto flex-col sm:flex-row sm:flex-wrap gap-3">
            <div className="relative w-full sm:w-64">
              <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant" aria-hidden="true">search</span>
              <input autoComplete="off"
                type="search"
                aria-label="Buscar cliente"
                placeholder={somenteAnamnese ? 'Buscar por nome...' : ehRecepcao ? 'Buscar por nome ou telefone...' : 'Buscar por nome, telefone, CPF...'}
                value={searchTerm}
                onChange={handleSearchChange}
                className="w-full h-11 pl-12 pr-4 bg-surface-container-low border border-outline-variant/30 text-sm rounded-xl focus:ring-1 focus:ring-primary text-on-surface"
              />
            </div>
            {/* Importação: só supervisão e administração; + Novo cliente: também habilitado na recepção */}
            {podeImportarPlanilha && (
              <button type="button" onClick={() => setAbertoImportar(true)} className="h-11 px-4 rounded-xl border border-outline-variant/30 text-sm font-bold text-on-surface hover:bg-surface-container flex items-center justify-center gap-2 whitespace-nowrap">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">upload_file</span>
                Importar planilha
              </button>
            )}
            {podeImportarPlanilha && (
              <button type="button" disabled={filteredClients.length === 0} title={filteredClients.length === 0 ? 'Nenhum cliente na lista para exportar' : searchTerm ? 'Exporta só os clientes do filtro atual' : 'Exporta todos os clientes'} onClick={() => baixarClientesCsv(filteredClients.map((c) => ({ nome: c.nome, telefone: c.telefone ?? '', cpf: c.cpf ?? '', email: c.email ?? '', dataNascimento: c.dataNascimento })))} className="h-11 px-4 rounded-xl border border-outline-variant/30 text-sm font-bold text-on-surface hover:bg-surface-container disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">download</span>
                Exportar
              </button>
            )}
            {podeCadastrarCliente && (
              <button type="button" onClick={() => setAbertoNovo(true)} className="h-11 px-4 rounded-xl bg-primary text-on-primary text-sm font-bold hover:bg-primary-dim flex items-center justify-center gap-2 whitespace-nowrap">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">person_add</span>
                Novo cliente
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-low">
              <tr>
                <th className="py-3 px-4 text-[11px] font-bold text-on-surface-variant uppercase tracking-widest">Nome</th>
                <th className="py-3 px-4 text-[11px] font-bold text-on-surface-variant uppercase tracking-widest hidden md:table-cell">CPF</th>
                <th className="py-3 px-4 text-[11px] font-bold text-on-surface-variant uppercase tracking-widest hidden sm:table-cell">Telefone</th>
                <th className="py-3 px-4 text-[11px] font-bold text-on-surface-variant uppercase tracking-widest hidden lg:table-cell">Perfil Clínico</th>
                <th className="py-3 px-4 text-[11px] font-bold text-on-surface-variant uppercase tracking-widest hidden md:table-cell">Observações</th>
                <th className="py-3 px-4 text-[11px] font-bold text-on-surface-variant uppercase tracking-widest text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {currentClients.map(client => {
                const parsedObs = parseClientObservation(client.observacao);
                const alergiasCliente = extrairListaTexto(parsedObs.anamData.alergia, client.alergias);
                const preferenciasCliente = extrairListaTexto(parsedObs.anamData.preferencia, client.preferencias);
                return (
                <tr key={client.id} className="border-t border-outline-variant/10 hover:bg-surface/50">
                  <td className="py-4 px-4 text-sm font-medium text-on-surface"><button type="button" onClick={() => setFichaClientId(client.id)} className="text-left min-h-6 hover:text-primary hover:underline">{client.nome}</button>{client.codigo ? <span className="ml-2 font-mono text-xs text-on-surface-variant">#{client.codigo}</span> : null}{/* Celular: sem a coluna Telefone, para as ações caberem na tela */}{client.telefone ? <span className="block text-xs text-on-surface-variant sm:hidden">{formatPhone(client.telefone)}</span> : null}<AvisoCliente semFicha={client.temAnamnese === false} />{gestao && client.bloqueadoAutoatendimento && <span className="ml-2 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-surface-container text-on-surface-variant" title="Agendamento online bloqueado"><span className="material-symbols-outlined text-[11px]" aria-hidden="true">block</span>Online bloqueado</span>}</td>
                  <td className="py-4 px-4 text-sm text-on-surface-variant hidden md:table-cell">{client.cpf ? formatCpf(client.cpf) : '-'}</td>
                  <td className="py-4 px-4 text-sm text-on-surface-variant whitespace-nowrap hidden sm:table-cell">{client.telefone ? formatPhone(client.telefone) : '-'}</td>
                  <td className="py-4 px-4 text-xs hidden lg:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {alergiasCliente.length > 0 && <span className="bg-error/10 text-error px-2 py-0.5 rounded font-bold uppercase tracking-wider text-[11px] flex items-center gap-1"><span className="material-symbols-outlined text-[11px]">medical_information</span> Alergias</span>}
                      {preferenciasCliente.length > 0 && <span className="bg-tertiary/10 text-tertiary px-2 py-0.5 rounded font-bold uppercase tracking-wider text-[11px] flex items-center gap-1"><span className="material-symbols-outlined text-[11px]">favorite</span> Preferências</span>}
                      <SeloAlertaClinico alertas={client.alertasClinicos} />
                      {!alergiasCliente.length && !preferenciasCliente.length && !client.alertasClinicos?.length && <span className="text-on-surface-variant opacity-50">-</span>}
                    </div>
                  </td>
                  <td className="py-4 px-4 text-xs text-on-surface-variant max-w-xs truncate hidden md:table-cell" title={parsedObs.note}>
                    {parsedObs.note || 'Nenhuma'}
                  </td>
                  <td className="py-4 px-2 sm:px-4 text-right sm:whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setHistoryClient(client)}
                      className="p-2 text-on-surface-variant hover:text-primary rounded-full"
                      title="Histórico de serviços"
                    >
                      <span className="material-symbols-outlined text-xl" aria-hidden="true">history</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFichaClientId(client.id)}
                      className="p-2 text-on-surface-variant hover:text-primary rounded-full"
                      title="Ver ficha de anamnese"
                      aria-label="Ver ficha de anamnese"
                    >
                      <span className="material-symbols-outlined text-xl" aria-hidden="true">summarize</span>
                    </button>
                    <button
                      onClick={() => {
                        setEditError('');
                        setEditingClient(client);
                        setEditingClientNote(parsedObs.note);
                        setEditingClientAlergias(alergiasCliente.join(', '));
                        setEditingClientPreferencias(preferenciasCliente.join(', '));
                      }}
                      disabled={!onEditClient}
                      className="p-2 text-on-surface-variant hover:text-primary rounded-full disabled:opacity-40"
                      title="Editar cliente"
                    >
                      <span className="material-symbols-outlined text-xl" aria-hidden="true">edit</span>
                    </button>
                    {gestao && (
                      <button
                        type="button"
                        onClick={() => setClienteBloqueio(client)}
                        className="p-2 text-on-surface-variant hover:text-primary rounded-full"
                        title={client.bloqueadoAutoatendimento ? 'Desbloquear agendamento online' : 'Bloquear agendamento online'}
                        aria-label={client.bloqueadoAutoatendimento ? 'Desbloquear agendamento online' : 'Bloquear agendamento online'}
                      >
                        <span className="material-symbols-outlined text-xl" aria-hidden="true">{client.bloqueadoAutoatendimento ? 'lock_open' : 'block'}</span>
                      </button>
                    )}
                    {onDeleteClient && (
                      <button
                        onClick={() => setClientToDelete(client.id)}
                        className="p-2 text-on-surface-variant hover:text-error rounded-full"
                        title="Excluir cliente"
                      >
                        <span className="material-symbols-outlined text-xl" aria-hidden="true">delete</span>
                      </button>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {erroClientes && clients.length === 0 ? (
          <p role="alert" className="text-center py-16 text-sm text-error">Não foi possível carregar os clientes. Atualize a página.</p>
        ) : filteredClients.length === 0 && (
          <div className="text-center py-16 text-on-surface-variant">
            <span className="material-symbols-outlined text-5xl opacity-50">person_search</span>
            <p className="mt-4 font-medium">Nenhum cliente encontrado.</p>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex justify-between items-center mt-6 pt-4 border-t border-outline-variant/10">
            <span className="text-xs text-on-surface-variant">
              Página <strong>{currentPage}</strong> de <strong>{totalPages}</strong> ({totalClients} clientes)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Página anterior"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-2 rounded-full border border-outline-variant/20 text-on-surface-variant disabled:opacity-30 hover:bg-surface-container"
              >
                <span className="material-symbols-outlined">chevron_left</span>
              </button>
              <button
                type="button"
                aria-label="Próxima página"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="p-2 rounded-full border border-outline-variant/20 text-on-surface-variant disabled:opacity-30 hover:bg-surface-container"
              >
                <span className="material-symbols-outlined">chevron_right</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {editingClient && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div role="dialog" aria-modal="true" aria-label="Editar Cliente" className="bg-surface-container-lowest p-8 rounded-3xl shadow-xl max-w-md w-full border border-outline-variant/20">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-headline text-primary">Editar Cliente</h2>
              <button type="button" onClick={fecharEdicao} disabled={isSaving} aria-label="Fechar" className="p-2 hover:bg-surface-container rounded-full text-on-surface-variant disabled:opacity-40">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <form onSubmit={handleEditSubmit} className="space-y-4">
              {editError && (
                <p role="alert" className="text-xs text-error bg-error/10 border border-error/20 rounded-xl px-3 py-2">
                  {editError}
                </p>
              )}
              <div>
                <label htmlFor="editar-cliente-1" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">Nome</label>
                <input id="editar-cliente-1"
                  required
                  type="text"
                  value={editingClient.nome} readOnly={somenteAnamnese || ehRecepcao}
                  onChange={e => setEditingClient({ ...editingClient, nome: e.target.value })}
                  className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 text-sm focus:ring-1 focus:ring-primary outline-none text-on-surface"
                />
              </div>
              <div>
                <label htmlFor="editar-cliente-2" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">Telefone</label>
                <input id="editar-cliente-2" inputMode="tel" autoComplete="off"
                  type="text"
                  value={editingClient.telefone || ''} readOnly={somenteAnamnese}
                  onChange={e => setEditingClient({ ...editingClient, telefone: formatPhone(e.target.value) })}
                  maxLength={15}
                  placeholder="(00) 00000-0000"
                  className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 text-sm focus:ring-1 focus:ring-primary outline-none text-on-surface"
                />
              </div>
              <div>
                <label htmlFor="editar-cliente-3" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">CPF</label>
                <input id="editar-cliente-3"
                  type="text"
                  value={editingClient.cpf || ''} readOnly={somenteAnamnese || ehRecepcao}
                  onChange={e => setEditingClient({ ...editingClient, cpf: formatCpf(e.target.value) })}
                  maxLength={14}
                  className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 text-sm focus:ring-1 focus:ring-primary outline-none text-on-surface"
                />
              </div>
              {!somenteAnamnese && !ehRecepcao && (
                <div>
                  <label htmlFor="cliente-email" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">E-mail</label>
                  <input
                    id="cliente-email"
                    type="email"
                    maxLength={120}
                    value={editingClient.email || ''}
                    onChange={e => setEditingClient({ ...editingClient, email: e.target.value })}
                    className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 text-sm focus:ring-1 focus:ring-primary outline-none text-on-surface"
                  />
                </div>
              )}
              {!somenteAnamnese && (
                <div>
                  <label htmlFor="edit-nascimento" className="block text-[11px] font-bold text-on-surface-variant uppercase mb-2">Data de nascimento <span className="font-normal normal-case">(opcional)</span></label>
                  <input id="edit-nascimento" type="date" max={diaISODe(new Date())} value={editingClient.dataNascimento?.slice(0, 10) ?? ''} onChange={(e) => setEditingClient({ ...editingClient, dataNascimento: e.target.value || null })} className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 text-sm" />
                </div>
              )}
              {!somenteAnamnese && (
                <label className="flex items-center gap-2 text-sm text-on-surface">
                  <input type="checkbox" checked={editingClient.naoReceberWhatsapp === true} onChange={(e) => setEditingClient({ ...editingClient, naoReceberWhatsapp: e.target.checked })} className="w-4 h-4 rounded" />
                  Não quer receber lembretes no WhatsApp
                </label>
              )}
              {!ehRecepcao && (
                <>
                  <div>
                    <label htmlFor="editar-cliente-4" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">Alergias e Restrições (Separado por vírgula)</label>
                    <input id="editar-cliente-4" type="text" value={editingClientAlergias} onChange={e => setEditingClientAlergias(e.target.value)} placeholder="Ex: Óleo de Amêndoas, Lavanda" className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 text-sm focus:ring-1 focus:ring-primary outline-none text-on-surface" />
                  </div>
                  <div>
                    <label htmlFor="editar-cliente-5" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">Preferências (Separado por vírgula)</label>
                    <input id="editar-cliente-5" type="text" value={editingClientPreferencias} onChange={e => setEditingClientPreferencias(e.target.value)} placeholder="Ex: Pressão Forte, Chá Verde" className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 text-sm focus:ring-1 focus:ring-primary outline-none text-on-surface" />
                  </div>
                  <div>
                    <label htmlFor="editar-cliente-6" className="block text-[11px] font-bold text-on-surface-variant tracking-[0.15em] uppercase mb-2">Observações</label>
                    <textarea id="editar-cliente-6"
                      rows={3}
                      value={editingClientNote}
                      onChange={e => setEditingClientNote(e.target.value)}
                      className="w-full bg-surface-container-low border border-outline-variant/20 rounded-xl p-3 text-sm focus:ring-1 focus:ring-primary outline-none text-on-surface resize-none"
                    />
                  </div>
                </>
              )}
              <button type="submit" disabled={isSaving} className="w-full bg-primary text-on-primary py-3 rounded-xl font-bold text-xs uppercase tracking-[0.2em] shadow-sm hover:bg-primary-dim transition-all disabled:opacity-50">
                {isSaving ? 'Salvando...' : 'Salvar Alteracoes'}
              </button>
            </form>
          </div>
        </div>
      )}

      {abertoNovo && <NovoClienteModal onClose={() => setAbertoNovo(false)} setToastMessage={setToastMessage} />}
      {abertoImportar && <ImportarClientesModal onClose={() => setAbertoImportar(false)} setToastMessage={setToastMessage} />}

      <ConfirmDialog
        open={Boolean(clienteBloqueio)}
        title={clienteBloqueio?.bloqueadoAutoatendimento ? 'Desbloquear agendamento online?' : 'Bloquear agendamento online?'}
        description={clienteBloqueio?.bloqueadoAutoatendimento
          ? `${clienteBloqueio?.nome ?? 'O cliente'} volta a conseguir marcar pelo link de autoatendimento.`
          : `O link de autoatendimento passa a recusar reservas com o telefone de ${clienteBloqueio?.nome ?? 'este cliente'}, mesmo com outro nome, sem dizer o motivo. A equipe continua agendando normalmente.`}
        confirmLabel={clienteBloqueio?.bloqueadoAutoatendimento ? 'Desbloquear' : 'Bloquear'}
        confirmingLabel="Salvando..."
        icon={clienteBloqueio?.bloqueadoAutoatendimento ? 'lock_open' : 'block'}
        tone={clienteBloqueio?.bloqueadoAutoatendimento ? 'primary' : 'danger'}
        isSubmitting={bloqueio.isPending}
        onClose={() => { if (!bloqueio.isPending) setClienteBloqueio(null); }}
        onConfirm={async () => {
          const alvo = clienteBloqueio;
          if (!alvo || bloqueio.isPending) return;
          try {
            await bloqueio.mutateAsync({ id: alvo.id, bloqueado: !alvo.bloqueadoAutoatendimento });
            setToastMessage?.(alvo.bloqueadoAutoatendimento ? 'Agendamento online desbloqueado.' : 'Agendamento online bloqueado.');
          } catch (error) {
            setToastMessage?.(isApiError(error) || error instanceof Error ? error.message : 'Não foi possível alterar o bloqueio.');
          } finally {
            setClienteBloqueio(null);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(clientToDelete)}
        title="Excluir Cliente?"
        description="Clientes com atendimentos marcados não podem ser excluídos. Se houver histórico, nome, contato, CPF e ficha de saúde são apagados e os atendimentos ficam sem identificação. Não pode ser desfeito."
        confirmLabel="Excluir"
        confirmingLabel="Excluindo..."
        cancelLabel="Cancelar"
        icon="warning"
        isSubmitting={isSaving}
        onClose={() => { if (!isSaving) setClientToDelete(null); }}
        onConfirm={handleDeleteConfirm}
      />

      {fichaClient && (
        <FichaAnamneseModal
          nome={fichaClient.nome}
          observacao={fichaClient.observacao}
          restrita={fichaOculta(fichaClient)}
          exigirAnamnese={exigirAnamnese}
          clienteId={fichaClient.acessoSaude ? fichaClient.id : null}
          podeEditarFormulario={fichaClient.acessoSaude === true}
          // Supervisão/profissional autorizado ou recepção (atualização cega no balcão)
          // Recepção grava ficha nova às cegas; quem vê a saúde edita pelo formulário dentro do resumo
          onEditar={ehRecepcao && !fichaClient.acessoSaude ? () => { setFichaRecepcao({ id: fichaClient.id, nome: fichaClient.nome }); setFichaClientId(null); } : undefined}
          onClose={() => setFichaClientId(null)}
        />
      )}

      {fichaRecepcao && (
        <FichaNovaModal clienteId={fichaRecepcao.id} nome={fichaRecepcao.nome} onClose={() => setFichaRecepcao(null)}
          onSalvo={() => mostrarMensagem('Ficha registrada.')} />
      )}



      {historyClient && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div role="dialog" aria-modal="true" aria-label="Histórico de Serviços" className="bg-surface-container-lowest p-8 rounded-3xl shadow-xl max-w-2xl w-full border border-outline-variant/20 max-h-[85vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-2xl font-headline text-primary">Histórico de Serviços</h2>
              <button type="button" onClick={() => setHistoryClient(null)} aria-label="Fechar" className="p-2 hover:bg-surface-container rounded-full text-on-surface-variant">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <p className="text-sm text-on-surface-variant mb-5">Cliente: <strong className="text-on-surface">{historyClient.nome}</strong></p>

            <div className="flex flex-wrap gap-2 mb-4">
              <button
                type="button"
                onClick={() => setHistoryFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-widest ${historyFilter === 'all' ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant hover:text-primary'}`}
              >
                Todo período
              </button>
              <button
                type="button"
                onClick={() => setHistoryFilter('7days')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-widest ${historyFilter === '7days' ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant hover:text-primary'}`}
              >
                7 dias
              </button>
              <button
                type="button"
                onClick={() => setHistoryFilter('month')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-widest ${historyFilter === 'month' ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant hover:text-primary'}`}
              >
                Mês atual
              </button>
            </div>

            {loadingClientHistory && (
              <Carregando rotulo="Carregando histórico completo" className="mb-3" />
            )}
            {fullClientAppointments && fullClientAppointments.length >= LIMITE_HISTORICO_CLIENTE && (
              <p className="text-xs text-amber-500 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2 mb-3">
                Exibindo os {LIMITE_HISTORICO_CLIENTE} atendimentos mais recentes: totais e faltas consideram só esse período.
              </p>
            )}
            {clientHistoryError && (
              <p className="text-xs text-error bg-error/10 border border-error/20 rounded-xl px-3 py-2 mb-3">
                Não foi possível carregar o histórico completo. Abaixo, só os atendimentos do último ano.
              </p>
            )}
            {(() => {
              const fullHistory = getClientHistory(historyClient);
              const filteredHistory = getFilteredHistory(fullHistory);
              const completedFiltered = filteredHistory.filter((appointment) => appointment.status === 'completed');
              const todayStr = getLocalTodayString();
              const noShows = filteredHistory.filter((appointment) => appointment.status !== 'completed' && appointment.date < todayStr);
              const totalSpent = completedFiltered.reduce((sum, appointment) => sum + getAppointmentValue(appointment), 0);

              const parsedHistoryObs = parseClientObservation(historyClient.observacao);
              const alergiasHistorico = extrairListaTexto(parsedHistoryObs.anamData.alergia, historyClient.alergias);
              const preferenciasHistorico = extrairListaTexto(parsedHistoryObs.anamData.preferencia, historyClient.preferencias);

              return (
                <>
                  <div className="bg-surface-container-low p-5 rounded-2xl border border-outline-variant/20 mb-6 flex flex-col md:flex-row gap-6">
                     <div className="flex-1">
                        <h4 className="text-xs font-bold uppercase tracking-widest text-on-surface-variant mb-2 flex items-center gap-1"><span className="material-symbols-outlined text-[14px]">medical_information</span> Alergias & Restrições</h4>
                        {alergiasHistorico.length ? (
                           <div className="flex flex-wrap gap-1.5">
                             {alergiasHistorico.map(a => <span key={a} className="bg-error/10 text-error px-2 py-1 rounded text-[11px] font-bold uppercase tracking-wider">{a}</span>)}
                           </div>
                        ) : <p className="text-xs text-on-surface-variant">Nenhuma restrição declarada.</p>}
                     </div>
                     <div className="flex-1 border-t md:border-t-0 md:border-l border-outline-variant/20 pt-4 md:pt-0 md:pl-6">
                        <h4 className="text-xs font-bold uppercase tracking-widest text-on-surface-variant mb-2 flex items-center gap-1"><span className="material-symbols-outlined text-[14px]">favorite</span> Preferências</h4>
                        {preferenciasHistorico.length ? (
                           <div className="flex flex-wrap gap-1.5">
                             {preferenciasHistorico.map(p => <span key={p} className="bg-tertiary/10 text-tertiary px-2 py-1 rounded text-[11px] font-bold uppercase tracking-wider">{p}</span>)}
                           </div>
                        ) : <p className="text-xs text-on-surface-variant">Nenhuma preferência declarada.</p>}
                     </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6">
                    <div className="bg-surface-container-low border border-outline-variant/20 rounded-xl px-4 py-3">
                      <p className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant truncate">Concluídos</p>
                      <p className="text-lg font-headline text-primary">{completedFiltered.length}</p>
                    </div>
                    <div className="bg-surface-container-low border border-outline-variant/20 rounded-xl px-4 py-3">
                      <p className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant truncate">Total gasto</p>
                      <p className="text-lg font-headline text-primary">
                        {formatarReais(totalSpent)}
                      </p>
                    </div>
                    <div className="bg-surface-container-low border border-outline-variant/20 rounded-xl px-4 py-3 col-span-2 sm:col-span-1">
                      <p className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant truncate">Faltas</p>
                      <p className={`text-lg font-headline ${noShows.length > 0 ? 'text-error' : 'text-on-surface'}`}>{noShows.length}</p>
                    </div>
                  </div>

                  {filteredHistory.length === 0 ? (
                    <p className="text-sm text-on-surface-variant">Nenhum serviço encontrado para este cliente no período selecionado.</p>
                  ) : (
                    <div className="space-y-3">
                      {filteredHistory.map((appointment) => (
                        <div key={appointment.id} className="bg-surface-container-low border border-outline-variant/20 rounded-xl p-4">
                          <div className="flex items-center justify-between gap-3 mb-2">
                            <p className="text-sm font-bold text-on-surface">{formatarDataBR(appointment.date)} {appointment.time}</p>
                            <span className={`text-[11px] font-bold uppercase tracking-widest px-2 py-1 rounded-full ${appointment.status === 'completed' ? 'bg-primary/15 text-primary' : appointment.status === 'no_show' ? 'bg-error/10 text-error' : 'bg-surface-container-high text-on-surface-variant'}`}>
                              {appointment.status === 'completed' ? 'Concluído' : appointment.status === 'no_show' ? 'Faltou' : 'Agendado'}
                            </span>
                          </div>
                          <p className="text-sm text-on-surface">{appointment.services.join(', ') || 'Sem serviço informado'}</p>
                          <p className="text-xs text-on-surface-variant mt-1">
                            Valor estimado: {formatarReais(getAppointmentValue(appointment))}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}

            <div className="mt-6 flex justify-end">
              <button onClick={() => { setHistoryClient(null); setHistoryFilter('all'); }} className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold uppercase tracking-widest hover:bg-primary-dim transition-colors">
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
