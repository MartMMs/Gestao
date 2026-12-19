-- Aparência da tela de login por empresa: só acrescenta colunas (padrão = visual limpo da Kore, sem imagem)
ALTER TABLE "ConfiguracaoEmpresa" ADD COLUMN "loginCapaModo" TEXT NOT NULL DEFAULT 'padrao_kore';
ALTER TABLE "ConfiguracaoEmpresa" ADD COLUMN "loginCapaUrl" TEXT;
ALTER TABLE "ConfiguracaoEmpresa" ADD COLUMN "loginTitulo" TEXT;
ALTER TABLE "ConfiguracaoEmpresa" ADD COLUMN "loginSubtitulo" TEXT;
ALTER TABLE "ConfiguracaoEmpresa" ADD COLUMN "logoUrl" TEXT;
