-- Modo Solo: profissional que trabalha sozinho. "Meu Horário" (7 dias com expediente e almoço) e almoço trocado por data.
-- Só acrescenta; modoSolo nasce desligado e nada muda para quem trabalha em equipe
ALTER TABLE "ConfiguracaoEmpresa" ADD COLUMN "modoSolo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ConfiguracaoEmpresa" ADD COLUMN "meuHorario" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "ConfiguracaoEmpresa" ADD COLUMN "almocosDoDia" JSONB NOT NULL DEFAULT '[]';
