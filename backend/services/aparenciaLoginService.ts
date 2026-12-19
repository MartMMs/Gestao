import { prisma } from '../db';
import { idEmpresa } from '../lib/contexto';
import { HttpError } from '../lib/http';
import { apagarImagem, salvarImagem } from '../lib/uploads';
import { ehModoCapaLogin, ehPresetLogin } from '../../shared/loginAparencia';

// Aparência da tela de login da empresa do contexto. A mesma função serve o admin (empresa da sessão) e o Super Admin
// (naEmpresa(id, ...)): as duas passam pelo RLS
export type TipoImagemLogin = 'capa' | 'logo';
export const ehTipoImagemLogin = (v: unknown): v is TipoImagemLogin => v === 'capa' || v === 'logo';

const texto = (v: unknown, max: number, campo: string) => {
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || v.trim().length > max) throw new HttpError(400, `${campo}: até ${max} caracteres.`);
  return v.trim() || null;
};

const configAtual = () => prisma.configuracaoEmpresa.findUniqueOrThrow({
  where: { empresaId: idEmpresa() }, select: { loginCapaModo: true, loginCapaUrl: true, logoUrl: true },
});

/** Modo, preset e textos. Imagem própria só entra por upload (aqui só se volta a ela se já houver uma enviada) */
export const salvarAparenciaLogin = async (body: Record<string, unknown>) => {
  const atual = await configAtual();
  const dados: { loginCapaModo?: string; loginCapaUrl?: string | null; loginTitulo?: string | null; loginSubtitulo?: string | null } = {};
  if (body.loginTitulo !== undefined) dados.loginTitulo = texto(body.loginTitulo, 80, 'Título');
  if (body.loginSubtitulo !== undefined) dados.loginSubtitulo = texto(body.loginSubtitulo, 160, 'Subtítulo');
  if (body.loginCapaModo !== undefined) {
    if (!ehModoCapaLogin(body.loginCapaModo)) throw new HttpError(400, 'Modo da capa inválido.');
    dados.loginCapaModo = body.loginCapaModo;
    if (body.loginCapaModo === 'preset') {
      if (!ehPresetLogin(body.loginCapaUrl)) throw new HttpError(400, 'Escolha uma das capas prontas.');
      dados.loginCapaUrl = body.loginCapaUrl;
    } else if (body.loginCapaModo === 'imagem_custom') {
      if (atual.loginCapaModo !== 'imagem_custom' || !atual.loginCapaUrl) throw new HttpError(400, 'Envie a imagem da capa primeiro.');
    } else {
      dados.loginCapaUrl = null;
    }
  }
  const salvo = await prisma.configuracaoEmpresa.update({ where: { empresaId: idEmpresa() }, data: dados });
  // Saiu da imagem própria: o arquivo antigo não fica no disco
  if (dados.loginCapaUrl !== undefined && atual.loginCapaUrl !== dados.loginCapaUrl) await apagarImagem(idEmpresa(), atual.loginCapaUrl);
  return salvo;
};

export const enviarImagemLogin = async (tipo: TipoImagemLogin, conteudo: unknown) => {
  const atual = await configAtual();
  const url = await salvarImagem(idEmpresa(), conteudo);
  const salvo = await prisma.configuracaoEmpresa.update({
    where: { empresaId: idEmpresa() },
    data: tipo === 'logo' ? { logoUrl: url } : { loginCapaModo: 'imagem_custom', loginCapaUrl: url },
  });
  await apagarImagem(idEmpresa(), tipo === 'logo' ? atual.logoUrl : atual.loginCapaUrl);
  return salvo;
};

export const removerImagemLogin = async (tipo: TipoImagemLogin) => {
  const atual = await configAtual();
  const salvo = await prisma.configuracaoEmpresa.update({
    where: { empresaId: idEmpresa() },
    data: tipo === 'logo' ? { logoUrl: null } : atual.loginCapaModo === 'imagem_custom' ? { loginCapaModo: 'padrao_kore', loginCapaUrl: null } : {},
  });
  await apagarImagem(idEmpresa(), tipo === 'logo' ? atual.logoUrl : atual.loginCapaModo === 'imagem_custom' ? atual.loginCapaUrl : null);
  return salvo;
};
