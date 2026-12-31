import { Prisma } from '@prisma/client';
import { aplicarAjusteEscala, gerarEscalaComRegras, type AjusteEscala, type TipoEscala as TipoContrato } from '../../shared/escala';

/** Escala efetiva (contrato + ajustes salvos): uma conta só para a tela, a agenda e o totem. */

export const TIPOS_CONTRATO: TipoContrato[] = ['6x1', '5x2', '5x1', '12x36', 'rotativo'];

export type Contrato = { id: string; tipoEscala: string | null; folgasDomingoNoMes: number | null; turnoPadrao: string | null };
export const CAMPOS_CONTRATO = { id: true, tipoEscala: true, folgasDomingoNoMes: true, turnoPadrao: true } as const;

// Tipo de contrato desconhecido não vira 6x1 em silêncio: sem contrato válido não há o que calcular
const contratoValido = (c: Contrato) => TIPOS_CONTRATO.includes(c.tipoEscala as TipoContrato);

// Cadastro antigo sem tipo de contrato: a tela da escala mostra 6x1, e a recepção e o totem veem o mesmo
export const contratoDaTela = (c: Contrato): Contrato => (contratoValido(c) ? c : { ...c, tipoEscala: '6x1' });

export const contratoDe = async (tx: Prisma.TransactionClient, colaboradorId: string): Promise<Contrato | null> => {
  const c = await tx.colaborador.findUnique({ where: { id: colaboradorId }, select: CAMPOS_CONTRATO });
  return c && contratoValido(c) ? c : null;
};

// Dias de `de` a `ate`, iguais aos da tela. Gerada desde o dia 1 do mês anterior a `de` e recortada: as folgas de
// domingo de cada mês saem iguais às da tela daquele mês
export const malhaDoContrato = (c: Contrato, de: string, ate: string, ajustes: Map<string, AjusteEscala>) => {
  const [ano, mes] = de.split('-').map(Number);
  const inicioGeracao = new Date(Date.UTC(ano, mes - 2, 1)).toISOString().slice(0, 10);
  const totalDias = Math.round((Date.parse(ate) - Date.parse(inicioGeracao)) / 86_400_000) + 1;
  return gerarEscalaComRegras(
    { tipo: c.tipoEscala as TipoContrato, dataInicio: inicioGeracao },
    totalDias,
    { folgasDomingoNoMes: c.folgasDomingoNoMes ?? 2, turnoPadrao: c.turnoPadrao },
  ).filter((dia) => dia.data >= de).map((dia) => aplicarAjusteEscala(dia, ajustes.get(dia.data)));
};

export const malhaEfetiva = async (tx: Prisma.TransactionClient, c: Contrato, de: string, ate: string) =>
  malhaDoContrato(c, de, ate, new Map(
    (await tx.escalaOverride.findMany({ where: { colaboradorId: c.id, data: { gte: de, lte: ate } } })).map((o) => [o.data, o]),
  ));

/**
 * Dia do profissional para o totem: o cliente não vê horário de quem está de folga pelo contrato, só de quem a escala
 * mostra trabalhando. No modo solo a tela da escala não existe, então a folga do contrato não poderia ser trocada:
 * valem o horário de funcionamento e o que estiver ajustado.
 */
export const diaNoTotem = (c: Contrato, data: string, ajuste: AjusteEscala | null | undefined, modoSolo: boolean): AjusteEscala | null =>
  modoSolo ? ajuste ?? null : malhaDoContrato(contratoDaTela(c), data, data, new Map(ajuste ? [[data, ajuste]] : []))[0];
