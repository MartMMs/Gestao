# Histórico de alterações

## 30/12/2026 — Nova jornada, cadastro com nascimento e registro da ficha

- **Escala (EC 141/2026):** o limite da semana passa a seguir a data: 44h até 15/12/2026, 42h até 15/12/2027 e 40h depois. Desde 16/12/2026, semana com mais de 5 dias de trabalho gera alerta de "menos de 2 folgas", e "Propor folgas na grade" sugere a segunda. A sugestão só usa dias de hoje em diante, porque o servidor não altera dia que já passou.
- **6x1:** aceita duas folgas por semana (antes recusava a segunda) e recusa a terceira. Quem já está cadastrado como 6x1 continua assim e passa a mostrar o alerta.
- **Cadastro novo:** começa em 5x2, com folga no sábado e no domingo, e os "Dias de trabalho" já vêm de segunda a sexta. Para atender no sábado, troque a folga na Grade de Escalas.
- **Totem segue a escala inteira:** não oferece mais horário de quem está de folga pelo contrato (sábado e domingo no 5x2, domingo no 6x1, feriado) nem fora do horário de trabalho do cadastro. Antes só respeitava o dia mudado à mão. **Antes de publicar, confira a Grade de Escalas de quem atende no fim de semana e em feriado: sem um dia marcado como trabalho, o totem não oferece essa pessoa.** A agenda da equipe continua aceitando e avisa. No modo solo, valem o horário de funcionamento e os bloqueios.
- **Contrato antigo de 44h:** dá para editar o resto do cadastro sem mexer na carga; a tela avisa que está acima do limite.
- **RH:** a tela não diz mais "dentro da CLT". Diz o que foi conferido e que isso não substitui contador, advogado ou convenção coletiva.
- **Clientes:** o cadastro com data de nascimento era recusado com "Data de nascimento inválida". Corrigido.
- **Ficha de saúde:** cada abertura fica registrada em "Acessos ao histórico e à ficha de clientes", como a Política de Privacidade promete. Conta uma vez por abertura, mesmo com a agenda mudando ao fundo. A agenda e a lista de clientes, que mostram observações, entram uma vez por dia para cada pessoa.
- **Pacotes:** `axios`, `effect` e `deepmerge-ts` atualizados (`npm audit --omit=dev` sem pendências). Os dois últimos ficam em `overrides` do `package.json` até o Prisma 6 trazer a correção.
- **Página `/kore`:** saíram as promessas que o sistema não cumpria (verificação anti-robô, bloqueio automático de faltosos, "usa tudo", "sem letra miúda" e comissões só no Pro).

## 27/12/2026 — Publicação e backup deste PC

- **`scripts/apresentacao.sh`:** a API publicada só aceita conexão deste PC (antes respondia pela rede local, sem HTTPS). Se a API, a tela ou o túnel cair, o script encerra os outros com erro, para o systemd subir tudo de novo.
- **Backup:** banco e imagens todo dia às 03:15 neste PC, com 14 dias guardados (ver `docs/GUIA_COMANDOS_CLOUDFLARE.md`).

## 26/12/2026 — Ajustes de UI/UX (acessibilidade, toque e dashboard)

- **Dashboard:** números com o mesmo tamanho e peso, rótulos alinhados e dois cartões por linha no celular.
- **Faturamento Diário:** o valor de cada dia aparece também ao tocar ou navegar com Tab (antes, só passando o mouse).
- **Leitores de tela:** as setas do mini calendário da escala e o "Fechar" das credenciais ganharam nome e área de toque maior.
- **Teclado:** foco visível nos interruptores do Totem & Autoatendimento e no filtro de período.
- **Leitura:** textos de 9 e 10 px passam a 11 px, menos nas grades densas (Gantt, agenda e calendário da escala).

### Revisão de todas as telas: o que não fazia sentido

- **Portal do Colaborador:**
  - "Concluídos" mostrava sempre 0. Agora conta os atendimentos concluídos no mês.
  - No celular os botões de concluir e cancelar não apareciam (dependiam do mouse). Agora ficam visíveis.
  - Atendimento de dia passado sem baixa aparecia como "Falta". Agora mostra "Sem baixa"; "Falta" é só a registrada.
  - O botão de concluir aparece só depois do horário de início, como na agenda da recepção.
- **Avaliações:** saíram os cartões "Média da Equipe", "Sua Média" e "Média de Avaliação". O sistema não coleta avaliações, e eles nunca teriam valor.
- **Dashboard:** atendimentos concluídos e produtividade da equipe passam a seguir o período escolhido, com os números do relatório.
- **RH / CLT:** quem tem dias sem turno definido não aparece mais como "dentro das regras da CLT". A tela diz quantos dias faltam, e o painel de conformidade avisa que a conferência está incompleta.
- **Horário de funcionamento:** o cartão estava em duas abas. Com equipe, fica só em Configurações; no modo solo continua em Totem & Autoatendimento.
- **Totem & Autoatendimento:** o aviso de pagamento não cita mais variável de servidor.
- **Clientes:** no celular o telefone vai abaixo do nome e as ações cabem na tela. "Receita LTV" virou "Total gasto".
- **Agenda:** concluído não aparece mais riscado (parecia cancelado); a contagem da semana não vaza da coluna; remover bloqueio funciona no toque.
- **Bloqueio de férias:** período em DD/MM/AAAA.
- **Tema escuro:** texto de erro mais claro (o contraste era 2,9:1). Dias passados do mini calendário também ficaram legíveis.
- **Leitores de tela:** nome nos campos de bloqueio, escala, busca e paginação que não tinham.

### Dar baixa pela janela do agendamento

- **Atendimento que já começou:** a janela "Editar Agendamento" ganhou "Concluir" e "Marcar falta", com a data e o horário marcados. Vale também ao abrir pela lista "Sem baixa": não é preciso procurar o dia na agenda.
- **Confirmar chegada:** o botão aparece só no dia do atendimento (o servidor já recusava nos outros). Antes do dia, a janela diz quando confirmar; depois, oferece a baixa.

### Publicação e contas

- **`criar-usuario`:** falhava com a role restrita (`DATABASE_APP_URL`), o caso da produção: não criava e não achava contas existentes. Agora usa a conexão de sistema.
- **`scripts/apresentacao.sh`:** com `USAR_BANCO_DO_ENV=1`, aceita `DATABASE_APP_URL_DEMO` informada; sem ela, segue lendo `DATABASE_APP_URL` do `.env`.

### Correções da banca de revisão

- **Concluir atendimento (profissional):** pede confirmação, como na agenda da recepção. Se o atendimento mudar enquanto a pergunta está aberta, nada é gravado.
- **Dashboard com o relatório fora do ar:** mostra o aviso, o botão "Tentar de novo" e um traço no lugar dos números. Antes mostrava zero e R$ 0,00.
- **Produtividade e destaque:** quem atendeu no período e teve a conta desativada continua na lista, marcado. A soma fecha com o total.
- **"Sem baixa":** uma regra só (`estaSemBaixa`) no Portal do Colaborador, na semana/mês, na lista de pendências e nos detalhes do profissional. O atendimento de hoje que já terminou deixa de aparecer como atraso.
- **Próximo cliente:** ignora horário que já passou.
- **Gargalos da linha do tempo:** ícone legível nos dois temas.
- **Celular:** o nome do cliente não fica mais embaixo dos botões do cartão.
- **Limpeza:** saíram `rating` e `completedServices`, que não vinham do servidor.
- **Testes novos:** `resumoDoProfissional`, `SupervisorDashboardTab`, `PlanningEmployeeSidebar` e o e2e `profissional-concluir`.

## 22/12/2026 — Preparação para os primeiros clientes

- **Dependências:** `npm audit fix` atualiza `ws`, `engine.io`, `socket.io-adapter` e `semver` (risco de derrubar o servidor pelo canal de tempo real). Ficam 4 alertas no Prisma CLI (`deepmerge-ts`, `effect`), que só roda nas migrations, não com o sistema no ar; corrigir exige o Prisma 7.
- **Backup:**
  - `scripts/backup-postgres.sh` também guarda as imagens enviadas pelas empresas (`UPLOADS_PASTA`), com a mesma retenção e cópia opcional para a nuvem.
  - `scripts/setup-vps.sh` agenda o backup diário às 03:15 no crontab do usuário `kore`. Os Termos prometem cópia diária.
- **Página /kore:** o selo "Mais escolhido" do plano Start virou "Recomendado para equipes". Selo de popularidade só com clientes que o comprovem.
- **Teste:** `api-whatsapp-lgpd` passa a esperar o campo `aniversario` nas mensagens do lembrete.

## 23/12/2026 — Correções da banca de revisão (aprovado pra subir)

- **Exportação do /master protegida contra fórmula:** o nome da empresa vem do teste grátis público e virava fórmula no Excel. Agora passa por `montarCsv`.
- **Um só gerador de CSV e um só download:**
  - Horas Previstas também usa `@shared/csv`. O filtro antigo deixava passar espaço antes do `=`.
  - O download é sempre o de `utils/baixarArquivo.ts`, que agora põe o link na página antes de clicar (Firefox antigo).
  - Efeito visível: os números de Horas Previstas saem entre aspas, e o Excel continua lendo como número.
- **Backup:**
  - `RCLONE_REMOTE` pode ficar no `.env` e não some mais quando o `setup-vps.sh` roda de novo.
  - Se o backup das imagens falhar, o do banco segue para a nuvem e o script termina com erro.
- **WhatsApp:** salvar as mensagens sem mandar uma opção mantém essa opção como estava. Valor que não é verdadeiro/falso dá 400.
- **Código de suporte:** sempre 8 caracteres. O id do nginx (32) é encurtado para o prefixo, que ainda acha a linha no log.
- **Datas:** Master, logs da API, agenda e Painel TV usam as funções de `shared/datasBR`. O formato mostrado não mudou.
- **Telas:**
  - Novo cliente mostra "Data de nascimento inválida." em vez de travar em silêncio.
  - O relatório sem atendimentos explica por que não dá para exportar.
- **Testes novos:**
  - `shared/csv.test.ts`
  - `lerCliente` com data de nascimento
  - WhatsApp com opção ausente
  - e2e de Horas Previstas no formato novo
- **Ficou como está (decisão de negócio):** dois clientes com o mesmo nome continuam sendo recusados.


## 19/12/2026 (2) — Blindagem de privacidade no Sentry, X-Request-Id e fuso único

- **Sentry sem nome de cliente (LGPD):** a limpeza fica em `frontend/src/config/sentryPrivacidade.ts`, ligada ao `beforeSend`/`beforeBreadcrumb` do `main.tsx`.
  - A mensagem de cada exceção vira só o tipo e o componente do topo do stack do app (ex.: `TypeError em SupervisorClientesTab`), ou só o tipo quando não há frame identificável. O stack trace é mantido.
  - `event.message` vira `Mensagem sanitizada`.
  - Trilhas de console são descartadas; as de clique (`ui.*`) perdem o texto e os dados; as de navegação perdem a query.
  - Query, cookies e cabeçalhos da requisição continuam fora.
  - Teste: um erro com "Erro ao salvar Maria Aparecida Silva" sai sem o nome.
- **X-Request-Id blindado:**
  - A API só aceita o id recebido com `TRUST_PROXY` configurado (diferente de 0) e no formato `^[a-zA-Z0-9._-]{8,64}$`.
  - Nos outros casos gera `crypto.randomUUID()`, agora com o UUID inteiro.
  - O snippet `docs/nginx/gestao-proxy.conf`, usado por todos os repasses à API do `nginx-vps-tunnel.conf.example` e do `nginx-https.conf.example`, passa a fixar `proxy_set_header X-Request-Id $request_id;`, sobrescrevendo o valor do cliente. Validado com `nginx -t`.
  - **Ao atualizar a VPS:** copie de novo o snippet para `/etc/nginx/snippets/` e rode `sudo nginx -t && sudo systemctl reload nginx`.
- **Fuso único:** `FUSO_HORARIO` foi renomeado para `FUSO_NEGOCIO` em `shared/agenda.ts`, e `shared/datasBR.ts` só o reexporta. O valor e o comportamento não mudam.

## 19/12/2026 — Logs rastreáveis, aniversário do cliente e ajustes de UX

- **Logs:**
  - Toda requisição ganha um código curto (`X-Request-Id`).
  - Respostas 5xx e requisições lentas (mais de 2 s) geram a linha `[REQ <código>] MÉTODO /caminho -> status em N ms (empresa X)`, com o caminho sem query (LGPD).
  - O erro 500 mostra ao usuário "(código <código>)" e o log do erro leva o mesmo código. Para achar: `journalctl -u kore-api | grep <código>`.
- **Sentry (front):** a chave vem de `VITE_SENTRY_DSN` (vazia = desligado). O rastreamento de desempenho caiu de 100% para 10% das sessões.
- **Tela de erro:** texto amigável ("Nenhum dado foi perdido"), com a mensagem técnica recolhida em "Detalhes técnicos".
- **Sem conexão:** faixa amarela no topo enquanto o tempo real estiver desconectado.
- **Clientes:**
  - Botão "Exportar" (CSV para Excel, da lista filtrada) para supervisão e administração. Os dados saem como chegam na tela, com as mesmas máscaras do papel.
  - Campo opcional "Data de nascimento", que só recepção e supervisão veem e editam.
- **Aniversário no WhatsApp:**
  - Opção "Mandar parabéns" em Mensagens do lembrete, desligada por padrão.
  - Uma mensagem por cliente por ano, das 9h às 20h (Brasília), no máximo 20 por rodada.
  - Respeita o opt-out dos lembretes. Quem nasceu em 29/02 recebe em 28/02 nos anos não bissextos.
- **Agenda:** a supervisão passa a **cancelar** (e pode reativar) em vez de excluir. A rota `DELETE /api/agendamentos/:id` continua existindo para scripts e testes.
- **Migration `20261219120000_aniversario_cliente`:** só acrescenta `Cliente.dataNascimento` (DATE, anulável) e `ConfiguracaoEmpresa.aniversarioWhatsapp` (falso).

## 18/12/2026 (5) — Correções da banca de revisão

- **Privacidade:** `/api/empresa/config` sem sessão e `/api/autoatendimento/empresa` não devolvem mais `usarComissao`.
- **Link do totem:** um link só (`linkDeAgendamento`) para o QR do Painel TV, o atalho do login e o /master. A empresa padrão vai sem slug.
- **Empresa padrão:** `EMPRESA_PADRAO_SLUG` e `usaMarcaKore` agora ficam em `shared/loginAparencia.ts`, e o login e a TV usam a mesma regra de marca.
- **Totem:**
  - O "voltar" do navegador volta uma etapa, em vez de sair do site.
  - A reserva é cancelada uma vez só, mesmo quando `beforeunload` e `pagehide` disparam juntos.
- **Nova Reserva:** confere telefone e CPF antes de cobrar a ficha de anamnese.
- **/master:**
  - Empresa suspensa não mostra os links de login e de agendamento.
  - Novo `linkLogin(slug)`.
  - Links externos com `rel="noopener noreferrer"`.
- **Painel TV:**
  - O som de chamada é gerado no navegador (Web Audio), sem buscar mp3 de terceiro.
  - Sem `console.warn` quando o navegador recusa a tela cheia automática.
  - O QR só é refeito quando o slug ou o totem mudam.
- **Login:** com o campo vazio, a mensagem é "Informe seu usuário ou e-mail".
- **Testes:**
  - `ficha-totem-nel` escolhe só serviço individual.
  - Novos testes de `linkDeAgendamento` e `usaMarcaKore`.

## 18/12/2026 (4) — `/master`: atalho para o login da empresa

- Cada linha da lista de empresas tem um botão ao lado de "Gerenciar" que abre `/login/<slug>` em nova aba. Antes isso só existia no menu "⋯".

## 18/12/2026 (3) — Painel TV redesenhado

Só o `TVPanelView`, mais o `App` passando a empresa para ele. Sem mudança em regra, atualização em tempo real, RLS ou migration.

- **Identidade:** o topo mostra a logo e o nome reais da empresa. Antes, o `App` não passava o nome e o painel mostrava "P" e "Painel de Chamada". Sem logo, aparecem as iniciais; a empresa padrão sem logo mostra a Kore.
- **Tela inteira:** `w-screen h-dvh overflow-hidden` com fundo `#0C090A`, sem faixa clara nas bordas e sem barra de rolagem.
- **Cabeçalho:** à esquerda, a marca e o nome. À direita, a hora em `tabular-nums` semibold e a data em português ("Sexta-feira, 18 de dezembro"). Os botões de tela cheia e de sair somem 3 s depois do último movimento do mouse, e o cursor some junto.
- **Com fila:** duas colunas, 62% e 38%.
  - À esquerda, "Chamando agora" num cartão `#38000A` → `#1A0509`, com o nome em `text-6xl`/`8xl`, a hora, o serviço e a profissional.
  - À direita, os próximos atendimentos em cartões com a hora em destaque.
- **Sem fila:** cartão de boas-vindas com a marca e o aviso "Os próximos atendimentos aparecerão aqui automaticamente". Com o totem ativo, mostra também o QR Code e o link para agendar pelo celular, gerados com o pacote `qrcode`, que já estava instalado.
- **Rodapé:** "Ao vivo" enquanto a agenda está conectada, o slogan da empresa e o selo `by Kore`.

## 18/12/2026 (2) — Tela de login no padrão do painel

Só o `LoginView`, mais o tema que o `App` passa para ele. Sem mudança no backend nem nas regras.

- **Marca:** o `/login` global e a empresa padrão (`padrao`) sem logo própria mostram a logo da Kore, nunca o monograma "KG". Uma empresa cliente mostra a logo dela, ou as iniciais quando não tem logo, com o nome uma vez só, e o selo `by Kore` no rodapé.
- **Tema igual ao do painel:** o login usa a mesma chave `spa_theme` e a mesma função de troca. Há um botão de sol e lua no canto superior direito. Escolher o escuro no login mantém o painel escuro depois de entrar.
- **Paleta:**
  - Escuro: fundo `#0C090A`, card `#151012`, borda `#2A1F22`, campos `#1A1315`, "Entrar" `#CD1C18` (hover `#9B1313`).
  - Claro: fundo `#F6F5F4`, card branco, borda `#E7E5E4`, "Entrar" `#9B1313` (hover `#CD1C18`).
- **Card:** `max-w-[440px]`, com `p-6` no celular e `p-8` no desktop. "Autoatendimento" e "Painel TV" ficam lado a lado a partir de 640 px e um embaixo do outro no celular, onde antes o ícone vazava do botão.
- **Aviso de senha:** "Esqueceu a senha? Solicite à supervisão da sua empresa.", alinhado à esquerda como o resto do card. O link do suporte só aparece quando está configurado.

## 18/12/2026 — Polimento de UX/UI e acessibilidade

Só frontend. Sem migration e sem mudança de regra de negócio, RLS ou rota da API.

### Uso
- **Nova reserva:** os avisos "Não cadastrado" e "Sem ficha" ficam numa linha reservada sob o nome. Digitar não desloca Telefone, CPF, Data nem Horário (medido: 0 px).
- **Totem, horários:** a ação "Garantir reserva" fica numa barra fixa no pé da tela, com o dia, a hora e a profissional escolhidos.
- **Totem, identificação:** só um botão vermelho por vez. "Revisar e confirmar" aparece depois que o CPF/telefone é aceito.
- **Totem:** cada etapa abre pelo topo.
- **Login:** a senha mostra "Digite sua senha" no lugar dos pontinhos.
- **Portal do profissional:** dia sem atendimento mostra "Nenhum atendimento agendado para hoje". "Agenda de hoje finalizada" só aparece quando havia atendimentos.
- **Acessibilidade:**
  - Sair é um botão "Sair da conta".
  - Cada serviço do totem é anunciado como "Adicionar <serviço>, <preço>, <duração>".
  - As setas de rolagem da agenda têm nome.

### Visual
- **Calendário da agenda:** dias em superfície neutra, e a cobertura vira um ponto discreto (verde ou âmbar). Dias passados ficam apagados, sem cobertura nem dica. O calendário acompanha a rolagem.
- **Tema:** sem escolha salva, o painel abre claro como o login. O escuro vale depois que a pessoa liga.
- **Zeros:** "0 faltas" fica em cinza, e o vermelho só aparece com falta de verdade (dashboard e ficha do profissional).
- **Modais:** fundo `bg-black/65` com desfoque leve em todos. A página não pula mais para o lado ao abrir (`scrollbar-gutter: stable`).
- **Grade da agenda:**
  - O realce de coluna no hover passou de vermelho para neutro.
  - A linha "agora" e a seta de rolagem não cobrem mais os rótulos de hora.
  - Card do totem: o selo "confirmar chegada" sai quando o rodapé já mostra o estado. Ele cobria o nome do cliente.
- **Espaço:** menos margem acima das abas.
- **Clientes:** o telefone não quebra em duas linhas.
- **Painel TV:** em telas menores que 1280 px, o horário não encosta no nome.

## 16/12/2026 — Correções da banca de revisão da multiempresa

- **Isolamento:** produção não sobe sem `DATABASE_APP_URL` ou com uma role que ignora o RLS. O CI roda a API com a `kore_app` e executa os testes de RLS e os e2e de multiempresa.
- **Link do totem:** maiúscula e acento são corrigidos; nome impossível ou reservado mostra "Página não encontrada" (antes abria a empresa padrão). O totem do portal continua na empresa certa depois de recarregar.
- **Planos:** o bloqueio de módulo não depende mais de maiúsculas ou barras na URL. Empresa sem o módulo de WhatsApp não envia a confirmação do totem.
- **`/master`:** 2FA obrigatório em produção, limite de erros por conta, sair encerra a sessão no servidor. Prazo do teste e "Converter em cliente" em *Status*; slogan e palavras da empresa em *Dados*. Reativar quem estava em teste volta ao teste.
- **Empresa suspensa ou teste vencido:** tela própria com o motivo e o botão Sair.
- **Teste grátis:** erro de digitação não gasta a cota; teto diário da plataforma (`TRIAL_MAX_POR_DIA`).
- **WhatsApp:** reconecta sozinho depois de reiniciar; suspender cancela a reconexão agendada; lembretes já enviados antes da atualização não se repetem.
- **Configurações da empresa:** telefone, e-mail e endereço voltaram (em *Regras de atendimento*).
- **Limpeza:** criação de empresa numa função só (`services/criarEmpresa.ts`), `MasterView` dividido por assunto, rotas e funções sem uso removidas.

## 14/12/2026 (3) — Pente-fino final: marca da empresa, faxina e harmonia claro/escuro

Sem migration, sem mudança de regra de negócio nem de RLS. Testado no `gestao_ci` (API 3334, Vite 3011).

### Marca da empresa num componente só (`components/MarcaEmpresa.tsx`)
- Usado no agendamento público (`/totem/:slug` e subdomínio), no cabeçalho do painel interno (`Layout`) e no Painel TV. O login usa as mesmas iniciais.
- Com `logoUrl` (enviada no `/master` → *Dados & Aparência*): a imagem com `object-contain`, sem caixa branca chapada. No escuro o container é `bg-white/5 border-white/10`.
- Sem logo: monograma com as iniciais da empresa. **O símbolo vermelho da Kore não aparece mais no lugar da logo da clínica.** A Kore fica só no selo `by Kore`, no `/kore`, no `/login` global e no `/master`.

### Elementos inúteis removidos
- Agendamento público: `● TOTEM AUTOATENDIMENTO` e a bolinha verde pulsante. O topo agora tem logo e nome; o subtítulo (slogan definido no `/master`) aparece discreto e só quando existe.
- Painel interno, cabeçalho: nome da empresa em serifa itálica vermelha virou sans `font-semibold tracking-tight` neutro. O fallback "Kore Gestão" também saiu.
- Painel interno, rodapé: saíram `| SISTEMA INTERNO` e `USO EXCLUSIVO PARA COLABORADORES`. Ficaram o nome da empresa, Termos · Privacidade e o `by Kore`.
- Supervisor: não sobrou Perfil da empresa, interruptor de Modo Solo nem "Administrador". A auditoria procurou esses textos em todas as abas.
- A fonte Noto Serif deixou de ser baixada em `index.html`.

### Tipografia e cores
- `--font-headline` passou a ser Manrope (sans). `h1–h6` e `.font-serif` ficaram com `font-style: normal` e `letter-spacing: -0.01em`, o que acaba com a serifa e o itálico de uma vez em todas as telas.
- Itálico tirado dos títulos de `main.tsx` (tela de erro), `TrocarSenhaView` e `StepSuccessVoucher`. Continua só em observações e textos de "sem dados".
- Títulos `h1–h3` com `text-primary` ficaram no tom neutro: `#1C1917` no claro e `#F5F5F4` no escuro, peso 600. Vermelho e coral ficaram só para ações e marcações ativas.
- `#FFA896` saiu de textos sobre fundo escuro: o sufixo do `KoreLogo` escuro passou a `#A8A29E` e o hover do botão secundário do `/master` passou a `#F5F5F4`. A placa branca atrás do símbolo Kore no escuro virou `bg-white/5 border-white/10`.
- O agendamento público agora segue o tema do aparelho (claro/escuro). Antes ficava sempre claro.
- Bolinhas verdes que continuaram existem por um motivo: são status real (Banco/Redis no `/master`, "em atendimento" na agenda, chamada na TV).

### Fluxo da logo pelo `/master`
- O envio, a troca e a remoção de logo/capa, e a aparência do login, agora limpam `tenant:meta:<id>` e emitem `empresa:config_atualizada`. Login, agendamento público, painel e TV abertos atualizam sem recarregar. O Modo Solo ligado/desligado no `/master` também emite o evento.
- Conferido com um PNG transparente de teste enviado por `POST /api/master/empresas/:id/imagem/logo`. A logo apareceu no login, no agendamento público (claro/escuro), no cabeçalho do Supervisor e no Painel TV.

### Validação (Playwright, 1440×900 e 375×812, claro e escuro)
- 0 erros de console, 0 assets quebrados, 0 overflow horizontal e 0 título serifado ou itálico. O `fontFamily` computado do `h1` é `Manrope, sans-serif` em todas as telas.
- Prints em `/tmp/prints-faxina-final/`: `1-agendamento-header-dark`, `2-agendamento-header-light`, `3-login-empresa-desktop`, `4-login-mobile`, `5-supervisor-dark`, `6-supervisor-light`, `7-master-dark`, `8-painel-tv`.

## 14/12/2026 (2) — Perfil e Modo Solo só no `/master`; ajustes do login

### Supervisor
- A aba "Perfil da empresa" saiu. Em Configurações ficam *Horários e agendamento*, *Regras de atendimento* (comissão, ficha de anamnese, habilidades), *WhatsApp* (quando o módulo está ativo) e *Meu plano* (só leitura).
- O cartão do Modo Solo saiu do *Meu Horário*. O comportamento com o Modo Solo ligado não mudou.
- **API da empresa:** `PUT /empresa/config` responde 403 (`code: SO_PELO_MASTER`) quando tenta mudar `nomeEmpresa`, `slogan`, `icone`, `segmento`, terminologia, `corTemaPrimaria` ou `modoSolo`. Reenviar o valor atual passa. `PUT /empresa/aparencia-login` e `POST/DELETE /empresa/imagem/:tipo` respondem 403 para qualquer papel.

### `/master`
- *Dados & Aparência* ganhou o interruptor **Modo Solo** (`PATCH /api/master/empresas/:id { modoSolo }`), com aviso de salvo. Com mais de um profissional ativo, responde 409 com orientação. A mudança aparece em *Atividade* ("Modo Solo alterado") e limpa `tenant:meta:<id>`.

### Login
- O título deixou de ser serifado (`getComputedStyle(h1).fontFamily = "Manrope, sans-serif"` no `/login` e no `/login/padrao`).
- O filete vermelho de 2px saiu. O card ficou com borda `1px #E7E5E4`, sombra em duas camadas e mais respiro (`py-9/10`, `space-y-5`).
- Sem logo enviada, aparece o monograma com as iniciais. A recuperação de senha foi para baixo do `Entrar`, centralizada.
- Divisor "Acesso rápido" antes de `Autoatendimento | Painel TV` (`grid-cols-2`).
- Prints em `/tmp/prints-master-e-login/` (1 a 5).

### Testes
- Novo helper `modoSoloPeloMaster` em `e2e/credenciais.ts`.
- `global-setup` desliga o Modo Solo pelo `/master`.
- `modo-solo.global` liga pelo `/master`, confere 403 do supervisor na API e que não existe aba Perfil nem interruptor.
- `ficha-config.global` agora usa comissão/habilidades.
- `horario-funcionamento.global` e `pacote1-faxina` foram ajustados à aba nova.

## 14/12/2026 — Login limpo e fim do Administrador para clientes (tudo no Supervisor)

Sem migration: o enum/texto `papel` continua aceitando `admin` (contas legadas), RLS intocado, `gestao_db` não foi usado (testes no `gestao_ci` do container `gestao-e2e-pg`, API 3334, Vite 3011).

### Bloco 1 — Tela de login
- **Saiu:** fundo pontilhado, painel vinho `#38000A` com os selos *Agenda sem conflitos / Proteção LGPD / Ambiente isolado*, saudação "Bom dia!", frase de efeito (slogan padrão "Gestão inteligente…" não aparece mais no login) e a repetição da marca (`Kore` + `Kore Gestão` + `by Kore`).
- **Sem foto (`padrao_kore` / `sem_imagem`):** fundo `#F6F5F4` liso, um card branco `max-w-[400px]`, `rounded-lg`, borda `#E7E5E4`, sombra leve e filete de 2px `#9B1313` no topo. Cabeçalho: no `/login` global, só o logo Kore (é o próprio `h1`); no `/login/:slug`, logo da empresa (se houver) + nome da empresa uma vez + "Acesse sua conta". Rodapé fora do card: `Termos · Privacidade` e o selo `by Kore` só no login da empresa e só se o nome dela já não contém "Kore".
- **Com foto real (`imagem_custom` ou `preset`):** tela 50/50, foto em altura total à esquerda com o nome da empresa discreto embaixo; formulário à direita. `CapaLogin` ficou só com foto + nome (sem subtítulo, sem K d'água); a prévia do editor de aparência segue a mesma regra.
- Recuperação de senha: "Esqueceu a senha? Solicite a redefinição ao supervisor da sua empresa."
- Botão `Entrar` usa `kore-cta` (`#9B1313` → hover `#CD1C18`); `Autoatendimento` / `Painel TV` em `grid-cols-2` só quando ativos.

### Bloco 2 — O que saiu do antigo "Administrador" para o `/master` (Super Admin)
- Troca de **modelo de negócio / segmento** (presets) e **Terminologia no Sistema**: removidos de `CompanySettingsTab`. A API (`PUT /empresa/config`) responde **403** se a empresa tentar mudar `segmento` ou `termo*` (reenviar o valor atual continua 200). O `/master` segue definindo segmento na criação/edição da empresa.
- Seletor **"Painel Administrador"**, badge **"MODO ADMINISTRADOR GERAL"** e o `AdminView.tsx` inteiro: removidos.
- Papel **`admin`** na equipe do cliente: não se cria nem se atribui mais (`POST/PUT /colaboradores` com `papel: 'admin'` → 403). O `/master` também deixou de oferecer `admin` (papéis: Supervisor, Recepção, Profissional; conta legada aparece como "Supervisor (legado)").

### Bloco 2 — O que foi consolidado no `Supervisor`
- Operação (já existia): Agenda, Escalas/RH (se no plano), Clientes, Serviços (CRUD, preço, duração e **comissão**), Relatórios financeiros com CSV, Totem & Autoatendimento (anamnese só se o módulo estiver no plano).
- Nova aba **Configurações** (`ConfiguracoesEmpresaTab`, trazida do AdminView): Horários e agendamento (Modo Solo, Meu Horário, horário de funcionamento, dias especiais, antecedência mínima, último encaixe), Perfil da empresa (nome, contato, logo/aparência do login, comissão, regras), WhatsApp QR (se no plano) e Meu Plano (somente leitura).
- **Equipe:** no módulo RH ("Profissionais e Cargos") e, sem RH no plano (e fora do Modo Solo), aba "Equipe" no operacional. Papéis oferecidos: Supervisor, Recepção, Colaborador. Supervisor cria/edita/remove outros supervisores.
- Permissões que antes eram só do `admin` e agora valem para `supervisor` (via `usuarioEhAdmin = usuarioEhSupervisor` em `backend/auth.ts`): comissão dos serviços e liga/desliga da comissão, nome e cor da empresa, aparência do login, conexão do WhatsApp, cobrança do totem, histórico de alterações do relatório.
- `receptionist` e `collaborator` continuam com **403** nas rotas financeiras, de equipe e de configuração (nada mudou para eles).
- **Compatibilidade:** usuário com `papel = 'admin'` no banco entra direto na visão do Supervisor (o `AuthContext` normaliza a sessão) e mantém as mesmas permissões na API. A trava "última conta de gestão" passou a contar `admin` + `supervisor`.
- **Novas empresas** (`/master` e teste grátis `/kore`): o proprietário nasce `supervisor` (`proprietario: true`), continua sendo o único que aceita os Termos no 1º acesso e não pode ser excluído nem rebaixado. Suporte "entrar como" do `/master` usa o supervisor/admin ativo (proprietário primeiro).

### Bloco 3 — Validação
- `npm run test:regression:quick`: lint + 405 unitários + build — ok.
- E2E (`gestao_ci`): `saas-multitenant.global`, `kore-trial.global`, `jornada-dia1.global`, `modo-solo.global` → **23/23**; `papeis` → **7/7**. `saas-multitenant` foi ajustado: o dono abre "Configurações" no Supervisor, confere que não existe "Painel Administrador", criar `papel: 'admin'` dá 403 e o 2º gestor é `supervisor`.
- Prints em `/tmp/prints-supervisor-login/` (1440x900 e 375x812): marca uma vez só por tela, `scrollWidth - innerWidth = 0` em todos, nenhum "Painel Administrador"/"Modo Administrador Geral". Contraste: textos `#57534E` e placeholder `#78716C` sobre branco ≥ 4,5:1; botão branco sobre `#9B1313` ≈ 7:1.
- O print 1 (login global) foi tirado simulando a resposta "sem empresa" da API, porque o banco de teste tem uma só empresa ativa (e aí o `/login` mostra a marca dela).

## 14/12/2026 — Confiança/LGPD e captação autônoma (página /kore + teste grátis de 14 dias)

Entrega só aditiva: as rotas de agenda, escala, RLS e `/master` não foram refatoradas.

### Banco (migration `20261217120000_trial_lgpd`)
Só acrescenta colunas anuláveis, sem default. Nenhum dado existente muda.
- `FichaPreenchida.consentimentoAceitoEm` (timestamp) e `FichaPreenchida.consentimentoVersao` (texto): prova do consentimento (LGPD art. 11) nas fichas que chegam pelo totem ou pelo link público.
- `Empresa.termosAceitosEm` (timestamp) e `Empresa.termosVersao` (texto): aceite dos Termos pelo proprietário.
- `Empresa.contatoWhatsapp` (texto): WhatsApp de quem criou a conta pelo teste grátis.

### Bloco 1 — Confiança e LGPD
- **Consentimento da anamnese:** o totem já recusava o envio sem a caixa de autorização e sem uma versão de texto válida (`lerClienteTotem`). Agora a data e a versão também ficam gravadas na própria ficha (`criarFicha` recebe `consentimento`). Fichas da equipe ficam com os campos vazios.
- **Opt-out do WhatsApp:** reaproveitado o campo que já existia, `Cliente.naoReceberWhatsapp`, em vez de criar `aceitaWhatsapp` (seriam dois campos para a mesma coisa). O job de lembretes já ignorava esses clientes, e o cadastro já tinha a opção para ligar e desligar. Novo:
  - rodapé `Responda PARAR para não receber lembretes.` em todo lembrete;
  - resposta `PARAR` ou `SAIR` (sem diferenciar maiúsculas e ignorando espaços) marca `naoReceberWhatsapp = true` nos cadastros com aquele telefone, só na empresa do número conectado. Também descarta a confirmação 1/2 pendente e responde avisando a pessoa.
- **Termos e Privacidade:** nova seção "Papéis na LGPD", com a empresa como Controladora e o Kore como Operador. O encarregado (DPO) vem de `CONTATO_PRIVACIDADE_EMAIL` (padrão `privacidade@kore.app.br`). Há também um texto curto de termos da plataforma (`termosPlataforma`), aceito no teste grátis. Versão em `VERSAO_TERMOS`.
- **Aceite dos Termos pelo proprietário:** é gravado na criação do teste grátis. Proprietários de empresas existentes veem, no primeiro acesso, um modal "Li e aceito" (`GET/POST /api/conta/termos`). O primeiro aceite nunca é sobrescrito.

### Bloco 2 — Venda autônoma
- `POST /api/publico/trial`: exige o cabeçalho `X-Requested-With`, limita a 3 contas por hora por IP (`TRIAL_MAX_POR_IP_HORA`) e passa pelo Turnstile (desligado sem a chave secreta, como no totem). A empresa é criada já em `trial`, com `trialAte = agora + 14 dias`, plano `start` (ou `solo` para quem trabalha sozinho), `moduloWhatsapp = false` e o link gerado do nome (`clinica-sao-joao`, `-2`, `-3`...). A configuração usa o segmento escolhido, o proprietário define a própria senha e a conta já vem com 2 serviços do segmento.
- `GET /api/publico/info`: planos, segmentos, dias de teste, contato de privacidade e chave pública do Turnstile.
- Página `/kore` (host do painel): hero, diferenciais reais, os 4 planos, FAQ e o formulário do teste. Ao criar a conta, o visitante entra no portal pelo mesmo login da tela de entrada.
- Painel do proprietário em teste: cartão recolhível "Primeiros passos" (horários, serviços e o botão de copiar o link de agendamento).
- `/master`: a lista de empresas mostra o WhatsApp do teste grátis, com link `wa.me`.
- Selo "by Kore" do link de agendamento virou link (nova aba, `rel="noopener"`) para a página `/kore` (`VITE_KORE_LANDING_URL` no host `agendar.`).
- `kore` e `publico` entraram na lista de slugs reservados.
- `docs/nginx-vps-tunnel.conf.example`: novo `limit_req` (zona `trial`) em `/api/publico/trial` e o Turnstile liberado na CSP do host do painel. Validado com `nginx -t`.

### Riscos conhecidos
- A criação do teste repete os passos de `POST /master/empresas` (comentário `shortcut:` em `backend/services/trialService.ts`): se um mudar, o outro precisa mudar junto.
- Hoje um teste vencido só para os jobs em segundo plano: o login continua funcionando. Bloquear o acesso depois dos 14 dias ficou fora desta entrega.
- A resposta 409 "e-mail já tem conta" revela que o e-mail existe. Isso é contido pelo Turnstile e pelo limite por IP.

## 14/12/2026 (bloco adicional) — Privacidade financeira, exportação, upsell e jornada do Dia 1

### Controle de acesso financeiro: conferido, sem mudança de código
- O backend já protegia as rotas certas com `verificarSupervisorToken` (só `supervisor`/`admin`): `GET /relatorios/financeiro`, `GET /relatorios/financeiro/atendimentos`, `GET /plano` (valor da assinatura), `/auditoria` e `/auditoria/acessos-historico`. Para `collaborator` e `receptionist` a resposta é `403`.
- Comissão: `lib/privacidade.ts` já zera `valorComissao` e tira `comissaoPercentual` dos agendamentos de quem não é supervisão. `GET /servicos` também tira a comissão para esses papéis, e só o admin altera comissão.
- Tela: a aba Relatórios só existe no `AdminView` e no `SupervisorView`, que só abrem para `admin`/`supervisor`. Profissional e recepção não veem a aba.
- Novo neste bloco: o e2e da jornada do Dia 1 cobre os três `403` para profissional e para recepção, e a ausência da aba na tela.

### Exportação CSV: já existia
- `RelatorioFinanceiroTab` já exporta por período e por profissional (botão "Exportar planilha"). O arquivo sai em UTF-8 com BOM, separado por `;`, com vírgula decimal e proteção contra fórmula (campos que começam com `= + - @`). Os dados vêm da rota protegida, já filtrados pela empresa (RLS). O e2e agora baixa o arquivo e confere o BOM, o cabeçalho e a linha do profissional.

### Upsell do WhatsApp na página /kore
- Solo e Start: agenda, link anti-trote e organização (Modo Solo, ou equipe com escala).
- Pro e Scale: "Lembretes automáticos por WhatsApp*". A nota explica que o recurso é liberado pela equipe Kore depois de conferir o número e que, nos outros planos, existe como módulo adicional sob demanda.
- Atenção: é só texto de venda. O catálogo de planos (`planoService.ts`) não liga o módulo sozinho, e o teste grátis continua nascendo com `moduloWhatsapp = false`. Quem contratar Pro ou Scale precisa ter o módulo ligado pelo `/master`.

### Jornada completa do cliente novo (Dia 1): `e2e/jornada-dia1.global.spec.ts`
Rodada no `gestao_ci` (API 3334, Vite 3011, role `NOBYPASSRLS`): **5 de 5 passaram**.
1. Teste grátis por `POST /api/publico/trial`: empresa `trial`, plano `start`.
2. O dono cadastra 2 funcionários (profissional e recepção) e lança o dia de trabalho na escala (`/escala/override`, turno 08:00–18:00). Os dois trocam a senha provisória.
3. A recepção agenda uma "Consulta" (R$ 200) para a profissional e conclui o atendimento. Como a API só conclui atendimento que já começou, o teste recua o horário no banco de testes, como o `api-relatorio-financeiro.spec.ts` já faz.
4. O dono vê R$ 200 e 1 atendimento no relatório (API) e baixa o CSV pela tela: tem BOM e a linha `"<profissional>";1;200,00`.
5. Profissional e recepção recebem `403` nas 3 rotas financeiras, e a profissional entra no portal sem a aba Relatórios.
No fim, a empresa é suspensa e excluída pelo `/master`.

## 14/12/2026 (estabilização) — Falhas do E2E e conferência final

### `saas-multitenant.global`, teste 4 (corrigido)
- Causa: o teste usava o primeiro cliente e o primeiro agendamento que encontrasse na empresa padrão, ou seja, sobras de outros specs. Num `gestao_ci` limpo não havia nenhum ("a empresa padrão tem agendamentos: 0").
- Correção (só no spec): o teste cria o próprio cliente e o próprio agendamento na empresa padrão (pega o primeiro horário livre da colaboradora do seed, 40 a 60 dias à frente), roda as checagens de IDOR e de isolamento com eles e apaga os dois no `finally`. O spec inteiro passou isolado, sem depender de nenhum outro.

### `ficha-config.global`, `PUT /empresa/config` → 400 (não reproduzido)
- A falha apareceu uma vez, na primeira execução da suíte completa. Não voltou a acontecer: passou na segunda suíte completa, sozinho, junto dos 3 globais que rodam antes dele e em 24 repetições seguidas (`--repeat-each 6`).
- Conferido, e não é a causa: um `PUT` com a configuração inteira, como a tela envia, dá 200. Os campos novos `antecedenciaMinimaMinutos` (0, de 15 em 15) e `permitirPassarFechamento` (booleano) validam, e a resposta pública de `/empresa/config` tem o mesmo formato da autenticada. Nenhuma das regras de 400 do validador (horário, dias especiais, almoços, Meu Horário, e-mail, cor, textos) recusa um reenvio sem mudança.
- A causa exata **não foi confirmada**. O corpo da resposta da primeira falha não foi registrado, porque o teste só comparava o status. Por isso nenhuma regra de produção foi alterada.
- Mudança: a asserção agora mostra a mensagem da API (`expect(status, corpo)`). Se voltar a falhar, o motivo fica no relatório.

### Jornada do Dia 1
- Na suíte completa, o login por API da jornada caiu no modo de segurança (prova anti-robô), porque a suíte inteira erra senhas do mesmo IP. O spec passou a usar `postLogin`, que resolve o desafio como os outros specs.

### Landing, privacidade financeira e CSV
- A landing já estava ajustada na rodada anterior: a nota não cita "autoatendimento", Solo e Start ficam com agenda, link anti-trote e organização, e Pro e Scale com o WhatsApp. O e2e confere isso.
- Privacidade financeira e CSV já existiam e são cobertos pela jornada do Dia 1 (detalhes na seção anterior).

### Validação
- `npm run test:regression:quick`: 65 arquivos e 409 testes, build ok.
- `ficha-config.global`, `saas-multitenant.global`, `kore-trial.global` e `jornada-dia1.global`: 22 de 22.

## 14/12/2026 (identidade visual) — Paleta oficial Kore (Chili Spice, 60-30-10)

- **Tokens** em `frontend/src/index.css` (`:root`):
  - Marca: `--kore-accent #9B1313` (CTA no claro, links, aba ativa), `--kore-accent-bright #CD1C18` (hover no claro, CTA no escuro), `--kore-deep #38000A` (selos e destaques escuros), `--kore-soft #FFA896` (só sobre `#38000A`, sobre fundo escuro ou com 15–20% de opacidade).
  - Neutros claros: `#FAFAFA`, `#FFFFFF`, `#E7E5E4`, `#1C1917` e `#57534E`. Neutros escuros: `#0C090A`, `#151012`, `#2A1F22`, `#F5F5F4` e `#A8A29E`.
  - Classe `.kore-cta`: botão principal com troca de cor no hover.
- **Onde vale:** só nas telas da marca Kore:
  - landing `/kore` (claro e escuro pelo sistema);
  - login global sem empresa (botão `.kore-cta`; a constante `KORE` lê os tokens);
  - capa `padrao_kore` (degradê em neutros quentes);
  - console `/master` (`PALETAS` claro e escuro, `.kore-master-scope`).
- O login e os painéis das empresas continuam com a cor própria de cada uma.
- **Landing:** o card Start tem borda `#9B1313` e o selo "Mais escolhido" em `#38000A` com texto `#FFA896`. O botão principal agora é vermelho em vez de preto. O texto dos planos já era diferente para cada um, e o WhatsApp só aparece em Pro e Scale (ou como módulo à parte).
- **Logo:** sempre sobre neutro (`#FAFAFA`/`#FFFFFF` ou `#0C090A`). Não há bloco vermelho grande atrás dela.
- **Contraste (WCAG AA, calculado):**
  - Passam (texto): branco sobre `#9B1313` 8,4; branco sobre `#CD1C18` 5,6; `#9B1313` sobre `#FAFAFA` 8,1; `#FFA896` sobre `#38000A` 9,6; `#FFA896` sobre `#0C090A` 10,7; secundários 7,5 a 7,6.
  - `#CD1C18` como texto sobre o escuro dá 3,4 a 3,6 e **não** passa. Por isso, no escuro, o texto de destaque da landing usa `#FFA896`, e o `#CD1C18` só aparece como fundo de botão com texto branco ou na barra da aba ativa, que não é texto.
- **Prints** em `/tmp/prints-paleta-kore/`: landing desktop (claro e escuro), landing 375×812, login, `/master` claro e escuro (login e lista de empresas).
- **Validação:** regressão rápida com 409 testes e build ok; `ficha-config`, `saas-multitenant`, `kore-trial` e `jornada-dia1` com 22 de 22.

## 14/12/2026 — /master: "Entrar no painel" (acesso de suporte)
- Menu ⋯ de cada empresa no `/master`: o item **Entrar no painel** abre o painel da empresa numa aba nova, logado como o administrador dela (o dono primeiro). Não aparece para empresa suspensa.
- Backend: `POST /api/master/empresas/:id/acessar`, só com sessão de Super Admin (sem ela, 401).
  - A sessão de suporte dura **1 hora**.
  - Cada acesso fica na auditoria da própria empresa (`plataforma.acesso_suporte`, com o e-mail do Super Admin) e na Atividade do `/master`.
- Front: a gravação da sessão saiu do `handleLogin` para `gravarSessaoDoLogin` (`AuthContext.tsx`), usada pelo login e pelo `/master`.
- Teste: `e2e/master-suporte.global.spec.ts`.

## 14/12/2026 — Blindagem contra interferências do navegador e do celular

### (a) O que já estava protegido
- `<html lang="pt-BR" translate="no">` no `frontend/index.html`, que é o único HTML de entrada.
- Turnstile: `script.onerror` e os callbacks de erro e de expiração já zeravam o token. Sem token, o servidor recusa o envio (não mudou).
- CSP no `docs/nginx-vps-tunnel.conf.example`: `challenges.cloudflare.com` já estava liberado em `script-src` e `frame-src`, no totem (`agendar.`) e no painel. O arquivo não mudou, por isso não rodei `nginx -t`.
- `color-scheme` explícito no Login (`light`), no `/master` (claro/escuro, dentro do `.kore-master-scope`) e na landing (`light dark`).
- Botões das telas públicas (login, `/kore`, totem) já usam `min-h` com padding, não altura fixa.
- `autoComplete` certo no login da equipe (`username`/`current-password`), no login do master (mais `one-time-code`), no trial (`email`/`new-password`), na troca de senha (`new-password`) e no usuário de acesso do cadastro de profissional (`off`).
- Relógio do aparelho: o servidor é a fonte da verdade.
  - Os horários do totem são calculados com `agora` do servidor no fuso de Brasília (`autoatendimentoRoutes.ts`, `comAntecedencia: true`).
  - A antecedência mínima é conferida de novo ao confirmar.
  - A recepção valida com `new Date()` do servidor.
  - Um celular com hora errada não consegue burlar a regra.
- Clique duplo: os envios críticos travam no 1º clique:
  - garantir reserva (`reservandoRef` + `isLocking`);
  - confirmar agendamento/pagamento (`isProcessing`);
  - criar trial (`enviando`);
  - concluir atendimento (`completingId`);
  - identificação do totem (`consultando`).
- Socket.IO com reconexão automática (padrão da biblioteca). O React Query refaz as buscas ao voltar a rede (`refetchOnReconnect`). A sessão confere a expiração no `visibilitychange`.
- Nenhum fluxo crítico (agendar, criar trial) depende de `window.open`. Só o "Entrar no painel" do `/master` abre aba nova, e ele cai para a mesma aba se o pop-up for bloqueado.

### (b) O que foi corrigido
| Arquivo | Mudança |
|---|---|
| `frontend/index.html` | `<meta name="google" content="notranslate">` e `<meta name="color-scheme" content="light dark">` |
| `frontend/src/index.css` | `html { color-scheme: light }`, `html.dark { color-scheme: dark }`; `.min-h-screen`/`.h-screen` com `100dvh` (fallback `100vh`); `input/select/textarea` com `font-size >= 16px` até 639px; `:-webkit-autofill` sem fundo azul/amarelo e texto na cor do tema. Fica fora de `@layer`, então vence o Tailwind sem `!important`. |
| `features/autoatendimento/components/TurnstileWidget.tsx` | Prazo de 7 s quando o bloqueador não dispara erro. Aviso em português simples ("A verificação de segurança não carregou…", com orientação para pausar o bloqueador de anúncios ou o Brave). Botão **Tentar novamente**, que remove o script e carrega de novo sem F5. Na expiração, **Atualizar verificação**. Link **Agendar pelo WhatsApp** quando a empresa tem telefone. A prop `onErro` saiu, porque o próprio widget mostra o aviso. |
| `features/autoatendimento/components/StepCheckout.tsx` e `AutoatendimentoView.tsx` | Os botões de confirmar ficam `disabled` sem token válido (sem chave no servidor não há desafio, como no ambiente de teste). O telefone da empresa vai para o aviso. |
| `features/kore/components/KoreLandingView.tsx` | "Criar conta e entrar" fica desativado sem token. |
| `App.tsx` e `AutoatendimentoView.tsx` | No `reconnect` do socket, recarrega as listas abertas (painel) e o catálogo (totem). Os avisos enviados durante a queda do 4G se perdiam. |
| `SupervisorEquipeTab.tsx`, `MasterView.tsx` e as buscas (`StepCatalog`, `SupervisorEscalaTab`, `SupervisorPlanejamentoTab`, `SupervisorServicosTab`, `SupervisorClientesTab`, `CollaboratorView`, `AcessosHistoricoClientes`) | `autoComplete="off"`: o Chrome/iCloud/Bitwarden não injeta mais o e-mail ou a senha do admin no cadastro de outra pessoa nem na busca. |
| `e2e/ambiente-navegador.global.spec.ts` (novo) | Confere `lang`, `translate` e a meta `notranslate`; fonte ≥ 16px no mobile; nenhuma rolagem lateral em `/kore`, `/login`, `/login/padrao`, `/totem/padrao` e `/master`, em 1440×900 e 375×812, claro e escuro; os `autocomplete`. Testa também o Turnstile bloqueado (`page.route` abortando `challenges.cloudflare.com`): aviso amigável, nenhum erro não tratado, envio travado, e "Tentar novamente" pede o script de novo depois de liberar a rota. |

### (c) Limitações conhecidas
- Os 2 testes do Turnstile só rodam com `TURNSTILE_SITE_KEY` na API de testes (foram validados com as chaves públicas de teste da Cloudflare). Sem a chave, são pulados.
- Botões internos do painel com altura fixa (`h-10`/`h-11`, ex.: Equipe, RH, Habilidades) podem cortar o texto com a fonte do celular muito aumentada. As telas públicas já usam `min-h`. Trocar essas alturas tela a tela ficou de fora para não mexer no visual do painel.
- O `refetchOnWindowFocus` segue desligado de propósito. A revalidação vem do socket (inclusive ao reconectar) e da volta da rede.
- O totem e o login são claros fixos. Se o aparelho do totem tiver o tema escuro do painel salvo, vale o `html.dark` do painel.

## 14/12/2026 — Padronização visual e de nome: Kore Gestão

- **Paleta única (fim do verde-oliva):** tokens de `frontend/src/index.css` trocados pela base neutra da Kore — claro: fundo `#FAFAFA`, cards `#FFFFFF`, bordas `#E7E5E4`, texto `#1C1917`/`#57534E`; escuro: fundo `#0C090A`, cards `#151012`, bordas `#2A1F22`, texto `#F5F5F4`/`#A8A29E`. Destaque único `#9B1313` (hover `#CD1C18`) no claro e `#CD1C18` (hover `#9B1313`) no escuro, `#38000A` como superfície de apoio. Secundária/terciária viraram tons neutros; verde, âmbar e vermelho de status seguem nas classes próprias (`emerald`, `amber`, `red`). No escuro, texto na cor de destaque usa `#F47A76` (o `#CD1C18` dá 3,6:1 no fundo, abaixo do AA). Painel TV: acento em tom claro do vermelho.
- **Cor por empresa removida:** seletor "Cor do sistema" saiu de *Perfil da empresa*; `App.tsx` e `main.tsx` não aplicam mais `--brand` (a cópia antiga do aparelho é apagada). A coluna `corTemaPrimaria` continua no banco e na API (sem migration), só não é usada na tela. Personalizável: nome, subtítulo, logo e capa do login.
- **Nome e favicon:** aba e fallbacks agora "Kore Gestão" (`index.html`, `Layout`, `App`, `configService`, padrões de *Perfil da empresa*); favicon é o `kore-icone.png`. O default `OmniGestão - …` do schema ficou (trocar exige migration): `getEmpresaConfig` mostra "Kore Gestão" para quem nunca trocou o nome. Empresas novas (master e trial) já nascem com o nome informado.
- **Login sem capa:** `/login` e `/login/:slug` só dividem a tela 50/50 com foto real (`imagem_custom` com arquivo ou `preset`); sem foto, layout centralizado com a logo (da empresa ou o K da Kore), o nome uma vez, o formulário e os atalhos. Botão "Entrar" usa o vermelho de destaque.
- `/master` segue como **Kore · Central Master** (sidebar, tema próprio, `.kore-master-scope`).
- Prints: `/tmp/prints-padronizacao/` (login, painel admin, totem, master; 1440×900 e 375×812), todos sem rolagem lateral.

## 14/12/2026 — Acabamento visual: logo, login em bloco, botões, animações e /master operacional

- **Logo única:** `KoreLogo` (em `components/KoreMarca.tsx`) junta símbolo + wordmark; variante `claro` põe o símbolo numa placa branca para o vermelho não sumir no vinho. Usada no login e na Central Master. O `kore-logo.png` não foi usado (tem fundo cinza e o texto "Technology"). Cabeçalho do painel e do totem: logo enviada pela empresa (via `/empresa/login-tela`) ou o símbolo Kore — o ícone genérico de loja saiu.
- **Login em bloco único:** fundo `#F3F1F0` com grade de pontos; no desktop, bloco `max-w-[940px]` 45/55: esquerda vinho (`#38000A`→`#220006`) com marca, frase e 3 selos em `#FFA896` (ou a foto da empresa com overlay), direita com o formulário. No celular, faixa vinho compacta no topo. Autoatendimento/Painel TV em `grid-cols-2` na largura do "Entrar". Spinner com "Entrando…" (o e2e aceita o texto novo). O `h1` com o nome fica sempre presente (sr-only).
- **Botões:** `.kore-cta` (gradiente `#9B1313`→`#861010`, hover `#CD1C18`, foco com anel, clique `scale(0.98)`) e `.kore-btn-sec` (borda/hover vinho; no /master escuro: `#1A1315`, hover `#38000A`/60, texto `#FFA896`).
- **Animações:** entrada 200–220 ms (fade + 6 px) em modais, menus e painéis de aba; `.skeleton` com shimmer nas métricas/tabela/usuários/atividade/aparência do /master e no Perfil da empresa. Tudo desligado com `prefers-reduced-motion`.
- **/master:** Atualizar (ícone gira; recarrega métricas, tabela e saúde), Exportar CSV da lista filtrada (UTF-8 com BOM, separador `;`), atalho "Ver Landing (/kore)", "sem proprietário" clicável (abre Gerenciar → Usuários com o formulário já como proprietário), menu ⋯ com Gerenciar, Copiar link, Abrir login, Abrir agendamento, WhatsApp e Suspender/Reativar; toast no canto para copiar, exportar, atualizar e suspender/reativar.
- **Celular:** abas do admin com scroll-snap e fade na borda; sub-abas (Horários/Perfil/Meu plano) em 3 colunas sem ícone no celular; chips de antecedência em `grid-cols-2`; totem com `pb-8`.
- **Correção de raiz:** a regra global `.min-h-screen{min-height:100dvh}` vencia `lg:min-h-0`; o bloco do login usa `max-lg:min-h-dvh`.
- Prints: `/tmp/prints-acabamento-final/` (6 telas, todas sem rolagem lateral).

## 14/12/2026 — Padronização de ponta a ponta (Design System global + varredura)

**Tokens e componentes globais**
- `index.css`: fundo claro `#F6F5F4`, superfície sutil `#FAFAF9`, hover escuro `#1E1619`; aliases oficiais `--kore-primary` / `--kore-primary-hover` / `--kore-primary-active` (`#9B1313`/`#CD1C18`/`#7F0F0F`, invertidos no `.dark`). `--kore-deep` e `--kore-soft` seguem como antes (soft só sobre o vinho ou translúcido).
- Cascata: todo `button.bg-primary` do app ganha profundidade, hover `primary-dim`, clique `scale(0.98)`; foco visível na cor da marca (`@layer base`, utilitários do componente continuam valendo); campos com transição de 150 ms. Movimento desligado com `prefers-reduced-motion`.
- `KoreLogo` com `variant="full" | "mark"` e `theme="light" | "dark"`. Cabeçalho do painel, cartão do topo do admin, totem e Painel TV mostram a logo enviada pela empresa ou o símbolo Kore (ícones genéricos de loja/painel saíram). Landing `/kore` usa o `KoreLogo`.
- `components/Carregando.tsx`: `Carregando` (skeleton com shimmer, `role=status`) e `EstadoVazio` (ícone + mensagem + ação). Substituíram os "Carregando..." de texto em: escala do profissional, painel do autoatendimento, relatório financeiro (3), habilidades, histórico de clientes, acessos auditados, perguntas da ficha (totem e recepção), catálogo do totem (cards), planos da landing, módulos lazy (`ModuleLoading`) e fallbacks do `main.tsx`. Mantidos de propósito (os e2e esperam o texto): "Carregando dados do sistema..." e "Carregando Totem de Autoatendimento...".

**Ajustes por módulo**
- Supervisor/RH: faixa de abas com scroll-snap, `scroll-px`, fade no celular e remontagem ao trocar Operação ↔ RH (a rolagem da faixa anterior deixava "Grade de Escalas" cortada).
- Painel TV: título em sans legível à distância (branco), logo em placa branca.
- Tela de erro geral (`main.tsx`): fundo esverdeado `#f4fdf8` trocado pelo token `bg-background`.
- Pente-fino: zero ocorrência de hex verde-oliva, "OmniGestão" ou `100vh` em `frontend/src` (o `.min-h-screen` global já é `100dvh`).

**Auditoria no navegador** (`/tmp/prints-ponta-a-ponta/`, 71 telas): login, landing, as 7 abas do admin, dashboard/agenda/serviços/clientes/relatórios do supervisor, RH (escalas e equipe), portal do profissional, totem, Central Master e Painel TV, em 1440×900 e 375×812, claro e escuro. Resultado: 0 erro de console, 0 asset quebrado, 0 overflow horizontal, 0 botão/aba cortado fora de faixa rolável.

**Limitações**: os módulos internos foram padronizados pela cascata de tokens e classes globais, não reescritos tela a tela; `EstadoVazio` está disponível, mas as listas vazias existentes mantêm o texto delas; toasts do painel continuam no mecanismo existente (`setToastMessage`), o /master ganhou o seu.
