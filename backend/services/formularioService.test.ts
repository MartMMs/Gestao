import { describe, expect, it, vi } from 'vitest';

vi.mock('../db', () => ({ prisma: {} }));
vi.mock('../lib/transacao', () => ({ travarChaveCompartilhada: vi.fn(async () => undefined) }));
const { criarFicha } = await import('./formularioService');
const { naEmpresa } = await import('../lib/contexto');

const txFalsa = () => {
  const create = vi.fn(async (args: { data: Record<string, unknown> }) => args.data);
  return { create, tx: { configuracaoEmpresa: { findUnique: async () => ({ formularioVersao: 3 }) }, fichaPreenchida: { create } } as never };
};

describe('consentimento na ficha de anamnese (LGPD art. 11)', () => {
  it('ficha do totem grava data e versão do consentimento', async () => {
    const { create, tx } = txFalsa();
    const em = new Date('2026-12-14T12:00:00Z');
    await naEmpresa('e1', () => criarFicha(tx, { clienteId: 'c1', canal: 'totem', itens: [], versao: 3, consentimento: { em, versao: '2026-11-03-saude' } }));
    expect(create.mock.calls[0][0].data).toMatchObject({ consentimentoAceitoEm: em, consentimentoVersao: '2026-11-03-saude' });
  });

  it('ficha da equipe (sem consentimento do totem) fica com os campos vazios', async () => {
    const { create, tx } = txFalsa();
    await naEmpresa('e1', () => criarFicha(tx, { clienteId: 'c1', canal: 'profissional', itens: [], versao: 3 }));
    expect(create.mock.calls[0][0].data).toMatchObject({ consentimentoAceitoEm: null, consentimentoVersao: null });
  });
});
