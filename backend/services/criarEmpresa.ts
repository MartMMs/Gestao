import type { Prisma } from '@prisma/client';
import { HttpError } from '../lib/http';
import { EMPRESA_PADRAO } from './configService';
import { SEGMENTOS, type CodigoSegmento } from '../../shared/segmento';

type NovaEmpresa = {
  empresa: Omit<Prisma.EmpresaCreateInput, 'segmento'> & { segmento: CodigoSegmento };
  configuracao: { modoSolo: boolean; telefoneContato?: string; emailContato?: string };
  dono: { nome: string; email: string; senhaHash: string; trocarSenha: boolean };
  mensagemEmailEmUso: string;
};

/** Empresa + configuração do segmento + proprietário, na transação do cliente de sistema (painel /master e teste grátis) */
export const criarEmpresa = async (tx: Prisma.TransactionClient, d: NovaEmpresa) => {
  if (await tx.colaborador.findFirst({ where: { email: { equals: d.dono.email, mode: 'insensitive' } }, select: { id: true } })) throw new HttpError(409, d.mensagemEmailEmUso);
  const empresa = await tx.empresa.create({ data: d.empresa });
  // A partir daqui, as tabelas com RLS FORCE aceitam só linhas desta empresa
  await tx.$executeRaw`SELECT set_config('app.empresa_id', ${empresa.id}, true)`;
  const { slogan, icone, termoAtendimento, termoProfissional, termoEspaco, termoServico } = SEGMENTOS[d.empresa.segmento];
  await tx.configuracaoEmpresa.create({
    data: {
      ...EMPRESA_PADRAO, id: empresa.id, empresaId: empresa.id, nomeEmpresa: empresa.nome, segmento: empresa.segmento,
      slogan, icone, termoAtendimento, termoProfissional, termoEspaco, termoServico, ...d.configuracao,
    },
  });
  const dono = await tx.colaborador.create({
    data: {
      empresaId: empresa.id, nome: d.dono.nome, email: d.dono.email, papel: 'supervisor', proprietario: true, senha: d.dono.senhaHash, trocarSenha: d.dono.trocarSenha, ativo: true,
      tipoEscala: '6x1', folgasDomingoNoMes: 2, cargaHorariaSemanal: 40, diasTrabalho: '1,2,3,4,5,6', cargo: 'Proprietário', especialidade: 'Proprietário',
    },
    select: { id: true, nome: true, email: true },
  });
  return { empresa, dono };
};
