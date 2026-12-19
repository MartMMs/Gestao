import React, { useState, useEffect, useRef, useMemo } from 'react';
import { MarcaEmpresa } from './MarcaEmpresa';
import { semSufixoDoTotem } from '@shared/validadores';
import { Appointment, Employee } from '../types';
import { getLocalTodayString } from '../features/appointments/utils/appointmentCore';
import { readEnv } from '../config/env';
import { isTvHost } from '../config/hosts';
import { motion, AnimatePresence } from 'motion/react';
import QRCode from 'qrcode';
import { KoreLogo } from './KoreMarca';
import { ByKoreBadge } from './ByKoreBadge';
import { linkDeAgendamento } from '../config/hosts';
import { usaMarcaKore, type TelaLoginEmpresa } from '@shared/loginAparencia';

interface TVPanelViewProps {
  appointments: Appointment[];
  employees: Employee[];
  onExit: () => void;
  /** Empresa da tela (nome, logo, slogan, totem); sem logo: iniciais, ou a Kore na empresa padrão */
  empresa?: TelaLoginEmpresa | null;
  // Sem login ou com a API fora a lista vazia mentiria ("nenhum atendimento"): o painel avisa
  semSessao?: boolean;
  semConexao?: boolean;
  atualizadoEm?: number; // ms da última leitura bem-sucedida da agenda (0 = nunca)
}

// Aviso no lugar da lista quando os dados não são confiáveis; null = mostra a agenda
export const avisoDaTv = ({ semSessao, semConexao, atualizadoEm }: Pick<TVPanelViewProps, 'semSessao' | 'semConexao' | 'atualizadoEm'>) => {
  if (!semSessao && !semConexao) return null;
  const hora = atualizadoEm ? new Date(atualizadoEm).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : null;
  return {
    titulo: semSessao ? 'Painel desconectado: chame a recepção' : 'Sem conexão: chame a recepção',
    detalhe: hora ? `Última atualização às ${hora}` : 'Ainda sem atualização da agenda',
  };
}

const formatClientName = (fullName: string) => {
  if (!fullName) return '';
  const parts = semSufixoDoTotem(fullName).trim().split(' ').filter(Boolean);
  if (parts.length === 1) return parts[0];
  const first = parts[0];
  const initials = parts.slice(1).map(p => p.charAt(0).toUpperCase() + '.').join(' ');
  return `${first} ${initials}`;
};

// Relógio isolado: o tique de 1 s redesenha só ele, não o painel inteiro
function TVClock() {
  const [currentTime, setCurrentTime] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  const tz = { timeZone: 'America/Sao_Paulo' } as const;
  return (
    <div className="text-right">
      <p className="text-5xl 2xl:text-6xl font-semibold tabular-nums leading-none text-[#F5F5F4]">{currentTime.toLocaleTimeString('pt-BR', { ...tz, hour: '2-digit', minute: '2-digit' })}</p>
      <p className="mt-2 text-lg 2xl:text-xl text-[#A8A29E] first-letter:uppercase">{currentTime.toLocaleDateString('pt-BR', { ...tz, weekday: 'long', day: 'numeric', month: 'long' })}</p>
    </div>
  );
}



function Marca({ empresa, nome }: { empresa?: TelaLoginEmpresa | null; nome: string }) {
  if (empresa && usaMarcaKore(empresa)) return <KoreLogo tamanho="lg" variant="mark" theme="dark" />;
  return <MarcaEmpresa nome={nome} logoUrl={empresa?.logoUrl} tamanho="lg" escuro />;
}

// Som de chamada gerado no próprio navegador (dois tons suaves): nada de arquivo de terceiro nem rede
const tocarChamada = () => {
  try {
    const ctx = new AudioContext();
    [[880, 0], [1318.5, 0.18]].forEach(([freq, atraso]) => {
      const osc = ctx.createOscillator(); const ganho = ctx.createGain();
      osc.frequency.value = freq; osc.connect(ganho).connect(ctx.destination);
      const t = ctx.currentTime + atraso;
      ganho.gain.setValueAtTime(0.0001, t); ganho.gain.exponentialRampToValueAtTime(0.25, t + 0.02); ganho.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
      osc.start(t); osc.stop(t + 1.25);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1800);
  } catch { /* navegador sem áudio liberado: a chamada segue só visual */ }
};

export function TVPanelView({ appointments, employees, onExit, empresa, semSessao, semConexao, atualizadoEm }: TVPanelViewProps) {
  const nome = empresa?.nome || 'Painel de atendimento';
  const subtitulo = empresa?.subtitulo?.trim() || null;
  const [qr, setQr] = useState<{ img: string; link: string } | null>(null);
  useEffect(() => {
    if (!empresa?.totem) { setQr(null); return; }
    const link = linkDeAgendamento(empresa.slug);
    let vivo = true;
    QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: '#0C090A', light: '#F5F5F4' } })
      .then((img) => { if (vivo) setQr({ img, link }); }).catch(() => {});
    return () => { vivo = false; };
  }, [empresa?.slug, empresa?.totem]); // eslint-disable-line react-hooks/exhaustive-deps -- refetch troca o objeto, não o link

  // Controles somem 3 s depois do último movimento do mouse: a TV fica limpa
  const [controles, setControles] = useState(true);
  useEffect(() => {
    let t = window.setTimeout(() => setControles(false), 3000);
    const mexeu = () => { setControles(true); window.clearTimeout(t); t = window.setTimeout(() => setControles(false), 3000); };
    window.addEventListener('mousemove', mexeu); window.addEventListener('keydown', mexeu); window.addEventListener('touchstart', mexeu);
    return () => { window.clearTimeout(t); window.removeEventListener('mousemove', mexeu); window.removeEventListener('keydown', mexeu); window.removeEventListener('touchstart', mexeu); };
  }, []);
  const aviso = avisoDaTv({ semSessao, semConexao, atualizadoEm });
  // No host da TV o "X" levaria o público ao login do painel; sem sessão, só o botão discreto do aviso abre o login
  const podeSair = !isTvHost();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [weather, setWeather] = useState<{ temp: number; description: string; icon: string } | null>(null);


  // Data no fuso de Brasília (toISOString usaria UTC e viraria o dia às 21h)
  const todayStr = getLocalTodayString();

  // Filtra e organiza os agendamentos de hoje
  const upcoming = useMemo(() => appointments
    .filter(a => a.date === todayStr && a.status === 'scheduled')
    .sort((a, b) => a.time.localeCompare(b.time)), [appointments, todayStr]);

  // Clima (Open-Meteo), só com as coordenadas configuradas
  useEffect(() => {
    // Coordenadas da clínica vêm da configuração do build. Antes a cidade era descoberta pelo IP (ipapi.co), o que
    // mandava o IP público da clínica para um terceiro; sem coordenadas, o painel simplesmente não mostra o clima.
    const latitude = Number(readEnv().VITE_TV_LATITUDE);
    const longitude = Number(readEnv().VITE_TV_LONGITUDE);
    if (!readEnv().VITE_TV_LATITUDE || !readEnv().VITE_TV_LONGITUDE || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

    const fetchWeather = async () => {
      try {
        const weatherRes = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true`);
        const weatherData = await weatherRes.json();
        
        const temp = Math.round(weatherData.current_weather.temperature);
        const code = weatherData.current_weather.weathercode;
        
        let icon = 'routine'; let description = 'Limpo';
        if (code <= 1) { icon = 'sunny'; description = 'Ensolarado'; }
        else if (code <= 3) { icon = 'partly_cloudy_day'; description = 'Nublado'; }
        else if (code <= 69) { icon = 'rainy'; description = 'Chuvoso'; }
        else if (code <= 79) { icon = 'ac_unit'; description = 'Frio/Neve'; }
        else { icon = 'thunderstorm'; description = 'Tempestade'; }

        setWeather({ temp, description, icon });
      } catch (err) {
        console.error('Erro ao buscar clima:', err);
      }
    };

    fetchWeather();
    const weatherTimer = setInterval(fetchWeather, 30 * 60 * 1000); // Atualiza a cada 30 min
    return () => clearInterval(weatherTimer);
  }, []);

  // Efeito para forçar o Modo Tela Cheia ao abrir
  useEffect(() => {
    const enterFullscreen = async () => {
      try {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        // Sem um clique antes (ex.: TV recarregada), o navegador recusa: segue em janela, com o botão de tela cheia
      }
    };
    
    enterFullscreen();

    // Limpeza: Sai da tela cheia quando o componente for fechado
    return () => {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Escuta mudanças no modo tela cheia para atualizar o ícone do botão
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) {
      try {
        await document.documentElement.requestFullscreen();
      } catch (err) {
        console.warn("Erro ao tentar entrar em tela cheia:", err);
      }
    } else {
      if (document.exitFullscreen) {
        await document.exitFullscreen().catch(() => {});
      }
    }
  };

  // Lógica para detectar novos agendamentos e tocar o som
  const isFirstRender = useRef(true);
  const firstUpcomingId = upcoming[0]?.id;
  const prevFirstId = useRef(firstUpcomingId);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      prevFirstId.current = firstUpcomingId;
      return;
    }

    if (firstUpcomingId && firstUpcomingId !== prevFirstId.current) {
      tocarChamada();
    }
    
    prevFirstId.current = firstUpcomingId;
  }, [firstUpcomingId]);

  const atual = upcoming[0];
  const proximos = upcoming.slice(1, 6);
  const profissional = (id?: string) => employees.find((e) => e.id === id);
  const primeiroNome = (n?: string) => n?.split(' ')[0] || 'A definir';

  return (
    <div className={`fixed inset-0 z-200 w-screen h-dvh overflow-hidden bg-[#0C090A] text-[#F5F5F4] antialiased font-body flex flex-col px-10 py-8 2xl:px-16 2xl:py-12 ${controles ? '' : 'cursor-none'}`}>
      <header className="flex items-center justify-between gap-8 pb-6 2xl:pb-8 border-b border-[#2A1F22]">
        <div className="flex items-center gap-5 min-w-0">
          <Marca empresa={empresa} nome={nome} />
          <div className="min-w-0">
            <h1 className="text-4xl 2xl:text-5xl font-bold tracking-tight truncate">{nome}</h1>
            <p className="mt-1 text-lg 2xl:text-xl text-[#A8A29E]">Painel de atendimento</p>
          </div>
        </div>
        <div className="flex items-center gap-8 shrink-0">
          <div className={`flex items-center gap-2 transition-opacity duration-300 ${controles ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
            <button type="button" onClick={toggleFullscreen} aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              className="h-12 w-12 grid place-items-center rounded-full border border-[#2A1F22] bg-[#151012] text-[#A8A29E] hover:text-[#F5F5F4]">
              <span className="material-symbols-outlined text-2xl" aria-hidden="true">{isFullscreen ? 'fullscreen_exit' : 'fullscreen'}</span>
            </button>
            {podeSair && (
              <button type="button" onClick={onExit} aria-label="Sair do painel"
                className="h-12 w-12 grid place-items-center rounded-full border border-[#2A1F22] bg-[#151012] text-[#A8A29E] hover:text-[#F5F5F4]">
                <span className="material-symbols-outlined text-2xl" aria-hidden="true">close</span>
              </button>
            )}
          </div>
          {weather && (
            <div className="flex items-center gap-3 text-[#A8A29E]">
              <span className="material-symbols-outlined text-4xl" aria-hidden="true">{weather.icon}</span>
              <span className="text-3xl font-semibold tabular-nums text-[#F5F5F4]">{weather.temp}°</span>
            </div>
          )}
          <TVClock />
        </div>
      </header>

      <main className="flex-1 min-h-0 py-8 2xl:py-10">
        {aviso ? (
          <div role="alert" className="h-full grid place-items-center">
            <div className="max-w-3xl text-center rounded-3xl border border-[#2A1F22] bg-[#151012] px-16 py-14">
              <span className="material-symbols-outlined text-7xl text-amber-300" aria-hidden="true">wifi_off</span>
              <p className="mt-6 text-4xl 2xl:text-5xl font-semibold text-amber-200">{aviso.titulo}</p>
              <p className="mt-4 text-2xl text-[#A8A29E]">{aviso.detalhe}</p>
              {semSessao && <button type="button" onClick={onExit} className="mt-8 text-xl text-[#A8A29E] underline hover:text-[#F5F5F4]">Entrar (equipe)</button>}
            </div>
          </div>
        ) : !atual ? (
          <div className="relative h-full grid place-items-center">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(56_0_10/0.35),transparent_60%)]" />
            <div className={`relative grid ${qr ? 'grid-cols-[1fr_auto]' : 'grid-cols-1'} items-center gap-14 rounded-3xl border border-[#2A1F22] bg-[#151012] px-16 py-14 max-w-5xl w-full`}>
              <div className={qr ? '' : 'text-center flex flex-col items-center'}>
                <Marca empresa={empresa} nome={nome} />
                <p className="mt-8 text-5xl 2xl:text-6xl font-bold tracking-tight">Seja bem-vindo</p>
                <p className="mt-4 text-2xl 2xl:text-3xl text-[#A8A29E] leading-snug">Os próximos atendimentos aparecerão aqui automaticamente.</p>
              </div>
              {qr && (
                <div className="flex flex-col items-center gap-4 border-l border-[#2A1F22] pl-14">
                  <img src={qr.img} alt="QR Code para agendar pelo celular" className="h-52 w-52 2xl:h-64 2xl:w-64 rounded-2xl" />
                  <p className="text-xl font-semibold">Agende pelo celular</p>
                  <p className="text-base text-[#A8A29E] max-w-64 text-center break-all">{qr.link.replace(/^https?:\/\//, '')}</p>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="h-full grid grid-cols-[62fr_38fr] gap-8 2xl:gap-10">
            <AnimatePresence mode="wait">
              <motion.section key={atual.id} aria-live="polite" aria-label="Chamando agora"
                initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.2 } }}
                transition={{ duration: 0.5, ease: 'easeOut' }}
                className="relative overflow-hidden rounded-3xl border border-[#9B1313]/40 bg-linear-to-br from-[#38000A] to-[#1A0509] p-10 2xl:p-14 flex flex-col justify-center min-w-0">
                <p className="flex items-center gap-3 text-xl 2xl:text-2xl font-semibold uppercase tracking-[0.2em] text-[#FFA896]">
                  <span className="relative flex h-3.5 w-3.5" aria-hidden="true">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#FFA896] opacity-60" />
                    <span className="relative inline-flex h-3.5 w-3.5 rounded-full bg-[#FFA896]" />
                  </span>
                  Chamando agora
                </p>
                <h2 className="mt-8 text-6xl 2xl:text-8xl font-bold tracking-tight leading-[1.05] break-words">{formatClientName(atual.clientName)}</h2>
                <div className="mt-10 flex flex-wrap items-center gap-x-10 gap-y-4 text-3xl 2xl:text-4xl">
                  <span className="font-semibold tabular-nums">{atual.time}</span>
                  <span className="text-[#F5F5F4]/85">{atual.services.join(', ')}</span>
                </div>
                <p className="mt-6 text-2xl 2xl:text-3xl text-[#F5F5F4]/85">com <span className="font-semibold text-[#F5F5F4]">{primeiroNome(profissional(atual.assignedEmployeeId)?.name)}</span></p>
              </motion.section>
            </AnimatePresence>

            <section aria-label="Próximos atendimentos" className="rounded-2xl border border-[#2A1F22] bg-[#151012] p-8 2xl:p-10 flex flex-col min-h-0 min-w-0">
              <h3 className="text-xl 2xl:text-2xl font-semibold uppercase tracking-[0.18em] text-[#A8A29E]">Próximos atendimentos</h3>
              {proximos.length === 0 ? (
                <p className="mt-8 text-2xl text-[#A8A29E]">Nenhum outro atendimento por enquanto.</p>
              ) : (
                <ul className="mt-6 flex flex-col gap-4 overflow-hidden">
                  <AnimatePresence initial={false}>
                    {proximos.map((app) => (
                      <motion.li key={app.id} layout initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
                        className="flex items-center gap-5 rounded-xl border border-[#2A1F22] bg-[#1A1315] px-5 py-4">
                        <span className="shrink-0 rounded-lg bg-[#38000A] px-3 py-1.5 text-2xl 2xl:text-3xl font-semibold tabular-nums text-[#FFA896]">{app.time}</span>
                        <div className="min-w-0">
                          <p className="text-2xl 2xl:text-3xl font-semibold truncate">{formatClientName(app.clientName)}</p>
                          <p className="text-lg 2xl:text-xl text-[#A8A29E] truncate">com {primeiroNome(profissional(app.assignedEmployeeId)?.name)}</p>
                        </div>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              )}
            </section>
          </div>
        )}
      </main>

      <footer className="flex items-center justify-between gap-6 pt-5 border-t border-[#2A1F22] text-lg text-[#A8A29E]">
        <div className="flex items-center gap-6 min-w-0">
          {!aviso && (
            <span className="inline-flex items-center gap-2 shrink-0"><span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" aria-hidden="true" />Ao vivo</span>
          )}
          {subtitulo && <span className="truncate">{subtitulo}</span>}
        </div>
        <ByKoreBadge className="!text-[#A8A29E]" />
      </footer>
    </div>
  );
}
