import { test, expect, type APIRequestContext } from '@playwright/test';
import { apiBase, authHeaders, CONTAS } from './credenciais';
import { ehFeriado } from '../shared/feriadosBR';

/**
 * Folga do contrato (o sábado do 5x2): o totem não oferece nem reserva; a agenda da equipe aceita. O dia marcado como
 * trabalho na escala volta a ser oferecido.
 */
const somarDias = (data: string, dias: number) => new Date(Date.parse(`${data}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
// Sábado entre 3 e 7 semanas à frente, com a segunda seguinte também sem feriado
const sabadoFuturo = () => {
  let dia = somarDias(new Date().toISOString().slice(0, 10), 21 + Math.floor(Math.random() * 28));
  while (new Date(`${dia}T12:00:00Z`).getUTCDay() !== 6 || ehFeriado(dia) || ehFeriado(somarDias(dia, 2))) dia = somarDias(dia, 1);
  return dia;
};

test('totem não oferece quem está de folga pelo contrato; a agenda da equipe aceita', async ({ request, playwright }) => {
  const admin = await authHeaders(request, CONTAS.admin);
  const sufixo = Math.random().toString(36).slice(2, 8);
  const criado = await request.post(`${apiBase()}/colaboradores`, {
    headers: admin, data: { nome: `Folga Totem ${sufixo}`, email: `folgatotem.${sufixo}@teste.com`, senha: `Provisoria!${sufixo}9`, especialidade: 'Massagem', tipoEscala: '5x2' },
  });
  expect(criado.status(), await criado.text()).toBe(201);
  const { id, diasTrabalho } = (await criado.json()) as { id: string; diasTrabalho: string };
  expect(diasTrabalho, 'os dias marcados no cadastro acompanham o 5x2').toBe('1,2,3,4,5');
  const totem = await playwright.request.newContext();
  const sabado = sabadoFuturo();
  const segunda = somarDias(sabado, 2);
  let agendamento: { id: string; atualizadoEm: string } | null = null;
  const reservar = async (ctx: APIRequestContext, servico: string, data: string) => {
    const r = await ctx.post(`${apiBase()}/autoatendimento/reservar-slot`, { data: { data, horario: '15:00', servicoIds: [servico], terapeutaIds: [id] } });
    const corpo = await r.json();
    if (corpo.sessionToken) await ctx.post(`${apiBase()}/autoatendimento/cancelar-reserva`, { data: { sessionToken: corpo.sessionToken } });
    return r.status();
  };
  try {
    const lista = await (await totem.get(`${apiBase()}/autoatendimento/servicos`)).json();
    // Serviço que qualquer profissional faz, para o motivo da recusa ser só a escala
    const catalogo = (await (await request.get(`${apiBase()}/servicos`, { headers: admin })).json()) as Array<{ id: string; nome: string; modoElegibilidade?: string }>;
    const livres = new Set(catalogo.filter((s) => (s.modoElegibilidade ?? 'livre') === 'livre').map((s) => s.id));
    const servico = ((Array.isArray(lista) ? lista : lista.servicos) as Array<{ id: string; nome: string }>).find((s) => livres.has(s.id))!;
    expect(servico, 'o seed tem um serviço livre no totem').toBeTruthy();

    expect(await reservar(totem, servico.id, segunda), 'segunda é dia de trabalho do 5x2').toBe(201);
    expect(await reservar(totem, servico.id, sabado), 'sábado é folga do 5x2').toBe(409);

    const interno = await request.post(`${apiBase()}/agendamentos`, {
      headers: admin, data: { collaboratorId: id, date: sabado, time: '10:00', serviceNames: [servico.nome], clientName: `Encaixe Folga ${sufixo.replace(/\d/g, 'x')}` },
    });
    expect(interno.status(), await interno.text()).toBe(201);
    agendamento = await interno.json();

    const trabalha = await request.post(`${apiBase()}/escala/override`, { headers: admin, data: { colaboradorId: id, data: sabado, tipo: 'trabalho', turno: '09:00-20:00' } });
    expect(trabalha.status(), await trabalha.text()).toBe(200);
    expect(await reservar(totem, servico.id, sabado), 'a escala diz que trabalha neste sábado').toBe(201);
  } finally {
    if (agendamento) await request.delete(`${apiBase()}/agendamentos/${agendamento.id}`, { headers: admin, data: { version: agendamento.atualizadoEm } });
    await request.delete(`${apiBase()}/colaboradores/${id}`, { headers: admin });
    await totem.dispose();
  }
});
