import type { MetaEmpresa } from '../services/tenantService';

type Modulo = 'moduloWhatsapp' | 'moduloAnamnese' | 'moduloRh';
// Rotas de cada módulo contratável (caminho dentro de /api). RH: só o planejamento (gerar/replicar/trocas/ausências);
// a leitura da escala continua, porque a agenda depende dela para saber quem trabalha
const REGRAS: { modulo: Modulo; caminho: RegExp; metodos?: string[] }[] = [
  { modulo: 'moduloWhatsapp', caminho: /^\/whatsapp(\/|$)/ },
  { modulo: 'moduloAnamnese', caminho: /^\/(formulario-anamnese(\/|$)|clientes\/[^/]+\/fichas(\/|$))/ },
  { modulo: 'moduloRh', caminho: /^\/(escala\/(gerar-mes|replicate|swap|ausencia)|trocas-turno)(\/|$)/ },
  { modulo: 'moduloRh', caminho: /^\/escala\/override(\/|$)/, metodos: ['POST', 'PUT', 'DELETE'] },
];

/**
 * Módulo desligado no plano da empresa que esta rota exige (ou null). `rota` é o padrão que o Express casou
 * (req.route.path, ex.: /clientes/:id/fichas), nunca o texto da URL: maiúscula, //, \\, # ou endereço absoluto chegam à
 * mesma rota escritos de outro jeito
 */
export const moduloExigido = (rota: string, metodo: string, meta: Pick<MetaEmpresa, Modulo>): Modulo | null => {
  const regra = REGRAS.find((r) => !meta[r.modulo] && r.caminho.test(rota) && (!r.metodos || r.metodos.includes(metodo)));
  return regra?.modulo ?? null;
};
