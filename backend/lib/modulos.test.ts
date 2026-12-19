import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { moduloExigido } from './modulos';

const tudo = { moduloWhatsapp: true, moduloAnamnese: true, moduloRh: true };
describe('moduloExigido', () => {
  it('com tudo ligado nada é barrado', () => {
    expect(moduloExigido('/whatsapp/qr', 'GET', tudo)).toBeNull();
  });
  it('barra só as rotas do módulo desligado', () => {
    const semRh = { ...tudo, moduloRh: false };
    expect(moduloExigido('/escala/gerar-mes', 'POST', semRh)).toBe('moduloRh');
    expect(moduloExigido('/trocas-turno/1/status', 'PATCH', semRh)).toBe('moduloRh');
    expect(moduloExigido('/escala/override', 'POST', semRh)).toBe('moduloRh');
    expect(moduloExigido('/escala/overrides?x=1', 'GET', semRh)).toBeNull();
    expect(moduloExigido('/escala/operacional', 'GET', semRh)).toBeNull();
    expect(moduloExigido('/whatsapp/qr', 'GET', semRh)).toBeNull();
  });
  it('anamnese cobre o formulário e as fichas do cliente', () => {
    const sem = { ...tudo, moduloAnamnese: false };
    expect(moduloExigido('/formulario-anamnese/recepcao', 'GET', sem)).toBe('moduloAnamnese');
    expect(moduloExigido('/clientes/abc/fichas', 'POST', sem)).toBe('moduloAnamnese');
    expect(moduloExigido('/clientes/abc', 'GET', sem)).toBeNull();
    expect(moduloExigido('/whatsapp/mensagens', 'PUT', { ...tudo, moduloWhatsapp: false })).toBe('moduloWhatsapp');
  });
  it('todas as grafias da URL caem na mesma rota e são barradas (Express de verdade)', async () => {
    const sem = { moduloWhatsapp: false, moduloAnamnese: false, moduloRh: false };
    const app = express();
    const router = express.Router();
    const barrar: express.RequestHandler = (req, res, next) => { if (moduloExigido(String(req.route.path), req.method, sem)) res.status(403).end(); else next(); };
    for (const rota of ['/whatsapp/qr', '/clientes/:id/fichas', '/trocas-turno', '/livre']) router.get(rota, barrar, (_req, res) => { res.status(200).end(); });
    app.use('/api', router);
    const servidor = http.createServer(app).listen(0);
    const { port } = servidor.address() as AddressInfo;
    // Caminho cru (o fetch "consertaria" a URL antes de mandar)
    const pedir = (path: string) => new Promise<number>((ok, falha) => http.get({ port, path }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', falha));
    try {
      expect(await pedir('/api/livre')).toBe(200); // o servidor de teste está mesmo atendendo
      for (const url of ['/api/whatsapp/qr', '/api/WhatsApp/QR', '/api//whatsapp/qr', '/api/whatsapp/qr/', '/api/whatsapp\\qr#x', '/api/trocas-turno#x', '/api/clientes/1/fichas#', 'http://h/api/whatsapp/qr']) {
        expect(await pedir(url), url).toBe(403);
      }
    } finally {
      servidor.close();
    }
  });
});
