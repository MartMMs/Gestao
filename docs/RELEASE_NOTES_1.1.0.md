# Release Notes

## Versao 1.1.0
- Tag: v1.1.0
- Tipo: versao oficial (sai da 1.1.0-beta.1)
- Base de comparacao: v1.1.0-beta.1 (b1d9818)
- Escopo: tudo o que entrou depois da beta: acesso e seguranca, anamnese/LGPD, agenda, concorrencia, escala, auditoria
  e o novo catalogo do totem (participacao, salas opcionais, casal/grupo, identificacao em 2 passos).

> **Antes de subir:** faca backup do banco e rode `cd backend && npx prisma migrate deploy`. A lista completa das
> migrations desta versao esta no README ("Antes de subir esta versao"). Todas so acrescentam colunas ou tabelas.

### Acesso e seguranca
1. **Login por usuario curto.** Colaboradores e gestores entram com um identificador (`joao.silva`) alem do e-mail
   opcional; unicidade sem diferenciar maiusculas e a mesma cota de tentativas de login.
2. **Sessao em cookie HttpOnly + CSRF.** O token nao fica ao alcance do JavaScript; toda escrita exige
   `X-Requested-With`; logout e inatividade revogam a sessao no servidor. Senha provisoria com troca obrigatoria.
3. **Documentos legais** (Termos de Uso e Politica de Privacidade) no login, no rodape do portal e no totem.

### Anamnese e LGPD
1. **Ficha de anamnese** com exigencia opcional por empresa (`exigirAnamnese`).
2. **Formulario configuravel** (Sim/Nao, escolha, multipla escolha, texto), visivel no totem, na equipe ou em ambos,
   com obrigatorio, dado sensivel e alerta por resposta. Cada ficha guarda uma copia das perguntas.
3. **Ficha nova em todo lugar:** cadastro, reserva e "Atualizar ficha" usam as mesmas perguntas, gravadas na mesma
   transacao do cadastro ou da reserva.
4. **Recepcao as cegas:** a recepcao preenche a ficha no balcao sem ver nem apagar o historico clinico.
5. **Telefone e CPF mascarados por papel**, comissao so para supervisao, consentimento versionado no totem.

### Agenda
1. **Visoes Dia, Semana e Mes**; arrastar o card remarca profissional e horario (com a versao do registro).
2. **Codigo de reserva `AG-XXXXXX`** em todo agendamento, com busca por Enter na Agenda da Recepcao.
3. **Lista "Sem baixa"** dos atendimentos vencidos sem conclusao nem falta.
4. **Horario de funcionamento configuravel**, com dias especiais (data fechada ou horario proprio).
5. **Agenda da casa na recepcao** (ve todos, realoca, muda status; nao exclui nem cria bloqueio).

### Concorrencia e tempo real
1. **Travas por chave** em agenda, totem, escala, trocas de turno, clientes e **bloqueios**: dois pedidos para o
   mesmo horario, um grava e o outro recebe 409; espera longa vira 503. Bloqueio confere e grava na mesma transacao
   da trava da agenda.
2. **Escopo do aviso de bloqueio em tempo real:** `db_updated` informa o que mudou (inclusive bloqueios) e cada tela
   recarrega so essas listas; conexoes sem login (totem/TV) recebem so um aviso vazio.

### Escala e RH
1. **Regra de folgas:** no 6x1, uma folga comum por semana (seg-dom); no 5x2, folgas em quaisquer dias. Feriados e
   ausencias do RH nao contam. A Grade avisa antes de gravar.
2. **Horario de trabalho no cadastro** (`turnoPadrao`), com prioridade do ajuste do dia.
3. **Modulo RH:** Grade de Escalas, Espelho de Ponto & Banco de Horas, Ferias & Afastamentos e conferencia CLT.
4. **Habilidades cadastradas** e a chave "Exigir habilidades" (sempre, so no totem ou desligado).

### Auditoria
1. **Tela de auditoria de acessos:** quem abriu o historico de qual cliente, IP e quando (Relatorios).
2. **Historico de alteracoes** de preco, comissao, cobranca do totem e anamnese para o administrador.

### Totem de autoatendimento
1. **Catalogo por participacao:** servicos individuais, de casal (2 pessoas) ou de grupo (minimo e maximo), com
   preco por pessoa opcional e um profissional por pessoa opcional (um atendimento por profissional, valor dividido).
2. **`visivelNoTotem`:** o servico some do totem (catalogo, disponibilidade e reserva) e continua na agenda da equipe.
3. **Salas opcionais com capacidade:** so servicos com "Usa sala" ocupam sala; `Sala.capacidade` define quantas
   pessoas cabem ao mesmo tempo.
4. **Acompanhantes com nome e CPF:** CPF ja cadastrado e vinculado; novo vira cadastro. O CPF nunca volta para a tela.
5. **Identificacao em 2 passos:** o cliente digita CPF ou telefone; `POST /autoatendimento/identificar` responde so
   `{ encontrado }` (limite de 10 consultas por dispositivo a cada 10 minutos). Quem ja tem cadastro ve "Bem-vindo de
   volta!" e nao preenche nada; o voucher mostra "Cadastro ja existente", sem nome nem telefone. Dois cadastros com o
   mesmo telefone contam como nao encontrado. Com o limite atingido, a tela segue para o formulario completo.
6. **Aviso de ficha no voucher** so quando a empresa exige anamnese e alguem da reserva nao respondeu no totem.
7. **Correcoes:** duracao com o preparo, sinal acompanha o percentual, tempo real da trava no botao,
   `/disponibilidade` recusa com o totem desligado, textos neutros.

### Interface
1. **Assinatura `by Kore`** discreta no login, no totem e no rodape do portal.
2. **Microanimacoes** (150-200 ms): clique nos botoes do totem e abertura de janelas, desligadas com movimento reduzido.

### Integracoes (sob demanda)
Pagamento online e WhatsApp continuam como adapters HTTP genericos, desligados por padrao (ver README, "Integracoes").

### Testes
Veja o resumo da validacao desta versao no README ("Validacao rapida").
