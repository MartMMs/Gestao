# Guia de Comandos e Cloudflare Tunnel

Referência rápida para trocar o banco de dados, rodar o sistema localmente e publicar pelo Cloudflare Tunnel usando `scripts/apresentacao.sh`.

> Todos os comandos abaixo assumem que você está na **raiz do projeto**:
> ```bash
> cd ~/Meus\ Projetos/Gestao-master
> ```

---

## 1. Como subir no Cloudflare Tunnel

O script `scripts/apresentacao.sh` gera o build do frontend, sobe a API em modo produção na porta `3333`, sobe o `vite preview` na porta `4173` e abre o túnel `cloudflared` para:

- **Painel da equipe:** `https://painel.matheusmm.me`
- **Totem (clientes):** `https://agendar.matheusmm.me` *(rotas internas e `/health` retornam `404`)*

### Opção 1 — Usando o banco de demonstração (`gestao_demo`, recomendado)

Lendo a senha automaticamente do `.env` (sem digitar senha no terminal):
```bash
DOMINIO=matheusmm.me DATABASE_URL_DEMO="$(grep '^DATABASE_URL=' .env | cut -d= -f2- | tr -d '"' | sed -E 's|/[^/?]+(\?.*)?$|/gestao_demo|')" ./scripts/apresentacao.sh
```

Ou informando a URL manualmente:
```bash
DOMINIO=matheusmm.me DATABASE_URL_DEMO="postgresql://postgres:SUA_SENHA@localhost:5432/gestao_demo" ./scripts/apresentacao.sh
```

### Opção 2 — Usando o banco atual do `.env` (`gestao_db`)

Use apenas se o banco do `.env` **não** tiver dados reais de clientes que você queira manter fora da internet:
```bash
DOMINIO=matheusmm.me USAR_BANCO_DO_ENV=1 ./scripts/apresentacao.sh
```

### Deixar no ar em segundo plano (volta sozinho se cair)

Guarde as variáveis (`DOMINIO`, `USAR_BANCO_DO_ENV`, `DATABASE_APP_URL_DEMO`, `JWT_MASTER_SECRET`) num arquivo com permissão 600, fora do repositório:
```bash
systemd-run --user --unit=kore-apresentacao --collect -p Restart=on-failure -p RestartSec=30 \
  -p WorkingDirectory="$PWD" -p EnvironmentFile="$HOME/.local/share/kore-demo/env-gestao_db" -E PATH="$PATH" "$PWD/scripts/apresentacao.sh"
```

- **Ver:** `systemctl --user status kore-apresentacao`. **Parar:** `systemctl --user stop kore-apresentacao`.
- Se a API, a tela ou o túnel cair, os três sobem de novo em até 1 minuto. Reiniciar o PC ou sair da sessão exige rodar o comando de novo; com o PC dormindo o site sai do ar.
- A API publicada só responde neste PC (`HOST=127.0.0.1`); de fora, só pelo túnel.

### Backup diário deste PC

`kore-backup.timer` (em `~/.config/systemd/user/`) roda `scripts/backup-postgres.sh` às 03:15, ou assim que o PC voltar, e guarda 14 dias em `~/.local/share/kore-demo/backups/`.

- **Conferir:** `systemctl --user list-timers kore-backup.timer` e `journalctl --user -u kore-backup`. **Fazer agora:** `systemctl --user start kore-backup`.
- **Restaurar** (num banco novo e vazio): `createdb gestao_restaurado && gunzip -c <arquivo>.sql.gz | psql -v ON_ERROR_STOP=1 -d gestao_restaurado`. O arquivo não leva permissões: refaça os `GRANT` da `kore_app` (começo de `scripts/apresentacao.sh`).

### Parar o Cloudflare Tunnel

No terminal onde o script está rodando, pressione **`Ctrl+C`** (ele encerra a API, o Vite e o `cloudflared` automaticamente).

### Se houver mais de uma credencial em `~/.cloudflared/`

Informe o ID do túnel com `TUNEL=<id>`:
```bash
DOMINIO=matheusmm.me TUNEL=<id-do-tunel> USAR_BANCO_DO_ENV=1 ./scripts/apresentacao.sh
```

---

## 2. Como trocar o banco de dados

### Entendendo os 3 arquivos `.env`

| Arquivo | Quem lê | Para que serve |
| --- | --- | --- |
| `.env` *(raiz)* | API (`backend/env.ts`), Vite (`frontend/vite.config.ts`) e `scripts/apresentacao.sh` | **Principal** do sistema em execução |
| `backend/.env` | Prisma CLI (`npm --prefix backend run prisma:...`) | Usado pelos comandos do Prisma dentro de `backend/` |
| `.env.example` | Ninguém | Apenas modelo de documentação |

> Sempre mantenha a linha `DATABASE_URL` **igual** em `.env` e `backend/.env` para evitar rodar migrations em um banco e a API conectar em outro.

### Passo a passo para mudar o banco padrão

1. Edite `DATABASE_URL` nos dois arquivos (`.env` e `backend/.env`), trocando o nome do banco no final:
   ```env
   DATABASE_URL="postgresql://postgres:SUA_SENHA@localhost:5432/NOME_DO_BANCO"
   ```

2. Se o banco ainda não existir, crie-o no PostgreSQL:
   ```bash
   createdb -U postgres NOME_DO_BANCO
   ```

3. Aplique as migrations (cria/atualiza as tabelas):
   ```bash
   npm --prefix backend run prisma:deploy
   ```

4. Escolha **uma** forma de criar acesso inicial (se o banco estiver vazio):
   - **Banco limpo (só criar seu usuário admin):**
     ```bash
     npm --prefix backend run criar-usuario -- --usuario admin --nome "Administrador" --papel admin
     ```
   - **Ou banco populado com dados de demonstração:**
     ```bash
     npm --prefix backend run seed
     ```

5. Suba o sistema normalmente (local ou Cloudflare).

---

## 3. Lista rápida de comandos

### Desenvolvimento local
```bash
# Sobe backend + frontend juntos em modo desenvolvimento
npm run dev:all

# Gera build de produção do frontend
npm run build

# Verifica tipos TypeScript e lint
npm run lint

# Roda testes unitários
npm test

# Roda testes E2E (Playwright)
npm run test:e2e
```

### Banco de dados e Prisma
```bash
# Gerar Prisma Client após mudar schema.prisma
npm --prefix backend run prisma:generate

# Aplicar migrations existentes (seguro para produção/demo)
npm --prefix backend run prisma:deploy

# Criar/aplicar nova migration em desenvolvimento
npm --prefix backend run prisma:migrate

# Criar ou atualizar usuário (use --sobrescrever para trocar senha/papel de conta existente)
npm --prefix backend run criar-usuario -- --usuario admin --nome "Administrador" --papel admin

# Popular banco de demonstração/teste
npm --prefix backend run seed

# Listar bancos existentes no PostgreSQL (usando a URL do .env)
psql "$(grep '^DATABASE_URL=' .env | cut -d= -f2- | tr -d '"')" -c '\l'
```

### Diagnóstico e verificação (antes/depois de subir no Cloudflare)
```bash
# 1. Conferir se o Redis está ligado (deve responder PONG)
redis-cli ping

# 2. Conferir se as portas 3333 (API) e 4173 (preview) estão livres
ss -tlnp | grep -E ':3333|:4173' || echo "Portas livres"

# 3. Conferir saúde da API publicada
curl -sS https://painel.matheusmm.me/health && echo

# 4. Conferir se o totem está isolado (deve retornar 404)
curl -sS -o /dev/null -w '%{http_code}\n' https://agendar.matheusmm.me/health

# 5. Checagem completa do site publicado
npm run check:site -- https://painel.matheusmm.me --sem-psi
```

### Deploy em servidor Linux (VPS — não rodar no notebook)
```bash
# Primeira instalação na VPS (cria banco, systemd, Nginx e HTTPS):
DOMINIO=suaempresa.com.br EMAIL_SSL=voce@suaempresa.com.br ./scripts/instalar-vps.sh

# Atualizações futuras na VPS (com backup do banco e rollback):
git pull
SERVICO_API=gestao-api ./scripts/deploy-producao.sh
```
