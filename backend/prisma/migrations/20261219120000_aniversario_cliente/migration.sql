-- Aniversário do cliente: só acrescenta colunas (nenhum dado existente muda)
ALTER TABLE "Cliente" ADD COLUMN "dataNascimento" DATE;
ALTER TABLE "ConfiguracaoEmpresa" ADD COLUMN "aniversarioWhatsapp" BOOLEAN NOT NULL DEFAULT false;
