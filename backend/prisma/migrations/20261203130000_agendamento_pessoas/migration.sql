-- Reserva para mais de uma pessoa (casal/grupo): quantidade, agendamentos ligados ao principal e acompanhantes
ALTER TABLE "Agendamento" ADD COLUMN "quantidadePessoas" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Agendamento" ADD COLUMN "reservaPrincipalId" TEXT;
CREATE INDEX "Agendamento_reservaPrincipalId_idx" ON "Agendamento"("reservaPrincipalId");

CREATE TABLE "_AgendamentoAcompanhantes" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_AgendamentoAcompanhantes_AB_pkey" PRIMARY KEY ("A","B")
);
CREATE INDEX "_AgendamentoAcompanhantes_B_index" ON "_AgendamentoAcompanhantes"("B");
ALTER TABLE "_AgendamentoAcompanhantes" ADD CONSTRAINT "_AgendamentoAcompanhantes_A_fkey" FOREIGN KEY ("A") REFERENCES "Agendamento"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "_AgendamentoAcompanhantes" ADD CONSTRAINT "_AgendamentoAcompanhantes_B_fkey" FOREIGN KEY ("B") REFERENCES "Cliente"("id") ON DELETE CASCADE ON UPDATE CASCADE;
