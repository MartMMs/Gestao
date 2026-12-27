import crypto from 'node:crypto';
import { mkdir, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError } from './http';

// Imagens da tela de login (capa e logo) por empresa: storage/uploads/empresas/<empresaId>/<uuid>.<ext>.
// Só JPG, PNG e WebP conferidos pelos primeiros bytes (nunca pelo nome ou pelo Content-Type do navegador); SVG nunca
// (pode levar script). Servidas por /api/uploads/... com nosniff, então o navegador não "adivinha" outro tipo
export const LIMITE_UPLOAD_BYTES = 2 * 1024 * 1024;
const RAIZ = process.env.UPLOADS_PASTA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'storage', 'uploads', 'empresas');
export const PREFIXO_URL = '/api/uploads/empresas';

export type TipoImagem = 'jpg' | 'png' | 'webp';
export const MIME: Record<TipoImagem, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export const detectarImagem = (b: Buffer): TipoImagem | null => {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
};

const ID = /^[0-9a-f-]{36}$/;
const ARQUIVO = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
const pastaDa = (empresaId: string) => {
  if (!ID.test(empresaId)) throw new HttpError(400, 'Empresa inválida.');
  return path.join(RAIZ, empresaId);
};

export const salvarImagem = async (empresaId: string, conteudo: unknown): Promise<string> => {
  if (!Buffer.isBuffer(conteudo) || !conteudo.length) throw new HttpError(400, 'Envie a imagem (JPG, PNG ou WebP).');
  if (conteudo.length > LIMITE_UPLOAD_BYTES) throw new HttpError(413, 'A imagem passa de 2 MB.');
  const tipo = detectarImagem(conteudo);
  if (!tipo) throw new HttpError(415, 'Formato não aceito: use JPG, PNG ou WebP.');
  const pasta = pastaDa(empresaId);
  await mkdir(pasta, { recursive: true });
  const nome = `${crypto.randomUUID()}.${tipo}`;
  await writeFile(path.join(pasta, nome), conteudo, { flag: 'wx' });
  return `${PREFIXO_URL}/${empresaId}/${nome}`;
};

/** Caminho no disco de uma URL nossa, só se for desta empresa (null para qualquer outra coisa) */
export const arquivoDaUrl = (empresaId: string, url: string | null | undefined): string | null => {
  if (!url?.startsWith(`${PREFIXO_URL}/${empresaId}/`)) return null;
  const nome = url.slice(`${PREFIXO_URL}/${empresaId}/`.length);
  return ARQUIVO.test(nome) ? path.join(pastaDa(empresaId), nome) : null;
};

export const apagarImagem = async (empresaId: string, url: string | null | undefined) => {
  const arquivo = arquivoDaUrl(empresaId, url);
  if (arquivo) await unlink(arquivo).catch(() => undefined);
};

export const apagarPastaDaEmpresa = (empresaId: string) => rm(pastaDa(empresaId), { recursive: true, force: true });

/** Para servir: nome validado (nada de ../) e o tipo pela extensão que nós mesmos gravamos */
export const localizarParaServir = (empresaId: string, nome: string) => {
  if (!ID.test(empresaId) || !ARQUIVO.test(nome)) return null;
  return { arquivo: path.join(RAIZ, empresaId, nome), mime: MIME[nome.split('.').pop() as TipoImagem] };
};
