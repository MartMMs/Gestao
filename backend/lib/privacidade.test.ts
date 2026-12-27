import { describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';

vi.mock('../db', () => ({ prisma: {}, prismaSistema: {} }));
const { prepararCliente } = await import('./privacidade');

const cliente = { id: 'c1', cpf: '12345678909', telefone: '11987654321', observacao: null, email: 'a@b.com', dataNascimento: new Date('1990-05-17') };
const como = (papel: string) => ({ user: { id: 'u1', papel } } as unknown as Request);

describe('prepararCliente: data de nascimento (LGPD)', () => {
  it('colaborador não recebe a data; recepção e supervisão recebem', () => {
    expect(prepararCliente(cliente, como('collaborator'), false).dataNascimento).toBeNull();
    expect(prepararCliente(cliente, como('receptionist'), false).dataNascimento).toEqual(cliente.dataNascimento);
    expect(prepararCliente(cliente, como('supervisor'), false).dataNascimento).toEqual(cliente.dataNascimento);
  });
});
