import crypto from 'node:crypto';

// TOTP (RFC 6238: SHA-1, 6 dígitos, 30 s) para o 2FA do Super Admin, sem dependência nova
const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const base32 = (buf: Buffer) => {
  let bits = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map((c) => ALFABETO[parseInt(c.padEnd(5, '0'), 2)]).join('');
};
const deBase32 = (texto: string) => {
  const bits = texto.replace(/=+$/, '').toUpperCase().split('').map((c) => {
    const i = ALFABETO.indexOf(c);
    if (i < 0) throw new Error('Segredo TOTP inválido.');
    return i.toString(2).padStart(5, '0');
  }).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
};

export const gerarSegredoTotp = () => base32(crypto.randomBytes(20));

export const codigoTotp = (segredo: string, instante = Date.now()) => {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(Math.floor(instante / 30_000)));
  const hmac = crypto.createHmac('sha1', deBase32(segredo)).update(contador).digest();
  const o = hmac[hmac.length - 1] & 0xf;
  return String((hmac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
};

/** Aceita o código da janela atual e de uma vizinha (relógio do celular adiantado/atrasado) */
export const totpConfere = (segredo: string, codigo: string, instante = Date.now()) => {
  if (!/^\d{6}$/.test(codigo)) return false;
  return [-1, 0, 1].some((j) => crypto.timingSafeEqual(Buffer.from(codigoTotp(segredo, instante + j * 30_000)), Buffer.from(codigo)));
};

export const urlOtpauth = (segredo: string, email: string) =>
  `otpauth://totp/Kore:${encodeURIComponent(email)}?secret=${segredo}&issuer=Kore&algorithm=SHA1&digits=6&period=30`;
