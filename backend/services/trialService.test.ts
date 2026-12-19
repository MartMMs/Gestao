import { describe, expect, it } from 'vitest';
import { DIAS_TRIAL, SERVICOS_INICIAIS, empresaDoTrial, lerTrial, slugLivre } from './trialService';
import { slugDoNome } from '../../shared/slug';
import { SEGMENTOS } from '../../shared/segmento';
import { VERSAO_TERMOS } from '../../shared/documentosLegais';

const corpo = (extra: Record<string, unknown> = {}) => ({
  nomeEmpresa: 'Clínica São João', segmento: 'clinica_saude', nomeProprietario: 'Ana Souza', email: ' Ana@Exemplo.com ',
  whatsapp: '(62) 98234-5678', senha: 'SenhaForte#2026', aceiteTermos: true, ...extra,
});

describe('auto-cadastro do teste grátis', () => {
  it('exige o aceite dos termos (true de verdade, não "true" nem ausente)', () => {
    for (const aceiteTermos of [undefined, false, 'true', 1]) expect(() => lerTrial(corpo({ aceiteTermos }))).toThrow(/aceite os Termos/);
    expect(lerTrial(corpo()).email).toBe('ana@exemplo.com');
  });

  it('recusa e-mail, WhatsApp e senha inválidos e cai no segmento geral se vier um desconhecido', () => {
    expect(() => lerTrial(corpo({ email: 'ana' }))).toThrow(/e-mail/);
    expect(() => lerTrial(corpo({ email: '<img/src=x>@b.com' }))).toThrow(/e-mail/);
    expect(lerTrial(corpo({ nomeEmpresa: 'Spa\u0000 Bela\n' })).nomeEmpresa).toBe('Spa Bela');
    expect(() => lerTrial(corpo({ nomeEmpresa: '\u200b\u200b\u200b' }))).toThrow(/nome da empresa/);
    expect(() => lerTrial(corpo({ senha: '        ' }))).toThrow(/senha/i);
    expect(() => lerTrial(corpo({ whatsapp: '123' }))).toThrow(/WhatsApp/);
    expect(() => lerTrial(corpo({ senha: '123' }))).toThrow();
    expect(lerTrial(corpo({ segmento: 'hackeado' })).segmento).toBe('geral');
  });

  it('gera o link do nome e pula os já usados e os reservados', async () => {
    expect(slugDoNome('Clínica São João!!')).toBe('clinica-sao-joao');
    expect(slugDoNome('Login')).toBe('minha-empresa');
    expect(slugDoNome('***')).toBe('minha-empresa');
    const usados = new Set(['clinica-sao-joao', 'clinica-sao-joao-2']);
    expect(await slugLivre('clinica-sao-joao', async (s) => usados.has(s))).toBe('clinica-sao-joao-3');
    expect(await slugLivre('x', async () => true, () => 'abc123')).toBe('x-abc123');
  });

  it('empresa nasce em trial de 14 dias, WhatsApp desligado, termos registrados e plano start (solo se sozinho)', () => {
    const agora = new Date('2026-12-14T12:00:00Z');
    const dados = lerTrial(corpo());
    const e = empresaDoTrial(dados, 'clinica-sao-joao', agora);
    expect(e).toMatchObject({ status: 'trial', moduloWhatsapp: false, planoCodigo: 'start', termosAceitosEm: agora, termosVersao: VERSAO_TERMOS, contatoWhatsapp: '62982345678' });
    expect(e.trialAte.getTime() - agora.getTime()).toBe(DIAS_TRIAL * 86_400_000);
    expect(DIAS_TRIAL).toBe(14);
    expect(empresaDoTrial(lerTrial(corpo({ sozinho: true })), 's', agora).planoCodigo).toBe('solo');
  });

  it('todo segmento tem 2 serviços iniciais', () => {
    for (const s of Object.keys(SEGMENTOS)) expect(SERVICOS_INICIAIS[s as keyof typeof SEGMENTOS]).toHaveLength(2);
  });
});
