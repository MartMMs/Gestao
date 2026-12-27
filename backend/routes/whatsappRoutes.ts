import { idEmpresa } from '../lib/contexto';
import { Router } from 'express';
import { verificarSupervisorToken } from '../auth';
import { registrarAuditoria } from '../lib/auditoria';
import { responderErro } from '../lib/http';
import { prisma } from '../db';
import { getEmpresaConfig } from '../services/configService';
import { validarMensagensLembrete } from '../../shared/mensagemLembrete';
import { conectarWhatsappQr, desconectarWhatsappQr, estadoWhatsappQr } from '../services/whatsappQr';

// Conexão do WhatsApp por QR code (lembretes). Só a supervisão: quem conecta decide por qual número a casa fala.
export function createWhatsappRouter() {
  const router = Router();
  router.get('/whatsapp/qr', verificarSupervisorToken, (_req, res) => res.json(estadoWhatsappQr()));

  router.post('/whatsapp/qr/conectar', verificarSupervisorToken, async (req, res) => {
    try {
      const estadoAntes = estadoWhatsappQr().status;
      await conectarWhatsappQr();
      // Evita registrar eventos repetidos consecutivos de reconexão quando já estava conectado/iniciando
      // ou quando o último registro de conexão no histórico já é whatsapp.conectar
      const ultimoEvento = await prisma.registroAuditoria.findFirst({
        where: { acao: { in: ['whatsapp.conectar', 'whatsapp.desconectar'] } },
        orderBy: { criadoEm: 'desc' },
        select: { acao: true },
      });
      if (estadoAntes === 'desconectado' && ultimoEvento?.acao !== 'whatsapp.conectar') {
        await registrarAuditoria(req, { acao: 'whatsapp.conectar', alvo: 'WhatsApp', antes: { conectado: false }, depois: { conectado: true } });
      }
      res.json(estadoWhatsappQr());
    } catch (erro) {
      console.error('[WHATSAPP] Falha ao iniciar a conexão:', erro instanceof Error ? erro.message : 'erro desconhecido');
      res.status(503).json({ erro: 'Não foi possível iniciar a conexão com o WhatsApp. Tente de novo.' });
    }
  });

  router.post('/whatsapp/qr/desconectar', verificarSupervisorToken, async (req, res) => {
    try {
      await desconectarWhatsappQr();
      await registrarAuditoria(req, { acao: 'whatsapp.desconectar', alvo: 'WhatsApp', antes: { conectado: true }, depois: { conectado: false } });
      res.json(estadoWhatsappQr());
    } catch (error) {
      responderErro(res, error, 'Não foi possível desconectar o WhatsApp. Tente de novo.');
    }
  });

  router.get('/whatsapp/mensagens', verificarSupervisorToken, async (_req, res) => {
    try {
      const empresa = await getEmpresaConfig();
      res.json({ mensagens: empresa.mensagensLembrete, pedeConfirmacao: empresa.lembretePedeConfirmacao, aniversario: empresa.aniversarioWhatsapp });
    } catch (error) {
      responderErro(res, error, 'Erro ao buscar as mensagens do lembrete');
    }
  });

  router.put('/whatsapp/mensagens', verificarSupervisorToken, async (req, res) => {
    try {
      const erro = validarMensagensLembrete(req.body?.mensagens);
      if (erro) return res.status(400).json({ erro });
      const mensagens = (req.body.mensagens as string[]).map((m) => m.trim());
      const antes = await getEmpresaConfig();
      // Opção que não veio no pedido fica como estava (não desliga sozinha); se veio, tem de ser true/false
      for (const campo of ['pedeConfirmacao', 'aniversario'] as const) {
        if (req.body[campo] !== undefined && typeof req.body[campo] !== 'boolean') return res.status(400).json({ erro: `A opção "${campo === 'aniversario' ? 'mensagem de aniversário' : 'pedir confirmação'}" deve ser ligada ou desligada.` });
      }
      const pedeConfirmacao: boolean = req.body.pedeConfirmacao ?? antes.lembretePedeConfirmacao;
      const aniversario: boolean = req.body.aniversario ?? antes.aniversarioWhatsapp;
      await prisma.configuracaoEmpresa.update({ where: { empresaId: idEmpresa() }, data: { mensagensLembrete: mensagens, lembretePedeConfirmacao: pedeConfirmacao, aniversarioWhatsapp: aniversario } });
      await registrarAuditoria(req, {
        acao: 'whatsapp.mensagens', alvo: 'Lembretes do WhatsApp',
        antes: { quantidade: antes.mensagensLembrete.length, pedeConfirmacao: antes.lembretePedeConfirmacao, aniversario: antes.aniversarioWhatsapp },
        depois: { quantidade: mensagens.length, pedeConfirmacao, aniversario },
      });
      res.json({ mensagens, pedeConfirmacao, aniversario });
    } catch (error) {
      responderErro(res, error, 'Erro ao salvar as mensagens do lembrete');
    }
  });

  return router;
}
