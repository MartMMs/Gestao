import type { Empresa } from '@prisma/client';

// Presets de plano (valores em centavos). O Super Admin parte de um deles e pode ajustar cada campo da empresa.
// limiteProfissionais 0 = sem teto (cobra o extra por profissional acima dos inclusos)
export const PLANOS_CATALOGO = {
  solo: { nome: 'Solo', profissionaisInclusos: 1, limiteProfissionais: 1, valorBaseCentavos: 6900, valorPorProfissionalExtraCentavos: 0 },
  start: { nome: 'Start', profissionaisInclusos: 3, limiteProfissionais: 0, valorBaseCentavos: 11900, valorPorProfissionalExtraCentavos: 2500 },
  pro: { nome: 'Pro', profissionaisInclusos: 8, limiteProfissionais: 0, valorBaseCentavos: 21900, valorPorProfissionalExtraCentavos: 2200 },
  scale: { nome: 'Scale', profissionaisInclusos: 20, limiteProfissionais: 0, valorBaseCentavos: 36900, valorPorProfissionalExtraCentavos: 1800 },
} as const;
export type CodigoPlano = keyof typeof PLANOS_CATALOGO;
export const ehCodigoPlano = (codigo: unknown): codigo is CodigoPlano => typeof codigo === 'string' && Object.hasOwn(PLANOS_CATALOGO, codigo);

export const MODULOS = [
  { campo: 'moduloAutoatendimento', valor: 'valorModuloAutoatendimentoCentavos', nome: 'Autoatendimento (link de agendamento)' },
  { campo: 'moduloWhatsapp', valor: 'valorModuloWhatsappCentavos', nome: 'WhatsApp (lembretes)' },
  { campo: 'moduloAnamnese', valor: 'valorModuloAnamneseCentavos', nome: 'Ficha de anamnese' },
  { campo: 'moduloRh', valor: 'valorModuloRhCentavos', nome: 'RH (planejamento da escala)' },
] as const;

export type EmpresaPlano = Pick<Empresa,
  'planoCodigo' | 'planoNome' | 'limiteProfissionais' | 'profissionaisInclusos' | 'valorBaseCentavos' | 'valorPorProfissionalExtraCentavos'
  | 'descontoPercentual' | 'valorMensalCustomCentavos'
  | (typeof MODULOS)[number]['campo'] | (typeof MODULOS)[number]['valor']>;

const valorMensal = (empresa: EmpresaPlano, profissionais: number) => {
  const extras = Math.max(0, profissionais - empresa.profissionaisInclusos);
  const valorExtras = extras * empresa.valorPorProfissionalExtraCentavos;
  const modulos = MODULOS.map((m) => ({ nome: m.nome, ativo: empresa[m.campo], valorCentavos: empresa[m.campo] ? empresa[m.valor] : 0 }));
  const bruto = empresa.valorBaseCentavos + valorExtras + modulos.reduce((soma, m) => soma + m.valorCentavos, 0);
  const pct = Math.min(100, Math.max(0, empresa.descontoPercentual));
  const descontoCentavos = Math.round((bruto * pct) / 100);
  const totalCentavos = empresa.valorMensalCustomCentavos ?? bruto - descontoCentavos;
  return { extras, valorExtrasCentavos: valorExtras, modulos, brutoCentavos: bruto, descontoCentavos, totalCentavos };
};

/** Resumo do plano (tudo em centavos inteiros) e a simulação de +1 profissional */
export const calcularResumoPlano = (empresa: EmpresaPlano, profissionaisAtivos: number) => {
  const limite = empresa.limiteProfissionais;
  const atual = valorMensal(empresa, profissionaisAtivos);
  const mais1 = valorMensal(empresa, profissionaisAtivos + 1);
  return {
    plano: { codigo: empresa.planoCodigo, nome: empresa.planoNome },
    profissionais: { ativos: profissionaisAtivos, inclusos: empresa.profissionaisInclusos, limite: limite > 0 ? limite : null },
    valorBaseCentavos: empresa.valorBaseCentavos,
    valorPorProfissionalExtraCentavos: empresa.valorPorProfissionalExtraCentavos,
    descontoPercentual: empresa.descontoPercentual,
    valorCustom: empresa.valorMensalCustomCentavos !== null,
    ...atual,
    simulacaoMaisUm: {
      permitido: limite <= 0 || profissionaisAtivos + 1 <= limite,
      totalCentavos: mais1.totalCentavos,
      diferencaCentavos: mais1.totalCentavos - atual.totalCentavos,
    },
  };
};

/** Cabe mais um profissional no plano? (limite 0 = sem teto) */
export const cabeMaisProfissional = (limite: number, ativos: number) => limite <= 0 || ativos < limite;
