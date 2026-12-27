-- Multiempresa (Fase A). Só acrescenta: nenhum dado é apagado nem muda de valor.
-- 1) Empresa e SuperAdmin; a empresa "padrao" recebe tudo o que já existe (nome e segmento da configuração atual).
-- 2) empresaId em todas as tabelas de negócio, preenchido com a padrão pelo DEFAULT, e a chave estrangeira.
-- 3) Unicidades por empresa (nome de serviço, sala, habilidade, pergunta e turno repetem entre empresas).
-- 4) RLS fail-closed: com a role da aplicação (sem BYPASSRLS), sem app.empresa_id nada é lido nem gravado.
--    Superusuário e role com BYPASSRLS (migrações, Super Admin) passam por cima, como o Postgres define.

CREATE TABLE "Empresa" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "segmento" TEXT NOT NULL DEFAULT 'geral',
    "status" TEXT NOT NULL DEFAULT 'ativa',
    "trialAte" TIMESTAMP(3),
    "criadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "planoCodigo" TEXT NOT NULL DEFAULT 'scale',
    "planoNome" TEXT NOT NULL DEFAULT 'Scale',
    "limiteProfissionais" INTEGER NOT NULL DEFAULT 0,
    "profissionaisInclusos" INTEGER NOT NULL DEFAULT 1,
    "moduloAutoatendimento" BOOLEAN NOT NULL DEFAULT true,
    "moduloWhatsapp" BOOLEAN NOT NULL DEFAULT true,
    "moduloAnamnese" BOOLEAN NOT NULL DEFAULT true,
    "moduloRh" BOOLEAN NOT NULL DEFAULT true,
    "valorBaseCentavos" INTEGER NOT NULL DEFAULT 0,
    "valorPorProfissionalExtraCentavos" INTEGER NOT NULL DEFAULT 0,
    "valorModuloAutoatendimentoCentavos" INTEGER NOT NULL DEFAULT 0,
    "valorModuloWhatsappCentavos" INTEGER NOT NULL DEFAULT 0,
    "valorModuloAnamneseCentavos" INTEGER NOT NULL DEFAULT 0,
    "valorModuloRhCentavos" INTEGER NOT NULL DEFAULT 0,
    "descontoPercentual" INTEGER NOT NULL DEFAULT 0,
    "valorMensalCustomCentavos" INTEGER,

    CONSTRAINT "Empresa_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SuperAdmin" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "senhaHash" TEXT NOT NULL,
    "totpSecret" TEXT,
    "totpAtivo" BOOLEAN NOT NULL DEFAULT false,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SuperAdmin_pkey" PRIMARY KEY ("id")
);

INSERT INTO "Empresa" ("id", "nome", "slug", "segmento")
SELECT '00000000-0000-4000-8000-000000000001',
       COALESCE((SELECT "nomeEmpresa" FROM "ConfiguracaoEmpresa" WHERE "id" = 'default'), 'Empresa padrão'),
       'padrao',
       COALESCE((SELECT "segmento" FROM "ConfiguracaoEmpresa" WHERE "id" = 'default'), 'geral')
ON CONFLICT ("id") DO NOTHING;

ALTER TABLE "AcessoHistoricoCliente" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "Agendamento" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "Bloqueio" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "CampoFormulario" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "Cliente" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "Colaborador" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001'),
ADD COLUMN     "proprietario" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ConfiguracaoAutoatendimento" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "ConfiguracaoEmpresa" ADD COLUMN     "antecedenciaMinimaMinutos" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001'),
ADD COLUMN     "permitirPassarFechamento" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "EscalaOverride" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "FichaPreenchida" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "Habilidade" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "RegistroAuditoria" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "Sala" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "Servico" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "SolicitacaoTroca" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "Turno" ADD COLUMN     "empresaId" TEXT NOT NULL DEFAULT COALESCE(NULLIF(current_setting('app.empresa_id', true), ''), '00000000-0000-4000-8000-000000000001');

ALTER TABLE "Colaborador" ADD CONSTRAINT "Colaborador_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Habilidade" ADD CONSTRAINT "Habilidade_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Cliente" ADD CONSTRAINT "Cliente_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Servico" ADD CONSTRAINT "Servico_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Sala" ADD CONSTRAINT "Sala_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Agendamento" ADD CONSTRAINT "Agendamento_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Bloqueio" ADD CONSTRAINT "Bloqueio_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SolicitacaoTroca" ADD CONSTRAINT "SolicitacaoTroca_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Turno" ADD CONSTRAINT "Turno_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "EscalaOverride" ADD CONSTRAINT "EscalaOverride_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ConfiguracaoAutoatendimento" ADD CONSTRAINT "ConfiguracaoAutoatendimento_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ConfiguracaoEmpresa" ADD CONSTRAINT "ConfiguracaoEmpresa_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AcessoHistoricoCliente" ADD CONSTRAINT "AcessoHistoricoCliente_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RegistroAuditoria" ADD CONSTRAINT "RegistroAuditoria_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CampoFormulario" ADD CONSTRAINT "CampoFormulario_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FichaPreenchida" ADD CONSTRAINT "FichaPreenchida_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DROP INDEX "CampoFormulario_chave_key";

DROP INDEX "Habilidade_nomeNormalizado_key";

DROP INDEX "Sala_nome_key";

DROP INDEX "Servico_nome_key";

DROP INDEX "Turno_inicio_fim_key";

CREATE UNIQUE INDEX "Empresa_slug_key" ON "Empresa"("slug");

CREATE UNIQUE INDEX "SuperAdmin_email_key" ON "SuperAdmin"("email");

CREATE INDEX "AcessoHistoricoCliente_empresaId_idx" ON "AcessoHistoricoCliente"("empresaId");

CREATE INDEX "Agendamento_empresaId_idx" ON "Agendamento"("empresaId");

CREATE INDEX "Bloqueio_empresaId_idx" ON "Bloqueio"("empresaId");

CREATE INDEX "CampoFormulario_empresaId_idx" ON "CampoFormulario"("empresaId");

CREATE UNIQUE INDEX "CampoFormulario_empresaId_chave_key" ON "CampoFormulario"("empresaId", "chave");

CREATE INDEX "Cliente_empresaId_idx" ON "Cliente"("empresaId");

CREATE INDEX "Colaborador_empresaId_idx" ON "Colaborador"("empresaId");

CREATE UNIQUE INDEX "ConfiguracaoAutoatendimento_empresaId_key" ON "ConfiguracaoAutoatendimento"("empresaId");

CREATE UNIQUE INDEX "ConfiguracaoEmpresa_empresaId_key" ON "ConfiguracaoEmpresa"("empresaId");

CREATE INDEX "EscalaOverride_empresaId_idx" ON "EscalaOverride"("empresaId");

CREATE INDEX "FichaPreenchida_empresaId_idx" ON "FichaPreenchida"("empresaId");

CREATE INDEX "Habilidade_empresaId_idx" ON "Habilidade"("empresaId");

CREATE UNIQUE INDEX "Habilidade_empresaId_nomeNormalizado_key" ON "Habilidade"("empresaId", "nomeNormalizado");

CREATE INDEX "RegistroAuditoria_empresaId_idx" ON "RegistroAuditoria"("empresaId");

CREATE INDEX "Sala_empresaId_idx" ON "Sala"("empresaId");

CREATE UNIQUE INDEX "Sala_empresaId_nome_key" ON "Sala"("empresaId", "nome");

CREATE INDEX "Servico_empresaId_idx" ON "Servico"("empresaId");

CREATE UNIQUE INDEX "Servico_empresaId_nome_key" ON "Servico"("empresaId", "nome");

CREATE INDEX "SolicitacaoTroca_empresaId_idx" ON "SolicitacaoTroca"("empresaId");

CREATE INDEX "Turno_empresaId_idx" ON "Turno"("empresaId");

CREATE UNIQUE INDEX "Turno_empresaId_inicio_fim_key" ON "Turno"("empresaId", "inicio", "fim");

-- RLS fail-closed: a política compara com a empresa da transação (set_config local em comTenant)
ALTER TABLE "AcessoHistoricoCliente" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AcessoHistoricoCliente" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "AcessoHistoricoCliente"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "Agendamento" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Agendamento" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "Agendamento"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "Bloqueio" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Bloqueio" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "Bloqueio"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "CampoFormulario" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CampoFormulario" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "CampoFormulario"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "Cliente" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Cliente" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "Cliente"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "Colaborador" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Colaborador" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "Colaborador"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "ConfiguracaoAutoatendimento" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConfiguracaoAutoatendimento" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "ConfiguracaoAutoatendimento"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "ConfiguracaoEmpresa" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConfiguracaoEmpresa" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "ConfiguracaoEmpresa"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "EscalaOverride" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EscalaOverride" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "EscalaOverride"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "FichaPreenchida" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FichaPreenchida" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "FichaPreenchida"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "Habilidade" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Habilidade" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "Habilidade"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "RegistroAuditoria" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RegistroAuditoria" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "RegistroAuditoria"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "Sala" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Sala" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "Sala"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "Servico" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Servico" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "Servico"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "SolicitacaoTroca" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SolicitacaoTroca" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "SolicitacaoTroca"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

ALTER TABLE "Turno" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Turno" FORCE ROW LEVEL SECURITY;
CREATE POLICY "isolamento_empresa" ON "Turno"
  USING ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''))
  WITH CHECK ("empresaId" = NULLIF(current_setting('app.empresa_id', true), ''));

-- Role da aplicação (criada pelo setup da VPS; em dev pode não existir): acesso às tabelas, sem passar pelo RLS
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kore_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO kore_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO kore_app;
    REVOKE ALL ON "SuperAdmin" FROM kore_app;
  END IF;
END $$;
