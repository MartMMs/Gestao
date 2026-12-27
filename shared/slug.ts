// Link da empresa (/<slug> no totem, /api/autoatendimento/<slug>/... na API). Os dois lados usam esta regra:
// um nome reservado nunca é slug (senão /login no host do totem, ou uma rota do totem como webhook-pagamento,
// seriam lidos como empresa)
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;

// Inclui todo primeiro segmento das rotas do totem (backend/routes/autoatendimentoRoutes.ts; o teste confere)
export const SLUGS_RESERVADOS = new Set([
  'servicos', 'config', 'disponibilidade', 'reservar-slot', 'confirmar-pagamento', 'empresa', 'salas', 'espacos', 'cancelar',
  'cancelar-reserva', 'identificar', 'formulario', 'reserva', 'sessao', 'voucher', 'webhook', 'webhook-pagamento',
  'master', 'api', 'admin', 'login', 'painel', 'rh', 'tv', 'agendar', 'padrao-novo', 'totem', 'kore', 'publico',
  // Caminhos que o nginx responde com 404 no host agendar. (docs/nginx-vps-tunnel.conf.example; o teste confere)
  'logout', 'supervisor', 'recepcao', 'equipe', 'relatorios', 'health', 'assets',
]);

export const formatoDeSlug = (slug: string) => SLUG.test(slug);
export const slugValido = (slug: string) => SLUG.test(slug) && !SLUGS_RESERVADOS.has(slug);

/** Base do link a partir do nome: "Clínica São João" -> "clinica-sao-joao" (reservado ou vazio vira "minha-empresa") */
export const slugDoNome = (nome: string) => {
  const base = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
  return slugValido(base) ? base : 'minha-empresa';
};
