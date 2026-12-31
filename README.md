# 🌿 Sistema de Gestão de Spa e Clínica
<img width="594" height="279" alt="image" src="https://github.com/user-attachments/assets/7b2bbc47-7ee5-4b87-9c73-cd6823de96ef" />

Sistema para spa e clínica cuidar de agenda, equipe, clientes, fichas e faturamento em um só lugar. O cliente marca
sozinho no totem, a recepção acompanha tudo em tempo real e a supervisão fecha o mês com os números prontos.

## Telas

Dados fictícios em todas as imagens.

| | |
| --- | --- |
| **Agenda da recepção:** todos os profissionais lado a lado, com arrastar para remarcar, confirmar chegada e dar baixa.<br>![Agenda do dia com três profissionais lado a lado e atendimentos coloridos por situação](docs/imagens/agenda.webp) | **Totem:** o cliente escolhe serviço, dia e horário livre, sem ajuda da recepção.<br>![Totem na etapa de dia e horário, com as vagas livres da manhã, tarde e noite](docs/imagens/totem-horarios.webp) |
| **Voucher:** código da reserva e orientações para apresentar na chegada.<br>![Voucher do totem com código da reserva, serviço, data e forma de pagamento](docs/imagens/totem-voucher.webp) | **Ficha de anamnese:** perguntas configuráveis e alerta clínico em destaque. A recepção não vê as respostas.<br>![Resumo da ficha de anamnese com alerta de alergia em destaque](docs/imagens/ficha.webp) |
| **Escala:** confere a CLT enquanto a escala é montada e avisa quando a semana passa do limite ou tem menos de duas folgas.<br>![Calendário de escalas com semana de 40 horas, dentro do limite de 42, e alerta de outro profissional com 48 horas e menos de duas folgas](docs/imagens/escala.webp) | **Relatório financeiro:** faturamento, comissões e faltas por profissional, com exportação para planilha.<br>![Relatório financeiro com faturamento, comissões e faltas por profissional](docs/imagens/relatorio.webp) |

## Quem usa o quê

- **Recepção:** agenda, clientes e chegada. Não vê fichas de saúde nem comissão.
- **Profissional:** a própria agenda, a própria escala e as fichas de quem vai atender.
- **Supervisão:** equipe, escala, serviços, relatórios, totem e configurações.
- **Cliente:** só o totem, em endereço separado, sem acesso ao painel da equipe.
- **Plataforma (`/master`):** cria e administra as empresas; os dados de cada uma ficam separados.

**Versao atual: 1.1.0.** Notas completas em [docs/RELEASE_NOTES_1.1.0.md](docs/RELEASE_NOTES_1.1.0.md)
(versao anterior: [1.1.0-beta.1](docs/RELEASE_NOTES_1.1.0-beta.1.md)).

## Novidades da 1.1.0

- **Acesso e seguranca:** login por usuario curto, sessao em cookie HttpOnly com CSRF, senha provisoria e documentos legais.
- **Anamnese e LGPD:** ficha com exigencia por empresa, formulario configuravel, recepcao as cegas e dados mascarados por papel.
- **Agenda:** visoes Dia/Semana/Mes, arrastar para remarcar, codigo `AG-XXXXXX`, "Sem baixa" e horario de funcionamento configuravel.
- **Concorrencia e tempo real:** travas por chave (inclusive bloqueios) com 409/503 e aviso `db_updated` com escopo.
- **Escala e RH:** regra de folgas 6x1/5x2, horario de trabalho no cadastro, Modulo RH e habilidades cadastradas.
- **Auditoria:** tela de acessos ao historico de clientes e historico de alteracoes.
- **Totem:** catalogo com `visivelNoTotem`, salas opcionais com capacidade, casal e grupo com acompanhantes,
  identificacao em 2 passos e aviso de ficha condicional no voucher.
- **Interface:** assinatura `by Kore` e microanimacoes.

> **Antes de subir esta versao:** faca backup do banco e rode `cd backend && npx prisma migrate deploy`
> (migrations de auditoria, comissao proporcional, troca de senha obrigatoria, consentimento do totem, usuario de acesso,
> horario padrao do colaborador `turnoPadrao` referencia de pagamento `referenciaPagamento`, horario de funcionamento da empresa, folga de dia inteiro 00:00-23:59, mensagens de lembrete do WhatsApp `mensagensLembrete` e confirmação/opt-out do WhatsApp `lembretePedeConfirmacao`, `naoReceberWhatsapp`, `clienteAvisouAusenciaEm`; habilidades cadastradas `20261121120000_habilidades`: tabela `Habilidade`, vinculos com colaboradores e servicos copiados das listas de texto antigas, que ficam intactas no banco, e `exigenciaHabilidades`, padrao `sempre`, igual ao comportamento anterior; dias especiais do horario de funcionamento `20261124170000_dias_especiais`: coluna `diasEspeciais`, lista vazia por padrao, sem mudar o horario atual; formulario de anamnese configuravel `20261126120000_formulario_anamnese`: tabelas `CampoFormulario` e `FichaPreenchida` e coluna `formularioVersao`, so acrescenta, as fichas antigas ficam como estao e no primeiro uso as perguntas nascem do modelo do segmento da empresa, as mesmas que o totem ja fazia; participacao e sala do servico `20261203120000_servico_participacao`: colunas `visivelNoTotem`, `usaSala`, `minPessoas`, `maxPessoas`, `profissionalPorPessoa`, `precoPorPessoa` e `pedirDadosAcompanhantes`, so acrescenta; servicos que ja existem ficam com `usaSala` ligado (mesmo comportamento de antes) e os novos nascem sem sala; reserva para mais de uma pessoa `20261203130000_agendamento_pessoas`: colunas `quantidadePessoas` e `reservaPrincipalId` em `Agendamento` e tabela `_AgendamentoAcompanhantes` (cadastro de quem vem junto), so acrescenta; anti-trote do autoatendimento `20261213120000_blindagem_autoatendimento`: colunas `bloqueadoAutoatendimento` (falso), `bloqueadoMotivo` e `bloqueadoEm` em `Cliente` e `limiteAgendamentosFuturos` (padrao 2, 0 desliga) em `ConfiguracaoAutoatendimento`, so acrescenta; Modo Solo `20261214120000_modo_solo`: colunas `modoSolo` (falso), `meuHorario` e `almocosDoDia` (listas vazias) em `ConfiguracaoEmpresa`, so acrescenta, nada muda ate alguem ligar o Modo Solo; multiempresa `20261215120000_multiempresa`: tabelas `Empresa` e `SuperAdmin`, empresa `padrao` com todos os dados atuais, `empresaId` em todas as tabelas de negocio, unicidades por empresa (nome de servico, sala, habilidade, pergunta e turno), `proprietario` em `Colaborador`, `antecedenciaMinimaMinutos` (0) e `permitirPassarFechamento` (falso) em `ConfiguracaoEmpresa`, e RLS com `FORCE` em todas elas: **a role de `DATABASE_URL` (dona das tabelas, migracoes, login e Super Admin) precisa ter `BYPASSRLS`** e a API das empresas usa `DATABASE_APP_URL` com uma role `NOSUPERUSER NOBYPASSRLS` (`kore_app`) com `SELECT/INSERT/UPDATE/DELETE` nas tabelas e sem acesso a `SuperAdmin`; o `setup-vps.sh` cria as duas roles (ou acrescenta a `kore_app` numa instalacao antiga) e defina tambem `JWT_MASTER_SECRET` (32+ caracteres, obrigatorio em producao); sessoes do WhatsApp passam a ficar em `backend/storage/whatsapp/<empresa>` (a empresa padrao continua usando a `.whatsapp-sessao` antiga, sem novo QR); nenhuma extensao nova do Postgres (a concorrencia da agenda continua nas travas `pg_advisory_xact_lock`); aparencia do login `20261216120000_login_aparencia`: colunas `loginCapaModo` (padrao `padrao_kore`), `loginCapaUrl`, `loginTitulo`, `loginSubtitulo` e `logoUrl` em `ConfiguracaoEmpresa`, so acrescenta; as imagens enviadas (JPG/PNG/WebP ate 2 MB, conferidas pelos bytes, SVG recusado) ficam em `backend/storage/uploads/empresas/<empresaId>/` (ou na pasta de `UPLOADS_PASTA`): inclua essa pasta no backup e de escrita para o usuario da API).
> **Teste gratis e LGPD `20261217120000_trial_lgpd`:** so acrescenta colunas anulaveis, sem default e sem mexer em dado existente: `consentimentoAceitoEm` e `consentimentoVersao` em `FichaPreenchida` (prova do consentimento da ficha do totem), `termosAceitosEm`, `termosVersao` e `contatoWhatsapp` em `Empresa` (aceite dos Termos pelo proprietario e WhatsApp de quem criou a conta pelo teste gratis). Novas rotas publicas: pagina `/kore` (host do painel) e `POST /api/publico/trial` (Turnstile + 3 contas/hora por IP). Proprietarios de empresas ja existentes veem, no 1o acesso, o pedido de aceite dos Termos. Detalhes em `docs/HISTORICO_ALTERACOES.md`.
> **Aniversario do cliente `20261219120000_aniversario_cliente`:** so acrescenta `dataNascimento` (anulavel) em `Cliente` e `aniversarioWhatsapp` (falso) em `ConfiguracaoEmpresa`; nada e enviado ate a empresa ligar "Mandar parabens" nas mensagens do WhatsApp. A supervisao agora cancela (e pode reativar) agendamentos pela agenda em vez de excluir; a rota `DELETE /api/agendamentos/:id` continua existindo. Opcional: `VITE_SENTRY_DSN` no build do front para receber erros da tela.
> **Totem segue a escala:** o totem passa a respeitar a folga do contrato (5x2: sabado e domingo; 6x1: domingo; feriados) e o horario de trabalho do cadastro, nao so o dia ajustado a mao. Antes de publicar, marque na Grade de Escalas os sabados, domingos e feriados em que cada pessoa trabalha; sem isso o totem nao a oferece nesses dias. Sem migration.

> **Anti-trote (opcional):** para o desafio anti-robo do totem defina `TURNSTILE_SECRET_KEY` e `TURNSTILE_SITE_KEY` (Cloudflare Turnstile) e libere
> `https://challenges.cloudflare.com` em `script-src` e `frame-src` da CSP do `agendar.` (ja no `docs/nginx-https.conf.example`). Sem as chaves o
> totem funciona como antes (em producao o servidor avisa no log). O teto de 2 agendamentos futuros por telefone vale logo apos a migration:
> ajuste em "Totem & Autoatendimento" (0 = sem limite). Totem fisico na recepcao: aumente `TOTEM_MAX_CONFIRMACOES_POR_TELEFONE` se precisar.
> Veja os detalhes completos em [docs/ATUALIZACAO_ANAMNESE_ACESSO_SEGURANCA.md](docs/ATUALIZACAO_ANAMNESE_ACESSO_SEGURANCA.md).

## Guias detalhados

Para detalhes tecnicos completos de cada camada:

- Frontend: [frontend/README.md](frontend/README.md)
- Backend: [backend/README.md](backend/README.md)

## Estrutura atual

O projeto esta separado em frontend e backend dedicados.

- Frontend: `frontend/` (React + Vite)
- Backend: `backend/` (Express + Prisma + Socket.IO)
- Banco: `backend/prisma/schema.prisma`
- Regras compartilhadas (agenda, feriados, validacao de CPF/telefone, mascara de logs): `shared/`
- Orquestracao: raiz com scripts e automacoes em `scripts/`

## Primeiro uso

```bash
npm install
cp .env.example .env                 # preencha DATABASE_URL e JWT_SECRET (openssl rand -hex 32)
npm --prefix backend run prisma:deploy
npm --prefix backend run criar-usuario -- --usuario seu.usuario --nome "Seu Nome" --papel admin   # ou --email voce@empresa.com
```

O ultimo comando cria o primeiro administrador e pede a senha no terminal (sem eco e fora do historico
do shell). Use `--gerar-senha` para receber uma senha forte gerada uma unica vez. Uma conta existente so e
alterada com `--sobrescrever`.
Nao existem mais logins fixos no codigo: todo acesso exige usuario cadastrado com senha.
Novos colaboradores recebem uma senha provisoria aleatoria, exibida ao supervisor no cadastro.

## Como rodar hoje

```bash
npm run dev
```

Para subir frontend + backend juntos:

```bash
npm run dev:all
```

Para rodar apenas backend:

```bash
npm --prefix backend run dev
```

## Variaveis de ambiente

Veja `.env.example`. Principais:

- `DATABASE_URL`
- `JWT_SECRET` (obrigatoria, minimo 32 caracteres; o servidor nao sobe sem ela)
- `PORT` (padrao 3333)
- `CORS_ORIGINS` opcional (origens aceitas, separadas por virgula)
- `TRUST_PROXY` opcional (atras de nginx/proxy reverso)
- `PAYMENT_WEBHOOK_SECRET` (segredo HMAC do gateway; sem ele, pagamentos online ficam "aguardando pagamento")
- `PAYMENT_GATEWAY_URL` / `PAYMENT_GATEWAY_TOKEN` opcionais: adapter HTTP do gateway (vazio = pagamento na recepcao)
- `WHATSAPP_WEBHOOK_URL` / `WHATSAPP_WEBHOOK_TOKEN` opcionais: envio por WhatsApp (vazio = so log com telefone mascarado).
  Em producao as URLs precisam ser `https://` e o token e obrigatorio quando a URL existe
- `TURNSTILE_SECRET_KEY` / `TURNSTILE_SITE_KEY` opcionais: Cloudflare Turnstile na confirmacao do totem (vazias = desligado). A chave do site chega ao front por `GET /api/autoatendimento/config`, sem rebuild
- `CONTATO_PRIVACIDADE_EMAIL` opcional: e-mail do encarregado (DPO) da plataforma nos Termos, na Politica de Privacidade e na pagina `/kore` (vazio = `privacidade@kore.app.br`)
- `TRIAL_MAX_POR_IP_HORA` (padrao 3): contas de teste gratis criadas por IP por hora em `POST /api/publico/trial`; o Turnstile do totem (`TURNSTILE_*`) vale tambem aqui
- `TRIAL_MAX_POR_DIA` (padrao 50): contas de teste gratis por dia somando todos os IPs
- `VITE_KORE_LANDING_URL` opcional: endereco da pagina `/kore` para o selo "by Kore" do link de agendamento (no host `agendar.` o `/kore` relativo seria lido como empresa; ex.: `https://painel.suaempresa.com/kore`)
- `TOTEM_MAX_CONFIRMACOES_POR_TELEFONE` (padrao 3 a cada 10 min) e `TOTEM_MAX_RESERVAS_POR_IP` (padrao 5 a cada 10 min): limites do totem no Redis, com `429` e `Retry-After`. Sem Redis, contam na memoria da instancia (aviso no log)
- `LIMPEZA_AGENDAMENTOS_DIAS` (padrao 30): agendamentos nunca concluidos apos esse prazo viram "no_show"; 0 desativa
- `E2E_PASSWORD` / `SEED_PASSWORD` (senhas dos usuarios de teste e de demonstracao)
- `VITE_API_URL` / `VITE_SOCKET_URL` opcionais (aplicadas no build do frontend)
- `VITE_AUTOATENDIMENTO_HOST` opcional: host(s) do totem, separados por virgula (vazio = qualquer host que comece com `autoatendimento.`)
- `VITE_TV_HOST` opcional: host(s) do painel de TV, separados por virgula (vazio = qualquer host que comece com `tv.`); nele o portal abre direto na TV
- `VITE_ATALHO_CAMINHOS=1` opcional: `/totem` e `/painel` abrem pelo caminho no build de producao (teste pelo IP). Fica na mesma origem do portal, sem isolamento de sessao; em producao use os subdominios. No `npm run dev` os caminhos sempre funcionam
- `VITE_AUTOATENDIMENTO_URL`: endereco do totem usado pelo botao da tela de login (sem ela, o totem abre dentro do portal, sem isolamento)

## Migrations do banco

Os comandos do Prisma rodam dentro de `backend/` (e onde fica `prisma/schema.prisma`):

```bash
cd backend && npx prisma migrate deploy
```

## Cabecalhos do servidor do frontend (producao)

A CSP e os cabecalhos de seguranca ficam so no nginx ([docs/nginx-https.conf.example](docs/nginx-https.conf.example) e os
trechos em [docs/nginx/](docs/nginx/)); o build nao leva `<meta>` de CSP. A CSP comeca em `Report-Only` nos dois sites:
depois de uma semana sem avisos no console, troque para `Content-Security-Policy`.

## Producao: HTTPS e isolamento do totem

O TLS fica no nginx; o Node escuta so em `127.0.0.1:3333` (padrao; dentro de container Docker/Podman usa
`0.0.0.0`, e `HOST` no `.env` vale sobre os dois). Modelo pronto em
[docs/nginx-https.conf.example](docs/nginx-https.conf.example): dois sites com o mesmo build, cada um falando com a API
no proprio endereco (`/api`):

- `agendar.suaempresa.com` (clientes): so o totem e `/api/autoatendimento/*`. `/login`, `/rh`, `/admin`, o resto da
  `/api` e `/health` respondem **404** (nunca 403 nem redirecionamento).
- `painel.suaempresa.com` e `tv.suaempresa.com` (equipe): API inteira. Bloco pronto (comentado) para restringir por IP
  ou Cloudflare Access.

1. Copie os trechos comuns: `sudo cp docs/nginx/gestao-*.conf /etc/nginx/snippets/`.
   DNS dos tres hosts para o servidor; certificado: `sudo certbot certonly --nginx -d agendar.suaempresa.com -d painel.suaempresa.com -d tv.suaempresa.com`.
2. `.env` do backend: `NODE_ENV=production`, `TRUST_PROXY=1`, `REDIS_URL`,
   `CORS_ORIGINS=https://agendar.suaempresa.com,https://painel.suaempresa.com,https://tv.suaempresa.com`.
3. `.env` do build: `VITE_API_URL=/api`, `VITE_SOCKET_URL=/`, `VITE_AUTOATENDIMENTO_HOST=agendar.suaempresa.com`,
   `VITE_TV_HOST=tv.suaempresa.com`, `VITE_AUTOATENDIMENTO_URL=https://agendar.suaempresa.com`.
4. Deploy: `SERVICO_API=gestao-api ./scripts/deploy-producao.sh` (`SERVICO_API` obrigatoria e `sudo` sem senha
   para o `systemctl`). Ordem: le o `.env` sem executa-lo, `pg_dump` conferido em `./backups` (senha fora da linha
   de comando), `npm ci` e build numa copia isolada (`.deploy-*`, a API segue no ar), so entao para a API, roda
   `prisma migrate deploy`, troca `node_modules` e `frontend/dist` (a versao anterior fica em `*.anterior`), sobe e
   espera o `/health` responder com o commit novo (`{"status":"ok","versao":"<commit>"}`). Se falhar, o script diz
   a etapa, se a migration pode ter rodado e o roteiro de volta (commit anterior, `.anterior` e restauracao do backup).
   Arquivos de controle (fora do git): `.versao-publicada` (ultimo commit publicado com sucesso), `.deploy-pendente`
   (deploy trocou arquivos e nao confirmou o `/health`: bloqueia o proximo ate alguem conferir a API e apagar) e
   `backend/.versao` (versao mostrada no `/health`; `APP_VERSAO` no ambiente da API tem prioridade).
5. `sudo nginx -t && sudo systemctl reload nginx`; o certbot renova sozinho (`sudo certbot renew --dry-run`).

Teste local dos dois fluxos: `npm run dev:all` e abra `http://autoatendimento.localhost:3000` (so o totem; qualquer
caminho, inclusive `/login`, abre o inicio do totem) e `http://localhost:3000` (portal). Em DEV `/totem` tambem abre o totem.
Use subdominio, nao caminho (`painel.x.com/agendar`): so outra origem isola a sessao da equipe.

## Subir na VPS 24/7 (Cloudflare Tunnel)

Independe do seu PC. Nenhuma porta web fica aberta na VPS: o `cloudflared` entrega o trafego ao nginx em `127.0.0.1:80`.

1. Contrate uma VPS **Ubuntu 24.04 LTS** (amd64 ou arm64) com acesso root por SSH.
2. No **Cloudflare Zero Trust** (Networks > Tunnels), crie um tunel e publique `painel.SEUDOMINIO` e `agendar.SEUDOMINIO`
   para `http://127.0.0.1:80`. Guarde o token do tunel.
3. Na VPS, como root:
   ```bash
   curl -fsSLO https://raw.githubusercontent.com/<voce>/<repo>/master/scripts/setup-vps.sh   # ou copie o arquivo
   DOMINIO=suaempresa.com.br REPO_URL=https://github.com/<voce>/<repo>.git CLOUDFLARE_TUNNEL_TOKEN=<token> bash setup-vps.sh
   ```
   O script e idempotente: instala Node 22, PostgreSQL (`kore_prod`, senha gerada na hora), Redis, nginx e `cloudflared`,
   cria o `.env` (segredos com `openssl rand -hex 32`, sem sobrescrever um existente), aplica migrations, gera o build,
   sobe o servico `kore-api` e confere `/health` (200) e o isolamento do `agendar.` (`/api/clientes` 404).

Arquivos: `docs/systemd/kore-api.service.example`, `docs/nginx-vps-tunnel.conf.example`. Backup diario:
`scripts/backup-postgres.sh` (banco em gzip + imagens de `UPLOADS_PASTA`, 14 dias, `RCLONE_REMOTE` no `.env`, opcional, para R2; o `setup-vps.sh` agenda às 03:15 no crontab do `kore`). Atualizacoes:
`SERVICO_API=kore-api ./scripts/deploy-producao.sh`.

### Multiempresa: deploy e Super Admin

1. `sudo ./scripts/setup-vps.sh` cria `kore_migrator` (dona, `BYPASSRLS`) e `kore_app` (`NOBYPASSRLS`), grava `DATABASE_URL`, `DATABASE_APP_URL` e `JWT_MASTER_SECRET` no `.env`, roda as migrations e da as permissoes da `kore_app`.
2. Crie o Super Admin (na raiz, com o `.env` do servidor): `npx tsx scripts/criar-super-admin.ts --email voce@dominio --nome "Seu Nome" --totp`. A senha e pedida no terminal (ou `SUPER_ADMIN_SENHA`); `--totp` mostra a URL `otpauth://` para o app autenticador.
3. Painel em `https://painel.<dominio>/master` (proteja com Cloudflare Access). La voce cria empresas (plano, modulos, usuario primario com senha provisoria mostrada uma vez), suspende/reativa e redefine a senha do proprietario.
4. Cada empresa agenda em `https://agendar.<dominio>/<slug>`; sem slug, vale a empresa `padrao`. `WHATSAPP_SUPORTE` (DDI+numero) liga o botao de upgrade do "Meu Plano & Uso".
5. Instalacao que ja existia: rode o `setup-vps.sh` de novo antes do deploy (acrescenta `DATABASE_APP_URL` e `JWT_MASTER_SECRET` ao `.env`; o `deploy-producao.sh` para antes de mexer em qualquer coisa se faltar um deles). Depois, no `/master`, abra a empresa padrao em *Usuarios* e marque quem e o **proprietario** (a lista mostra "sem proprietario" ate la): sem isso a conta do dono nao fica protegida nem ve o aceite dos Termos.

Em producao a API **nao sobe** sem `DATABASE_APP_URL` ou se a role dela ignorar o RLS (superusuario ou `BYPASSRLS`), e o `/master` so aceita login com a verificacao em duas etapas (`--totp`). O acesso de suporte ("Entrar no painel") fica no historico da empresa com o e-mail do Super Admin, nao aceita os Termos e nao troca a senha de ninguem.

## Apresentacao pelo Cloudflare Tunnel (sistema rodando no seu PC)

Publica `painel.<dominio>` (equipe) e `agendar.<dominio>` (so o totem, mesmo bloqueio 404 do nginx) sem servidor e sem
abrir porta. A raiz do dominio (ex.: portfolio) nao muda. O dominio precisa estar com o DNS na Cloudflare.
A API sobe em modo producao (sem watch) e **so num banco de demonstracao**: o script recusa o banco do `.env` e exige
`demo` no nome. O build sobrescreve o `frontend/dist` do PC.

Uma vez: Redis local ligado, `cloudflared` instalado, tunel criado (credencial em `~/.cloudflared/<id>.json`) com os
CNAMEs `painel` e `agendar` apontando para `<id>.cfargotunnel.com`, e o banco de demonstracao preparado:

```bash
createdb gestao_demo
DATABASE_URL=postgresql://usuario:senha@localhost:5432/gestao_demo npm --prefix backend run prisma:deploy
DATABASE_URL=postgresql://usuario:senha@localhost:5432/gestao_demo npm --prefix backend run seed
```

A cada apresentacao (Ctrl+C encerra so o que o script subiu):
`DOMINIO=<dominio> DATABASE_URL_DEMO=postgresql://usuario:senha@localhost:5432/gestao_demo ./scripts/apresentacao.sh`.
Com mais de um tunel em `~/.cloudflared`, informe `TUNEL=<id>`. O tunel so abre depois do `/health` da API responder.
A API publicada so responde no proprio PC (de fora, so pelo tunel), e se um dos programas cair o script encerra todos. Para deixar em segundo plano,
voltando sozinho apos queda, e para o backup diario do PC, veja [docs/GUIA_COMANDOS_CLOUDFLARE.md](docs/GUIA_COMANDOS_CLOUDFLARE.md).

## Pagamentos do autoatendimento

O botao "exigir pagamento" do painel do totem so passa a cobrar online quando ha um gateway conectado
(`PAYMENT_WEBHOOK_SECRET` configurado). Sem gateway, a reserva e confirmada com pagamento na recepcao e o painel avisa.
O codigo Pix exibido ao cliente vem do gateway (campo `pixCopiaECola` da reserva); o totem nunca monta um codigo
proprio, e o pagamento por cartao so aparece quando o gateway o oferecer (`cartaoOnlineDisponivel`).

O totem nunca marca um agendamento como pago sozinho. Com pagamento online ativo, o agendamento
fica `aguardando_pagamento` ate o gateway chamar `POST /api/autoatendimento/webhook-pagamento`
com os cabecalhos `x-webhook-timestamp` (segundos) e `x-webhook-signature` (HMAC-SHA256 de `timestamp.corpo` com
`PAYMENT_WEBHOOK_SECRET`). Chamadas com mais de 5 minutos ou com valor menor que o cobrado sao recusadas. Um pagamento que chega depois de a
reserva expirar marca o agendamento como `pago_apos_expirar` e avisa a equipe, para devolucao ou remarcacao.

## Integracoes (pagamento e WhatsApp)

Nenhum SDK de terceiro: os dois pontos de extensao sao adapters HTTP genericos, desligados enquanto a URL estiver vazia.
Para ligar um provedor real, aponte a URL para ele ou para um servico intermediario seu que traduza o contrato.

**Gateway de pagamento** (`backend/services/gatewayPagamento.ts`), ativo com `PAYMENT_GATEWAY_URL` e `PAYMENT_WEBHOOK_SECRET`:

- `POST PAYMENT_GATEWAY_URL` com `Authorization: Bearer PAYMENT_GATEWAY_TOKEN` e corpo `{ referencia, valor, descricao }`;
  resposta `{ pixCopiaECola, pixQrCode?, cartaoOnlineDisponivel? }` (8 s de limite).
- `referencia` e um id aleatorio da cobranca (gravado em `referenciaPagamento`); nunca o token da reserva do totem, que e credencial.
  O webhook devolve a mesma `referencia` (ou `agendamentoId`; se vierem os dois, precisam ser do mesmo agendamento).
- Gateway fora do ar: a reserva e liberada na hora e o totem recebe 503 ("tente de novo").

**WhatsApp** (`backend/services/whatsapp.ts`), ativo com `WHATSAPP_WEBHOOK_URL`:

- `POST WHATSAPP_WEBHOOK_URL` com `Authorization: Bearer WHATSAPP_WEBHOOK_TOKEN` e corpo `{ telefone, mensagem }`.
- Confirmacao da reserva do totem e lembrete 24 h antes (job a cada 10 min, ate 200 por rodada, uma rodada por vez;
  cada agendamento recebe no maximo um lembrete, marcado no Redis).
- As mensagens levam so o primeiro nome, dia, hora e o codigo da reserva: nada de servico, profissional ou sala.
- Antes de ligar: definir o formato do telefone que o provedor exige (ex.: `+55`) e o consentimento/opt-out (LGPD).

**WhatsApp por QR code** (`backend/services/whatsappQr.ts`), so para os lembretes de 24 h:

- Admin > aba **Totem, Autoatendimento & WhatsApp** > "Gerar QR code" e ler no celular (Aparelhos conectados). Conectado, tem prioridade sobre o webhook nos lembretes; a confirmacao do totem continua pelo webhook/log.
- Nao e a API oficial (usa o WhatsApp Web, biblioteca Baileys): para nao bloquear o numero, no maximo 40 lembretes por dia, pausa de 30 a 90 s entre eles e so para numeros que tem WhatsApp. Serve para publico pequeno; para volume maior, trocar pela API oficial (outro `WhatsappProvider`).
- Mensagens do lembrete: na mesma aba, a casa escreve uma ou mais frases com chaves (`{nome}`, `{data}`, `{horario}`, `{dia da semana}`, `{numero da reserva}`, `{nome da empresa}`, `{telefone da empresa}`, `{endereco}`; lista em `shared/mensagemLembrete.ts`). Varias = sorteia uma por envio; nenhuma = mensagem padrao. Vale para o webhook tambem.
- Opt-out (LGPD): "Não quer receber lembretes no WhatsApp" no cadastro do cliente (recepção ou supervisão); quem marcou fica fora dos lembretes.
- "Pedir confirmação (Sim ou Não)": o lembrete pelo QR code é seguido de uma enquete de 1 clique ("Sim, confirmo" / "Não poderei ir"); digitar 1 ou 2 também vale. Botões clicáveis não são usados: pelo WhatsApp não oficial eles não chegam de forma confiável (iPhone). O voto é lido com a chave da enquete guardada no Redis no envio (o Baileys 6.7.23 não decodifica votos sozinho); contas "@lid" sem número são reconhecidas pelo mapa @lid → número gravado no envio. Logs `[WhatsApp Webhook]` mostram cada resposta recebida (telefone mascarado). Resposta 1: o cliente recebe uma confirmação e a agenda não muda. Resposta 2: o agendamento mostra "Cliente não pode comparecer" e chega um aviso (socket `cliente_ausente`) só para recepção, supervisão e o profissional do atendimento, nunca para o admin. Outras mensagens não recebem resposta automática.
- A sessao fica em `backend/storage/whatsapp/<empresa>` (ou `<WHATSAPP_QR_PASTA>/<empresa>`; a da instalacao antiga e aproveitada, sem novo QR), fora do git: quem tem essa pasta fala pelo numero. Rode uma instancia so da API com o QR conectado. Ao reiniciar, reconecta sozinho.

## Validacao rapida

```bash
npm run lint        # TypeScript estrito no frontend, backend e shared
npm run build
npm run test:unit   # Vitest + testes dos scripts (node --test scripts/*.test.mjs)
```

Checklist de lancamento de uma URL publicada (HTTPS, certificado, cabecalhos, metatags, PageSpeed) e lista do que
testar a mao:

```bash
npm run check:site -- https://app.suaempresa.com            # PSI_API_KEY=... opcional
npm run check:site -- https://homologacao.suaempresa.com --sem-psi   # nao envia a URL ao PageSpeed do Google
```

Testes E2E (precisam do banco e de `E2E_PASSWORD` no `.env`):

```bash
npm --prefix backend run seed:ci   # cria admin@serenidade.com, helena e ana com a senha E2E_PASSWORD
npm run test:e2e
```

Na 1.1.0 a suite passou com 354 testes unitarios (+2 de scripts) e 199/199 testes E2E (Playwright + Postgres 16, banco recriado do zero).

## Execucao pelos scripts

```bash
./scripts/gestao-control.sh menu     # menu: Iniciar, Parar, Status
./scripts/gestao-control.sh start
./scripts/gestao-control.sh stop
./scripts/gestao-control.sh status
```

Atalhos locais (`Gestao-*.desktop`, tasks do VS Code) podem ser criados por cada um e ficam fora do repositorio (`.gitignore`).

## Fluxos criticos para teste manual

- Criar agendamento clicando na grade
- Editar agendamento normal
- Editar agendamento concluido (servicos)
- Criar bloqueio com realocacao
- Abrir e filtrar Proximos Agendamentos
- Testar agenda da recepcao em desktop e mobile

## Estado do projeto

- Pendencias de consolidacao:
   - conectar provedores reais de pagamento e WhatsApp (pontos de extensao prontos e desligados por padrao; ver BLG-014/015)

## Documentacao relacionada

- `docs/ATUALIZACAO_ANAMNESE_ACESSO_SEGURANCA.md` - documentacao detalhada da atualizacao de usuario de acesso, ficha de anamnese, LGPD operacional e seguranca
- `docs/RELEASE_NOTES_1.1.0.md` - notas da versao atual
- `docs/RELEASE_NOTES_1.1.0-beta.1.md` - notas da versao anterior
- `docs/BACKLOG_ATIVO.md` - pendencias em aberto
- `docs/arquivo/` - planos e checklists de fases anteriores (historico; nao refletem a estrutura atual)
