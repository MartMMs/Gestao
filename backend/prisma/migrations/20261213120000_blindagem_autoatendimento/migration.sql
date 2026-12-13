-- Anti-trote do autoatendimento: bloqueio silencioso por cliente (vale pelo telefone) e teto de agendamentos futuros por telefone
ALTER TABLE "Cliente" ADD COLUMN "bloqueadoAutoatendimento" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Cliente" ADD COLUMN "bloqueadoMotivo" TEXT;
ALTER TABLE "Cliente" ADD COLUMN "bloqueadoEm" TIMESTAMP(3);
ALTER TABLE "ConfiguracaoAutoatendimento" ADD COLUMN "limiteAgendamentosFuturos" INTEGER NOT NULL DEFAULT 2;
