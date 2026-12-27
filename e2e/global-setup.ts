import { request } from '@playwright/test';
import { CONTAS, E2E_PASSWORD, apiBase, modoSoloPeloMaster, postLogin } from './credenciais';

/**
 * Antes de qualquer execução: a chave global "exigir ficha de anamnese" começa desligada e a de habilidades em "sempre". Uma execução anterior que
 * caiu no meio do spec *.global.spec.ts (sem chegar ao afterAll) a deixaria ligada e quebraria os agendamentos de
 * toda a suíte seguinte. O mesmo vale para o Modo Solo e o almoço do dia (modo-solo.global).
 */
export default async function globalSetup() {
  const contexto = await request.newContext();
  try {
    const login = await postLogin(contexto, { data: { email: CONTAS.admin, senha: E2E_PASSWORD }, headers: { 'X-Auth-Mode': 'token' } });
    if (!login.ok()) throw new Error(`globalSetup: login do admin falhou (${login.status()}): ${await login.text()}`);
    const { token } = await login.json();
    const resposta = await contexto.put(`${apiBase()}/empresa/config`, { headers: { Authorization: `Bearer ${token}` }, data: { exigirAnamnese: false, exigenciaHabilidades: 'sempre', almocosDoDia: [], confirmarComImpactados: true } });
    // Modo Solo só muda pelo /master (sem MASTER_SENHA, fica como está)
    const solo = await modoSoloPeloMaster(contexto, false);
    if (solo && !solo.ok()) throw new Error(`globalSetup: não desligou o Modo Solo (${solo.status()}): ${await solo.text()}`);
    if (!resposta.ok()) throw new Error(`globalSetup: não desligou exigirAnamnese (${resposta.status()}): ${await resposta.text()}`);
    // Teto de agendamentos futuros por telefone do totem desligado: vários specs reusam o mesmo telefone. O spec
    // blindagem-totem.global liga e desliga de novo
    const totem = await contexto.put(`${apiBase()}/autoatendimento/config`, { headers: { Authorization: `Bearer ${token}` }, data: { limiteAgendamentosFuturos: 0 } });
    if (!totem.ok()) throw new Error(`globalSetup: não desligou o teto do totem (${totem.status()}): ${await totem.text()}`);
  } finally {
    await contexto.dispose();
  }
}
