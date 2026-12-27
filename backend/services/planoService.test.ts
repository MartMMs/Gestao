import { describe, expect, it } from 'vitest';
import { PLANOS_CATALOGO, cabeMaisProfissional, calcularResumoPlano, type EmpresaPlano } from './planoService';

const empresa = (mudar: Partial<EmpresaPlano> = {}): EmpresaPlano => ({
  planoCodigo: 'start', planoNome: 'Start', ...PLANOS_CATALOGO.start,
  moduloAutoatendimento: true, moduloWhatsapp: true, moduloAnamnese: true, moduloRh: true,
  valorModuloAutoatendimentoCentavos: 0, valorModuloWhatsappCentavos: 0, valorModuloAnamneseCentavos: 0, valorModuloRhCentavos: 0,
  descontoPercentual: 0, valorMensalCustomCentavos: null, ...mudar,
});

describe('calcularResumoPlano', () => {
  it('dentro dos inclusos cobra só a base; o +1 acima cobra o extra', () => {
    const r = calcularResumoPlano(empresa(), 3);
    expect(r.totalCentavos).toBe(11900);
    expect(r.extras).toBe(0);
    expect(r.simulacaoMaisUm).toEqual({ permitido: true, totalCentavos: 14400, diferencaCentavos: 2500 });
  });
  it('extras, módulos pagos (só os ligados) e desconto arredondado em centavos', () => {
    const r = calcularResumoPlano(empresa({ valorModuloWhatsappCentavos: 1990, valorModuloRhCentavos: 3000, moduloRh: false, descontoPercentual: 15 }), 5);
    // 11900 + 2*2500 + 1990 = 18890; 15% = 2833,5 → 2834
    expect(r.brutoCentavos).toBe(18890);
    expect(r.descontoCentavos).toBe(2834);
    expect(r.totalCentavos).toBe(16056);
    expect(r.modulos.find((m) => m.nome.startsWith('RH'))).toMatchObject({ ativo: false, valorCentavos: 0 });
  });
  it('valor custom substitui o cálculo, inclusive na simulação', () => {
    const r = calcularResumoPlano(empresa({ valorMensalCustomCentavos: 9990 }), 10);
    expect(r.totalCentavos).toBe(9990);
    expect(r.valorCustom).toBe(true);
    expect(r.simulacaoMaisUm.diferencaCentavos).toBe(0);
  });
  it('solo: limite de 1 barra o segundo profissional', () => {
    const solo = empresa({ planoCodigo: 'solo', planoNome: 'Solo', ...PLANOS_CATALOGO.solo });
    const r = calcularResumoPlano(solo, 1);
    expect(r.totalCentavos).toBe(6900);
    expect(r.profissionais.limite).toBe(1);
    expect(r.simulacaoMaisUm.permitido).toBe(false);
  });
});

describe('cabeMaisProfissional', () => {
  it('0 é sem teto; com teto, só abaixo dele', () => {
    expect(cabeMaisProfissional(0, 500)).toBe(true);
    expect(cabeMaisProfissional(1, 0)).toBe(true);
    expect(cabeMaisProfissional(1, 1)).toBe(false);
  });
});
