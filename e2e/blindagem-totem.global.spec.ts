import { test, expect, type APIRequestContext } from '@playwright/test';
import { CONTAS, apagarClienteDeTeste, apiBase, authHeaders, loginPelaTela, nomeClienteTeste } from './credenciais';
import { VERSAO_CONSENTIMENTO_GERAL } from '../shared/consentimento';

/**
 * Anti-trote do link público: bloqueio silencioso pelo telefone (só gestão liga/desliga) e teto de agendamentos
 * futuros por telefone (o totem respeita, a equipe não). Global: o teto é configuração da empresa, e ligado em
 * paralelo quebraria os specs que reusam telefones. O global-setup deixa o teto em 0; aqui ele é ligado e desligado.
 */
const NEUTRA = 'Não foi possível concluir o agendamento online. Entre em contato pelo WhatsApp.';
const fone = () => `119${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

test.describe.serial('Totem — bloqueio silencioso e teto por telefone', () => {
  const nomes: string[] = [];
  let servicoId = '';
  let data = '';
  let horarios: string[] = [];
  // Resposta da recusa por bloqueio: a do teto precisa ser igual a ela
  let corpoBloqueio: Record<string, unknown> = {};

  test.beforeAll(async ({ request }) => {
    const servicos = await (await request.get(`${apiBase()}/autoatendimento/servicos`)).json() as { id: string; nome: string }[];
    servicoId = servicos.find((s) => s.nome === 'E2E Massagem')!.id;
    for (let tentativa = 0; tentativa < 6 && horarios.length < 8; tentativa++) {
      data = new Date(Date.now() + (40 + Math.floor(Math.random() * 40)) * 86_400_000).toISOString().slice(0, 10);
      const disp = await (await request.get(`${apiBase()}/autoatendimento/disponibilidade?data=${data}&servicoIds=${servicoId}`)).json();
      horarios = (disp.slots ?? []).filter((s: { disponivel: boolean }) => s.disponivel).map((s: { horario: string }) => s.horario);
    }
    expect(horarios.length, 'dia com 8 horários livres').toBeGreaterThanOrEqual(8);
  });

  test.afterAll(async ({ request }) => {
    const admin = await authHeaders(request, CONTAS.admin);
    await request.put(`${apiBase()}/autoatendimento/config`, { headers: admin, data: { limiteAgendamentosFuturos: 0 } });
    if (nomes.length) await apagarClienteDeTeste(request, nomes);
  });

  // Reserva um horário e confirma pelo totem (o link público não tem sessão)
  const reservarEConfirmar = async (request: APIRequestContext, cliente: { nome: string; telefone: string }) => {
    const slot = await request.post(`${apiBase()}/autoatendimento/reservar-slot`, { data: { data, horario: horarios.shift(), servicoIds: [servicoId] } });
    expect(slot.status(), await slot.text()).toBe(201);
    const { sessionToken } = await slot.json();
    return request.post(`${apiBase()}/autoatendimento/confirmar-pagamento`, {
      data: { sessionToken, cliente: { observacoesSaude: '', consentimento: true, consentimentoVersao: VERSAO_CONSENTIMENTO_GERAL, ...cliente } },
    });
  };

  test('gestão bloqueia na aba Clientes: o totem recusa o telefone (mesmo com outro nome) e volta a aceitar ao desbloquear', async ({ page, request }) => {
    const nome = nomeClienteTeste('Trote');
    const outroNome = nomeClienteTeste('Trote Outro');
    nomes.push(nome, outroNome);
    const telefone = fone();
    const admin = await authHeaders(request, CONTAS.admin);
    expect((await request.post(`${apiBase()}/clientes`, { headers: admin, data: { nome, telefone } })).status()).toBe(201);

    await page.goto('/');
    await loginPelaTela(page, CONTAS.supervisor);
    await page.getByRole('button', { name: 'Clientes', exact: true }).click();
    await page.getByLabel('Buscar cliente').fill(nome);
    const linha = page.getByRole('row').filter({ hasText: nome });
    await linha.getByRole('button', { name: 'Bloquear agendamento online' }).click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Bloquear', exact: true }).click();
    await expect(linha.getByText('Online bloqueado')).toBeVisible();

    // Outro nome, telefone formatado diferente: o bloqueio vale pelo telefone, e a mensagem não diz o motivo
    const formatado = `(${telefone.slice(0, 2)}) ${telefone.slice(2, 7)}-${telefone.slice(7)}`;
    const recusa = await reservarEConfirmar(request, { nome: outroNome, telefone: formatado });
    expect(recusa.status(), await recusa.text()).toBe(403);
    corpoBloqueio = await recusa.json();
    expect(corpoBloqueio.erro).toBe(NEUTRA);

    await linha.getByRole('button', { name: 'Desbloquear agendamento online' }).click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Desbloquear', exact: true }).click();
    await expect(linha.getByText('Online bloqueado')).toBeHidden();

    const aceita = await reservarEConfirmar(request, { nome, telefone });
    expect(aceita.status(), await aceita.text()).toBe(201);
  });

  test('teto de agendamentos futuros: o totem para no limite, a recepção continua agendando', async ({ request }) => {
    const nome = nomeClienteTeste('Teto');
    nomes.push(nome);
    const telefone = fone();
    const admin = await authHeaders(request, CONTAS.admin);
    expect((await request.put(`${apiBase()}/autoatendimento/config`, { headers: admin, data: { limiteAgendamentosFuturos: 2 } })).ok()).toBe(true);

    for (let i = 0; i < 2; i++) {
      const ok = await reservarEConfirmar(request, { nome, telefone });
      expect(ok.status(), await ok.text()).toBe(201);
    }
    const terceira = await reservarEConfirmar(request, { nome, telefone });
    // Mesma resposta do bloqueio (status, mensagem e campos): nada indica que o telefone já tem reservas
    expect(terceira.status(), await terceira.text()).toBe(403);
    const corpoTeto = await terceira.json();
    expect(corpoTeto.erro).toBe(NEUTRA);
    expect(JSON.stringify(corpoTeto)).not.toMatch(/agendamento.*futuro|já possui|limite|reserva/i);
    expect(Object.keys(corpoTeto).sort()).toEqual(Object.keys(corpoBloqueio).sort());

    // A recepção agenda o mesmo cliente sem a trava do totem
    const recepcao = await authHeaders(request, CONTAS.recepcao);
    const cliente = ((await (await request.get(`${apiBase()}/clientes`, { headers: admin })).json()) as { id: string; nome: string }[]).find((c) => c.nome === nome)!;
    const colabs = (await (await request.get(`${apiBase()}/colaboradores`, { headers: admin })).json()) as Array<{ id: string; papel: string; ativo?: boolean }>;
    const profissional = colabs.find((c) => c.papel === 'collaborator' && c.ativo !== false)!;
    const interno = await request.post(`${apiBase()}/agendamentos`, {
      headers: recepcao,
      data: { collaboratorId: profissional.id, date: new Date(Date.now() + (200 + Math.floor(Math.random() * 100)) * 86_400_000).toISOString().slice(0, 10), time: '10:00', serviceNames: ['E2E Massagem'], clientId: cliente.id },
    });
    expect(interno.status(), await interno.text()).toBe(201);
  });

  test('recepção e colaborador não bloqueiam nem desbloqueiam (403)', async ({ request }) => {
    const admin = await authHeaders(request, CONTAS.admin);
    const nome = nomeClienteTeste('Trote Papel');
    nomes.push(nome);
    const criado = await (await request.post(`${apiBase()}/clientes`, { headers: admin, data: { nome, telefone: fone() } })).json();
    for (const conta of [CONTAS.recepcao, CONTAS.colaboradora]) {
      const headers = await authHeaders(request, conta);
      for (const bloqueado of [true, false]) {
        const r = await request.patch(`${apiBase()}/clientes/${criado.id}/bloqueio-autoatendimento`, { headers, data: { bloqueado } });
        expect(r.status(), `${conta}: ${await r.text()}`).toBe(403);
      }
    }
  });
});
