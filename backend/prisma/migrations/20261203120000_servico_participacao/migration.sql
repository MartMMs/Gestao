-- Participação (individual/casal/grupo), sala opcional e visibilidade no totem
ALTER TABLE "Servico" ADD COLUMN "visivelNoTotem" BOOLEAN NOT NULL DEFAULT true;
-- Serviços que já existem continuam usando sala (o totem exigia sala de todos); os novos nascem sem sala
ALTER TABLE "Servico" ADD COLUMN "usaSala" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Servico" ALTER COLUMN "usaSala" SET DEFAULT false;
ALTER TABLE "Servico" ADD COLUMN "minPessoas" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Servico" ADD COLUMN "maxPessoas" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Servico" ADD COLUMN "profissionalPorPessoa" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Servico" ADD COLUMN "precoPorPessoa" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Servico" ADD COLUMN "pedirDadosAcompanhantes" BOOLEAN NOT NULL DEFAULT true;
