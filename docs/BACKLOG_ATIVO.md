# Backlog Ativo Consolidado

Atualizado em: 04/12/2026 (fechamento da 1.1.0)
Objetivo: manter uma fonte única de pendências abertas.

## Sob demanda

Os dois itens abaixo ficam prontos para ligar quando houver um provedor contratado. Até lá o sistema funciona sem eles
(pagamento na recepção e nenhuma mensagem enviada).

- [ ] BLG-014 - Conectar um provedor real de pagamento do totem (sob demanda).
  - Responsável: Backend
  - Critério de aceite: provedor escolhido atende o contrato do adapter HTTP (`backend/services/gatewayPagamento.ts`): `POST {referencia, valor, descricao}` -> `{pixCopiaECola, pixQrCode?, cartaoOnlineDisponivel?}` e webhook assinado devolvendo a `referencia` (id aleatório gravado em `referenciaPagamento`, nunca o token da reserva). Pendente: cancelar a cobrança órfã quando o provedor oferecer. Pré-pronto e desligado por padrão (`PAYMENT_GATEWAY_URL` vazio = pagamento na recepção).

- [ ] BLG-015 - Conectar um provedor real de WhatsApp (sob demanda).
  - Responsável: Backend
  - Co-responsável: Produto/Supervisão (consentimento LGPD/opt-out)
  - Critério de aceite: provedor recebe `POST {telefone, mensagem}` (`backend/services/whatsapp.ts`); confirmação do totem e lembrete 24h entregues. Pré-pronto e desligado por padrão (`WHATSAPP_WEBHOOK_URL` vazio = só log com telefone mascarado). Definir formato do telefone (+55) e opt-out antes de ligar.
  - Parcial (18/11/2026): conexão por QR code (Baileys) só para lembretes, com limite de 40/dia, pausa de 30 a 90 s, checagem de número com WhatsApp e mensagens personalizadas com chaves (`backend/services/whatsappQr.ts`, `shared/mensagemLembrete.ts`). Falta: opt-out/consentimento do cliente (LGPD) e a API oficial.

## Encerrado na 1.1.0

Os demais itens deste arquivo foram concluídos ou retirados do backlog no fechamento da 1.1.0. O histórico completo
fica no git (versões anteriores deste arquivo) e nas notas em `docs/RELEASE_NOTES_1.1.0.md`.
