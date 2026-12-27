// Quais grupos de perguntas da ficha cada segmento usa. Regra única do totem e da ficha interna:
// as gerais (alergia, observações) valem para todos; as de saúde, para clínicas e spas; as de massagem, só para spas.
// Sem segmento (a configuração não carregou), mostra tudo: esconder as de saúde numa clínica é pior que sobrar pergunta.
export function perguntasDoSegmento(segmento: string | null | undefined) {
  if (!segmento) return { saude: true, spa: true };
  const spa = segmento === 'spa_bemestar';
  return { saude: spa || segmento === 'clinica_saude', spa };
}

// Nomes que a tela usa em cada segmento (preset da configuração). Usado pela aba Empresa e pela criação de empresa no
// painel do Super Admin
export const SEGMENTOS = {
  geral: { nome: 'Geral & Atendimentos', icone: 'storefront', slogan: 'Agendamentos inteligentes e gestão operacional com alta eficiência.', termoAtendimento: 'Atendimento', termoProfissional: 'Profissional', termoEspaco: 'Sala / Espaço', termoServico: 'Serviço' },
  beleza_barbearia: { nome: 'Salão de Beleza & Barbearia', icone: 'content_cut', slogan: 'Cortes exclusivos, barba e estilo com comodidade para seus clientes.', termoAtendimento: 'Horário / Corte', termoProfissional: 'Barbeiro / Cabeleireiro', termoEspaco: 'Cadeira / Bancada', termoServico: 'Procedimento / Corte' },
  clinica_saude: { nome: 'Clínica Médica & Saúde', icone: 'medical_services', slogan: 'Cuidado humanizado e pontualidade no atendimento aos seus pacientes.', termoAtendimento: 'Consulta', termoProfissional: 'Médico / Especialista', termoEspaco: 'Consultório', termoServico: 'Consulta / Exame' },
  spa_bemestar: { nome: 'Spa & Terapias de Bem-Estar', icone: 'spa', slogan: 'Experiências sensoriais de equilíbrio, relaxamento e autocuidado.', termoAtendimento: 'Sessão', termoProfissional: 'Terapeuta', termoEspaco: 'Cabine', termoServico: 'Terapia / Ritual' },
  estudio_fitness: { nome: 'Estúdio, Personal & Pilates', icone: 'fitness_center', slogan: 'Aulas individuais e em grupo com acompanhamento dedicado.', termoAtendimento: 'Aula / Treino', termoProfissional: 'Instrutor / Personal', termoEspaco: 'Sala / Box', termoServico: 'Modalidade / Aula' },
} as const;
export type CodigoSegmento = keyof typeof SEGMENTOS;
export const ehSegmento = (s: unknown): s is CodigoSegmento => typeof s === 'string' && Object.hasOwn(SEGMENTOS, s);
