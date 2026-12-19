import { describe, expect, it } from 'vitest';
import { arquivoDaUrl, detectarImagem, localizarParaServir } from './uploads';

const ID = '00000000-0000-4000-8000-000000000001';
describe('uploads de imagem', () => {
  it('reconhece JPG, PNG e WebP pelos bytes e recusa SVG, GIF e texto', () => {
    expect(detectarImagem(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('jpg');
    expect(detectarImagem(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('png');
    expect(detectarImagem(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]))).toBe('webp');
    expect(detectarImagem(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(detectarImagem(Buffer.from('GIF89a......'))).toBeNull();
    expect(detectarImagem(Buffer.alloc(0))).toBeNull();
  });
  it('só serve e só apaga arquivos com nome gerado por nós, dentro da pasta da própria empresa', () => {
    const nome = '3f0c8a52-1d2b-4c7e-9a1f-0b2c3d4e5f60.png';
    expect(localizarParaServir(ID, nome)?.mime).toBe('image/png');
    for (const ruim of ['../segredo.png', 'x.svg', `${nome}/..`, 'a.png']) expect(localizarParaServir(ID, ruim)).toBeNull();
    expect(localizarParaServir('../etc', nome)).toBeNull();
    expect(arquivoDaUrl(ID, `/api/uploads/empresas/${ID}/${nome}`)).toContain(nome);
    expect(arquivoDaUrl(ID, `/api/uploads/empresas/outra-empresa/${nome}`)).toBeNull();
    expect(arquivoDaUrl(ID, 'https://site.com/x.png')).toBeNull();
  });
});
