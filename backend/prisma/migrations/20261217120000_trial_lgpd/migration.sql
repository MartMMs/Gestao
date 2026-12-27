-- Auto-trial e LGPD: só acrescenta colunas anuláveis (nenhum dado existente muda)
ALTER TABLE "FichaPreenchida" ADD COLUMN "consentimentoAceitoEm" TIMESTAMP(3);
ALTER TABLE "FichaPreenchida" ADD COLUMN "consentimentoVersao" TEXT;
ALTER TABLE "Empresa" ADD COLUMN "termosAceitosEm" TIMESTAMP(3);
ALTER TABLE "Empresa" ADD COLUMN "termosVersao" TEXT;
ALTER TABLE "Empresa" ADD COLUMN "contatoWhatsapp" TEXT;
