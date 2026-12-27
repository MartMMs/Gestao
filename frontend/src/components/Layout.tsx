import React, { useState, useEffect, useRef } from 'react';
import { MarcaEmpresa } from './MarcaEmpresa';
import { Role } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import { LinksDocumentosLegais } from './DocumentosLegais';
import { ByKoreBadge } from './ByKoreBadge';

interface LayoutProps {
  children: React.ReactNode;
  userName: string;
  userRole: Role;
  activeView?: Role | 'tv' | 'autoatendimento';
  onViewChange?: (view: Role | 'tv' | 'autoatendimento') => void;
  onOpenUpcomingAppointments?: () => void;
  upcomingAppointmentsCount?: number;
  onLogout: () => void;
  isDarkMode?: boolean;
  toggleTheme?: () => void;
  companyName?: string;
  companyLogo?: string | null;
}

// Telas que cada papel pode abrir pelo seletor do topo
const VISOES_POR_PAPEL: Record<Role, Array<[Role | 'tv' | 'autoatendimento', string]>> = {
  // `admin` legado: a sessão já chega como supervisor (AuthContext); fica aqui só pelo tipo
  admin: [['supervisor', 'Portal do Supervisor']],
  supervisor: [['supervisor', 'Portal do Supervisor'], ['collaborator', 'Portal do Colaborador'], ['tv', 'Painel de TV (Recepção)'], ['autoatendimento', 'Autoatendimento (Totem)']],
  // Recepção e profissional não trocam de tela pelo seletor (App só deixa admin e supervisão trocar)
  receptionist: [['receptionist', 'Portal da Recepção']],
  collaborator: [['collaborator', 'Portal do Colaborador']],
};

export function Layout({ children, userName, userRole, activeView, onViewChange, onOpenUpcomingAppointments, upcomingAppointmentsCount = 0, onLogout, isDarkMode, toggleTheme, companyName, companyLogo }: LayoutProps) {
  const visoesDisponiveis = VISOES_POR_PAPEL[userRole];
  const podeAlternarVisao = visoesDisponiveis.length > 1;

  return (
    <div translate="no" className="notranslate min-h-screen flex flex-col bg-surface text-on-surface font-body antialiased transition-colors duration-300">
      {/* TopAppBar */}
      <header className="bg-surface/80 backdrop-blur-md font-body text-on-surface sticky top-0 z-50 shadow-sm flex flex-wrap justify-between items-center gap-2 w-full px-4 sm:px-8 py-3 sm:py-4 max-w-full">
        <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
          <MarcaEmpresa nome={companyName || 'Empresa'} logoUrl={companyLogo} />
          <span className="hidden md:block font-body text-lg font-semibold tracking-tight text-on-surface truncate">
            {companyName}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-4 min-w-0">
          <div className="hidden lg:flex items-center gap-2 px-4 py-1.5 bg-surface-container rounded-full border border-outline-variant/30">
            <span className="material-symbols-outlined text-primary scale-75">badge</span>
            {podeAlternarVisao ? (
              <select
                aria-label="Portal"
                value={activeView}
                onChange={(e) => onViewChange?.(e.target.value as Role | 'tv' | 'autoatendimento')}
                className="bg-transparent border-none text-xs font-semibold text-on-surface-variant uppercase tracking-wide font-body focus:ring-0 cursor-pointer outline-none m-0 p-0"
              >
                {visoesDisponiveis.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
              </select>
            ) : (
              <span className="text-xs font-semibold text-on-surface-variant uppercase tracking-wide font-body">
                {visoesDisponiveis[0]?.[1]}
              </span>
            )}
          </div>
          {activeView === 'supervisor' && onOpenUpcomingAppointments && (
            <button
              onClick={onOpenUpcomingAppointments}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-full border border-outline-variant/30 bg-surface-container-low text-on-surface-variant hover:text-primary hover:border-primary/40 transition-all"
              title="Abrir lista de próximos atendimentos"
            >
              <span className="material-symbols-outlined text-[18px]">event_upcoming</span>
              <span className="hidden md:block text-[11px] font-bold uppercase tracking-widest">Lista de Hoje</span>
              <span className="rounded-full bg-primary/15 text-primary text-[11px] font-bold px-2 py-0.5">{upcomingAppointmentsCount}</span>
            </button>
          )}
          <div className="flex items-center gap-1.5 sm:gap-3 ml-1 sm:ml-2 pl-2 sm:pl-4 border-l border-outline-variant/30">
            {toggleTheme && (
              <button 
                onClick={toggleTheme} 
                className="text-on-surface-variant hover:bg-surface-container hover:text-primary w-10 h-10 flex items-center justify-center rounded-full transition-all" 
                title={isDarkMode ? "Mudar para Modo Claro" : "Mudar para Modo Escuro"}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span 
                    key={isDarkMode ? 'dark' : 'light'}
                    initial={{ opacity: 0, rotate: -90, scale: 0.5 }}
                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                    exit={{ opacity: 0, rotate: 90, scale: 0.5 }}
                    transition={{ duration: 0.2 }}
                    className="material-symbols-outlined block"
                  >
                    {isDarkMode ? 'light_mode' : 'dark_mode'}
                  </motion.span>
                </AnimatePresence>
              </button>
            )}
            <span className="text-sm font-bold text-primary hidden md:block">{userName}</span>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sair da conta"
              title="Sair da conta"
              className="text-on-surface-variant hover:bg-error-container/20 hover:text-error p-2 rounded-full transition-all flex"
            >
              <span className="material-symbols-outlined" aria-hidden="true">logout</span>
            </button>
          </div>
        </div>
      </header>


      <main className="grow flex flex-col items-center px-4 py-6 md:py-8">
        {children}
      </main>

      {/* Footer */}
      <footer className="py-12 px-8 flex flex-col md:flex-row justify-between items-center gap-8 text-on-surface-variant text-[11px] font-medium uppercase tracking-widest border-t border-outline-variant/10 font-body">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-on-surface normal-case tracking-tight">{companyName}</span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-3">
          <LinksDocumentosLegais />
          <ByKoreBadge />
        </div>
      </footer>
    </div>
  );
}
