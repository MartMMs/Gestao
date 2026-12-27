import { test, expect, type APIRequestContext } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { CONTAS, apiBase, authHeaders, gerarCpfValido } from './credenciais';
import { VERSAO_CONSENTIMENTO_GERAL } from '../shared/consentimento';

/**
 * Etapas 1 e 2 do totem, pela API: visibilidade no totem, sala opcional e capacidade, identificação em 2 passos,
 * casal/grupo com acompanhantes, aviso de ficha e totem desligado. Global (em série, no fim) porque desativa as salas,
 * desliga o totem e liga a anamnese obrigatória por alguns instantes.
 *
 * /identificar tem limite de 10 consultas por IP: cada teste usa um IP próprio (X-Forwarded-For), o que exige a API de
 * testes com TRUST_PROXY=1 (como no CI).
 */
const urlBanco = process.env.E2E_DATABASE_URL;
const api = apiBase();
const sufixo = () => Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
const ipFalso = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
const fone = () => `(11) 9${String(Math.floor(Math.random() * 1e4)).padStart(4, '0')}-${String(Math.floor(Math.random() * 1e4)).padStart(4, '0')}`;

type Slot = { horario: string; disponivel: boolean; terapeutas?: { id: string; nome: string }[]; sala?: { id: string }; motivoIndisponibilidade?: string };
type Servico = { id: string; nome: string };

test.describe.serial('API — totem: participação, salas, identificação e anamnese', () => {
  test.skip(!urlBanco, 'Defina E2E_DATABASE_URL (o banco que a API de testes usa) para rodar estes testes.');
  const prisma = new PrismaClient({ datasourceUrl: urlBanco });
  let admin: Record<string, string> = {};
  const servicos: Record<'oculto' | 'semSala' | 'comSala' | 'casal' | 'grupo', Servico> = {} as never;
  const clientes = new Set<string>();
  const salasCriadas: string[] = [];
  let salasAtivas: string[] = [];
  const sessoes: string[] = [];

  const criarServico = async (request: APIRequestContext, dados: Record<string, unknown>) => {
    const res = await request.post(`${api}/servicos`, { headers: admin, data: { preco: 100, duracao: 30, ...dados, nome: `E2E ${dados.nome} ${sufixo()}` } });
    expect(res.status(), await res.text()).toBe(201);
    return (await res.json()) as Servico;
  };

  const disponibilidade = (request: APIRequestContext, data: string, servicoId: string, pessoas = 1) =>
    request.get(`${api}/autoatendimento/disponibilidade?data=${data}&servicoIds=${servicoId}&pessoas=${pessoas}`);

  // Dia sorteado longe dos outros testes, com ao menos `minimo` horários livres
  const diaComHorarios = async (request: APIRequestContext, servicoId: string, pessoas = 1, minimo = 1) => {
    for (let tentativa = 0; tentativa < 10; tentativa++) {
      const data = new Date(Date.now() + (15 + Math.floor(Math.random() * 40)) * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      const res = await disponibilidade(request, data, servicoId, pessoas);
      expect(res.status(), await res.text()).toBe(200);
      const livres = ((await res.json()).slots as Slot[]).filter((s) => s.disponivel);
      if (livres.length >= minimo) return { data, livres };
    }
    throw new Error(`nenhum dia com ${minimo} horário(s) livre(s) para o serviço ${servicoId}`);
  };

  const reservarSlot = async (request: APIRequestContext, dados: Record<string, unknown>) => {
    const res = await request.post(`${api}/autoatendimento/reservar-slot`, { data: dados });
    // Guardadas para soltar no fim as que não forem confirmadas (cancelar uma já confirmada não faz nada)
    if (res.status() === 201) sessoes.push((await res.json()).sessionToken);
    return res;
  };

  const confirmar = (request: APIRequestContext, sessionToken: string, cliente: Record<string, unknown>) =>
    request.post(`${api}/autoatendimento/confirmar-pagamento`, {
      data: { sessionToken, cliente: { observacoesSaude: '', consentimento: true, consentimentoVersao: VERSAO_CONSENTIMENTO_GERAL, ...cliente } },
    });

  // Reserva um horário livre e confirma; devolve a resposta da confirmação e o agendamento gravado
  const reservarEConfirmar = async (request: APIRequestContext, servico: Servico, cliente: Record<string, unknown>, pessoas = 1) => {
    const { data, livres } = await diaComHorarios(request, servico.id, pessoas);
    const slot = await reservarSlot(request, { data, horario: livres[0].horario, servicoIds: [servico.id], pessoas, terapeutaIds: livres[0].terapeutas?.map((t) => t.id) });
    expect(slot.status(), await slot.text()).toBe(201);
    const { sessionToken, detalhes } = await slot.json();
    const conf = await confirmar(request, sessionToken, cliente);
    expect(conf.status(), await conf.text()).toBe(201);
    const corpo = await conf.json();
    const ag = await prisma.agendamento.findUniqueOrThrow({ where: { id: corpo.agendamentoId }, include: { cliente: true, acompanhantes: true } });
    clientes.add(ag.clienteId);
    ag.acompanhantes.forEach((a) => clientes.add(a.id));
    return { corpo, texto: await conf.text(), ag, detalhes };
  };

  const identificar = (request: APIRequestContext, documento: string, ip = ipFalso()) =>
    request.post(`${api}/autoatendimento/identificar`, { data: { documento }, headers: { 'X-Forwarded-For': ip } });

  test.beforeAll(async ({ request }) => {
    admin = await authHeaders(request, CONTAS.admin);
    servicos.oculto = await criarServico(request, { nome: 'Oculto Totem', visivelNoTotem: false });
    servicos.semSala = await criarServico(request, { nome: 'Sem Sala', usaSala: false });
    servicos.comSala = await criarServico(request, { nome: 'Com Sala', usaSala: true });
    servicos.casal = await criarServico(request, { nome: 'Casal', preco: 200, minPessoas: 2, maxPessoas: 2, profissionalPorPessoa: true, pedirDadosAcompanhantes: true });
    servicos.grupo = await criarServico(request, { nome: 'Grupo', preco: 50, minPessoas: 2, maxPessoas: 4, precoPorPessoa: true, pedirDadosAcompanhantes: false });
    salasAtivas = (await prisma.sala.findMany({ where: { ativa: true }, select: { id: true } })).map((s) => s.id);
  });

  test.afterAll(async ({ request }) => {
    // Restaura o que os testes mudaram, mesmo que algum tenha falhado no meio
    await request.put(`${api}/autoatendimento/config`, { headers: admin, data: { ativo: true } });
    await request.put(`${api}/empresa/config`, { headers: admin, data: { exigirAnamnese: false } });
    for (const sessionToken of sessoes) await request.post(`${api}/autoatendimento/cancelar-reserva`, { data: { sessionToken } });
    const ids = Object.values(servicos).map((s) => s.id);
    await prisma.agendamento.deleteMany({ where: { servicos: { some: { id: { in: ids } } } } });
    for (const id of clientes) await request.delete(`${api}/clientes/${id}`, { headers: admin });
    await prisma.sala.updateMany({ where: { id: { in: salasAtivas } }, data: { ativa: true } });
    await prisma.sala.deleteMany({ where: { id: { in: salasCriadas } } });
    await prisma.servico.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  });

  test('serviço fora do totem: some do catálogo, disponibilidade e reserva recusadas, mas a equipe agenda', async ({ request }) => {
    const catalogo = (await (await request.get(`${api}/autoatendimento/servicos`)).json()) as Servico[];
    expect(catalogo.map((s) => s.id)).not.toContain(servicos.oculto.id);
    expect(catalogo.map((s) => s.id)).toContain(servicos.semSala.id);

    const data = new Date(Date.now() + 20 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    expect((await disponibilidade(request, data, servicos.oculto.id)).status()).toBe(404);
    expect((await reservarSlot(request, { data, horario: '10:00', servicoIds: [servicos.oculto.id] })).status()).toBe(404);

    const colaboradores = (await (await request.get(`${api}/colaboradores`, { headers: admin })).json()) as { id: string; email: string }[];
    const helena = colaboradores.find((c) => c.email === CONTAS.colaboradora)!;
    const clientName = `Equipe Oculto ${sufixo()}`;
    let criado = null;
    for (let dias = 21; dias < 50 && !criado; dias++) {
      const date = new Date(Date.now() + dias * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      for (const time of ['10:00', '11:00', '14:00', '15:00']) {
        const res = await request.post(`${api}/agendamentos`, { headers: admin, data: { collaboratorId: helena.id, date, time, serviceNames: [servicos.oculto.nome], clientName } });
        if (res.status() === 201) { criado = await res.json(); break; }
      }
    }
    expect(criado, 'a equipe agenda o serviço que não aparece no totem').toBeTruthy();
    const ag = await prisma.agendamento.findFirstOrThrow({ where: { servicos: { some: { id: servicos.oculto.id } } } });
    clientes.add(ag.clienteId);
  });

  test('sala opcional: sem nenhuma sala ativa, o serviço sem sala tem horários e reserva; o com sala não', async ({ request }) => {
    await prisma.sala.updateMany({ where: { ativa: true }, data: { ativa: false } });
    try {
      const { ag } = await reservarEConfirmar(request, servicos.semSala, { nome: `Sem Sala ${sufixo()}`, telefone: fone() });
      expect(ag.salaId).toBeNull();
      const { data } = await diaComHorarios(request, servicos.semSala.id);
      const slots = (await (await disponibilidade(request, data, servicos.comSala.id)).json()).slots as Slot[];
      expect(slots.filter((s) => s.disponivel)).toHaveLength(0);
    } finally {
      await prisma.sala.updateMany({ where: { id: { in: salasAtivas } }, data: { ativa: true } });
    }
  });

  test('capacidade da sala: capacidade 2 aceita 2 reservas no mesmo horário e recusa a 3ª', async ({ request }) => {
    // O seed tem 2 profissionais, que outro teste pode ter ocupado no dia sorteado: 3 temporários garantem que a 3ª
    // reserva só esbarra na sala
    const extras: string[] = [];
    for (let n = 0; n < 3; n++) {
      const s = sufixo();
      const extra = await request.post(`${api}/colaboradores`, { headers: admin, data: { nome: `Terceira Sala ${s}`, email: `sala.${s}@teste.com`, senha: `Provisoria!${s}9`, especialidade: 'Massagem', tipoEscala: '6x1' } });
      expect(extra.status(), await extra.text()).toBe(201);
      extras.push((await extra.json()).id as string);
    }
    await prisma.sala.updateMany({ where: { ativa: true }, data: { ativa: false } });
    try {
      const sala = await prisma.sala.create({ data: { nome: `E2E Sala Dupla ${sufixo()}`, capacidade: 2 } });
      salasCriadas.push(sala.id);
      const { data, livres } = await diaComHorarios(request, servicos.comSala.id);
      const horario = livres[0].horario;
      expect(livres[0].sala?.id).toBe(sala.id);
      for (let i = 0; i < 2; i++) {
        const res = await reservarSlot(request, { data, horario, servicoIds: [servicos.comSala.id] });
        expect(res.status(), `reserva ${i + 1}: ${await res.text()}`).toBe(201);
      }
      // Quem trava é a sala (há profissional livre): a recusa e o horário dizem isso
      const terceira = await reservarSlot(request, { data, horario, servicoIds: [servicos.comSala.id] });
      expect(terceira.status(), await terceira.text()).toBe(409);
      expect((await terceira.json()).erro).toContain('salas');
      const slot = ((await (await disponibilidade(request, data, servicos.comSala.id)).json()).slots as Slot[]).find((x) => x.horario === horario)!;
      expect(slot.disponivel).toBe(false);
      expect(slot.motivoIndisponibilidade).toBe('Todas as salas ocupadas no horário');
    } finally {
      await prisma.sala.updateMany({ where: { id: { in: salasAtivas } }, data: { ativa: true } });
      for (const id of extras) await request.delete(`${api}/colaboradores/${id}`, { headers: admin });
    }
  });

  test('identificação: cliente recorrente por CPF ou telefone recebe só { encontrado: true } e a reserva cai no cadastro dele', async ({ request }) => {
    const cpf = gerarCpfValido();
    const telefone = fone();
    const nome = `Recorrente ${sufixo()}`;
    const primeira = await reservarEConfirmar(request, servicos.semSala, { nome, telefone, cpf });
    const ip = ipFalso();
    for (const documento of [cpf, telefone]) {
      const res = await identificar(request, documento, ip);
      expect(res.status()).toBe(200);
      expect(await res.json()).toStrictEqual({ encontrado: true });
    }

    const volta = await reservarEConfirmar(request, servicos.semSala, { documento: cpf.replace(/\D/g, '') });
    expect(volta.ag.clienteId).toBe(primeira.ag.clienteId);
    expect(volta.corpo.voucher.clienteNome).toBe('');
    expect(volta.corpo.voucher.clienteTelefone).toBe('');
    // Nada do cadastro volta na resposta de quem só digitou o documento
    for (const dado of [nome, telefone.replace(/\D/g, '').slice(-8), cpf.replace(/\D/g, '')]) expect(volta.texto).not.toContain(dado);
  });

  test('identificação: cliente novo recebe { encontrado: false } e a reserva cria o cadastro com o CPF', async ({ request }) => {
    const cpf = gerarCpfValido();
    const res = await identificar(request, cpf);
    expect(await res.json()).toStrictEqual({ encontrado: false });
    const { ag } = await reservarEConfirmar(request, servicos.semSala, { nome: `Novo Totem ${sufixo()}`, telefone: fone(), cpf });
    expect(ag.cliente.cpf?.replace(/\D/g, '')).toBe(cpf.replace(/\D/g, ''));
  });

  test('identificação: dois cadastros com o mesmo telefone (família) contam como não encontrado', async ({ request }) => {
    const telefone = fone();
    for (const nome of [`Familia Mae ${sufixo()}`, `Familia Filha ${sufixo()}`]) {
      clientes.add((await prisma.cliente.create({ data: { nome, telefone } })).id);
    }
    expect(await (await identificar(request, telefone)).json()).toStrictEqual({ encontrado: false });
    // E a confirmação pelo documento não escolhe uma das duas por conta própria
    const { data, livres } = await diaComHorarios(request, servicos.semSala.id);
    const slot = await reservarSlot(request, { data, horario: livres[0].horario, servicoIds: [servicos.semSala.id] });
    const { sessionToken } = await slot.json();
    const conf = await confirmar(request, sessionToken, { documento: telefone.replace(/\D/g, '') });
    expect(conf.status(), await conf.text()).toBe(409);
    // A recusa solta a reserva: o mesmo horário segurado não serve para testar outros CPFs/telefones
    const outra = await confirmar(request, sessionToken, { documento: gerarCpfValido().replace(/\D/g, '') });
    expect(outra.status(), await outra.text()).toBe(410);
  });

  test('identificação: a 11ª consulta em 10 minutos no mesmo dispositivo é bloqueada (429) sem dizer nada do cadastro', async ({ request }) => {
    const ip = ipFalso();
    for (let i = 1; i <= 10; i++) expect((await identificar(request, gerarCpfValido(), ip)).status(), `consulta ${i}`).toBe(200);
    const bloqueada = await identificar(request, gerarCpfValido(), ip);
    expect(bloqueada.status()).toBe(429);
    expect(await bloqueada.json()).not.toHaveProperty('encontrado');
  });

  test('casal: só com 2 profissionais livres, exige nome e CPF do acompanhante e grava os dois atendimentos', async ({ request }) => {
    const colaboradores = (await (await request.get(`${api}/colaboradores`, { headers: admin })).json()) as { id: string; nome: string; email: string }[];
    const dupla = [CONTAS.colaboradora, CONTAS.colaboradoraAlternativa].map((email) => colaboradores.find((c) => c.email === email)!);
    const editar = (profissionaisPermitidos: string[]) => request.put(`${api}/servicos/${servicos.casal.id}`, {
      headers: admin,
      data: { nome: servicos.casal.nome, preco: 200, duracao: 30, minPessoas: 2, maxPessoas: 2, profissionalPorPessoa: true, pedirDadosAcompanhantes: true, modoElegibilidade: 'profissional', profissionaisPermitidos },
    });

    // Um profissional só não atende o casal: nenhum horário livre
    expect((await editar([dupla[0].nome])).status()).toBe(200);
    const data = new Date(Date.now() + 25 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const sozinho = (await (await disponibilidade(request, data, servicos.casal.id, 2)).json()).slots as Slot[];
    expect(sozinho.filter((s) => s.disponivel)).toHaveLength(0);

    expect((await editar(dupla.map((c) => c.nome))).status()).toBe(200);
    const { data: dia, livres } = await diaComHorarios(request, servicos.casal.id, 2);
    expect(new Set(livres[0].terapeutas?.map((t) => t.id))).toEqual(new Set(dupla.map((c) => c.id)));

    const slot = await reservarSlot(request, { data: dia, horario: livres[0].horario, servicoIds: [servicos.casal.id], pessoas: 2, terapeutaIds: livres[0].terapeutas!.map((t) => t.id) });
    expect(slot.status(), await slot.text()).toBe(201);
    const { sessionToken, detalhes } = await slot.json();
    expect(detalhes.valorTotal).toBe(200);
    const titular = { nome: `Casal Titular ${sufixo()}`, telefone: fone(), cpf: gerarCpfValido() };
    expect((await confirmar(request, sessionToken, titular)).status(), 'sem acompanhante').toBe(400);
    expect((await confirmar(request, sessionToken, { ...titular, acompanhantes: [{ nome: 'Par Sem Cpf', cpf: '' }] })).status(), 'acompanhante sem CPF').toBe(400);

    const acompanhante = { nome: `Casal Par ${sufixo()}`, cpf: gerarCpfValido() };
    const conf = await confirmar(request, sessionToken, { ...titular, acompanhantes: [acompanhante] });
    expect(conf.status(), await conf.text()).toBe(201);
    const corpo = await conf.json();
    expect(corpo.voucher.pessoas).toBe(2);
    expect(corpo.voucher.acompanhantes).toEqual([acompanhante.nome]);
    expect(JSON.stringify(corpo)).not.toContain(acompanhante.cpf.replace(/\D/g, ''));

    const principal = await prisma.agendamento.findUniqueOrThrow({ where: { id: corpo.agendamentoId }, include: { acompanhantes: true } });
    const ligados = await prisma.agendamento.findMany({ where: { reservaPrincipalId: principal.id } });
    clientes.add(principal.clienteId);
    expect(ligados).toHaveLength(1);
    expect(new Set([principal.colaboradorId, ligados[0].colaboradorId])).toEqual(new Set(dupla.map((c) => c.id)));
    expect(principal.quantidadePessoas).toBe(2);
    expect((principal.valorTotal ?? 0) + (ligados[0].valorTotal ?? 0)).toBeCloseTo(200, 2);
    expect(principal.acompanhantes).toHaveLength(1);
    const par = principal.acompanhantes[0];
    clientes.add(par.id);
    expect(par.cpf?.replace(/\D/g, '')).toBe(acompanhante.cpf.replace(/\D/g, ''));

    // Na próxima vez, o mesmo CPF com o mesmo nome é ligado ao cadastro que já existe
    const segunda = await reservarEConfirmar(request, servicos.casal, { nome: `Casal Outro ${sufixo()}`, telefone: fone(), acompanhantes: [acompanhante] }, 2);
    expect(segunda.ag.acompanhantes.map((a) => a.id)).toEqual([par.id]);
    // O CPF de alguém digitado com outro nome não liga o cadastro dessa pessoa: vira um cadastro à parte
    const terceira = await reservarEConfirmar(request, servicos.casal, { nome: `Casal Mais ${sufixo()}`, telefone: fone(), acompanhantes: [{ nome: `Outro Nome ${sufixo()}`, cpf: acompanhante.cpf }] }, 2);
    expect(terceira.ag.acompanhantes.map((a) => a.id)).not.toContain(par.id);

    // A equipe não muda o horário de um atendimento do casal sozinho (separaria o grupo)
    const versao = (await prisma.agendamento.findUniqueOrThrow({ where: { id: principal.id } })).atualizadoEm.toISOString();
    const remarcar = await request.put(`${api}/agendamentos/${principal.id}`, { headers: admin, data: { time: '15:00', version: versao } });
    expect(remarcar.status(), await remarcar.text()).toBe(409);
    // Cancelar a principal cancela os ligados; excluir a principal apaga os ligados
    const cancelar = await request.patch(`${api}/agendamentos/${principal.id}/status`, { headers: admin, data: { status: 'cancelled', version: versao } });
    expect(cancelar.status(), await cancelar.text()).toBe(200);
    expect((await prisma.agendamento.findUniqueOrThrow({ where: { id: ligados[0].id } })).status).toBe('cancelled');
    // Reativar a principal reativa o ligado (o horário dos dois ainda está livre)
    const versaoCancelada = (await prisma.agendamento.findUniqueOrThrow({ where: { id: principal.id } })).atualizadoEm.toISOString();
    const reativar = await request.patch(`${api}/agendamentos/${principal.id}/status`, { headers: admin, data: { status: 'scheduled', version: versaoCancelada } });
    expect(reativar.status(), await reativar.text()).toBe(200);
    expect((await prisma.agendamento.findUniqueOrThrow({ where: { id: ligados[0].id } })).status).toBe('scheduled');
    const excluir = await request.delete(`${api}/agendamentos/${segunda.ag.id}`, { headers: admin });
    expect(excluir.status(), await excluir.text()).toBe(200);
    expect(await prisma.agendamento.count({ where: { reservaPrincipalId: segunda.ag.id } })).toBe(0);
  });

  test('grupo com preço por pessoa: o total é o preço vezes a quantidade escolhida', async ({ request }) => {
    const { detalhes, ag } = await reservarEConfirmar(request, servicos.grupo, { nome: `Grupo Titular ${sufixo()}`, telefone: fone() }, 3);
    expect(detalhes.valorTotal).toBe(150);
    expect(ag.valorTotal).toBe(150);
    expect(ag.quantidadePessoas).toBe(3);
    // Fora dos limites do serviço não reserva
    const { data, livres } = await diaComHorarios(request, servicos.grupo.id, 2);
    expect((await reservarSlot(request, { data, horario: livres[0].horario, servicoIds: [servicos.grupo.id], pessoas: 5 })).status()).toBe(400);
  });

  test('anamnese obrigatória: aviso no voucher só quando a empresa exige e a ficha não foi respondida', async ({ request }) => {
    expect((await request.put(`${api}/empresa/config`, { headers: admin, data: { exigirAnamnese: true } })).status()).toBe(200);
    try {
      const { corpo } = await reservarEConfirmar(request, servicos.semSala, { nome: `Ficha Pendente ${sufixo()}`, telefone: fone() });
      expect(corpo.voucher.fichaPendente).toBe(true);
    } finally {
      await request.put(`${api}/empresa/config`, { headers: admin, data: { exigirAnamnese: false } });
    }
    const { corpo } = await reservarEConfirmar(request, servicos.semSala, { nome: `Ficha Livre ${sufixo()}`, telefone: fone() });
    expect(corpo.voucher.fichaPendente).toBe(false);
  });

  test('totem desligado: disponibilidade e reserva recusadas', async ({ request }) => {
    const { data, livres } = await diaComHorarios(request, servicos.semSala.id);
    expect((await request.put(`${api}/autoatendimento/config`, { headers: admin, data: { ativo: false } })).status()).toBe(200);
    try {
      const disp = await disponibilidade(request, data, servicos.semSala.id);
      expect(disp.status()).toBe(403);
      expect(await disp.json()).toMatchObject({ desativado: true });
      expect((await reservarSlot(request, { data, horario: livres[0].horario, servicoIds: [servicos.semSala.id] })).status()).toBe(403);
    } finally {
      await request.put(`${api}/autoatendimento/config`, { headers: admin, data: { ativo: true } });
    }
  });
});
