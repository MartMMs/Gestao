#!/usr/bin/env bash
# VPS 24/7 com Cloudflare Tunnel (Ubuntu 24.04 LTS limpa, como root). Idempotente: rodar de novo atualiza o código,
# refaz o build e mantém .env, banco e senhas.
#
#   DOMINIO=suaempresa.com.br REPO_URL=https://github.com/voce/gestao.git \
#   CLOUDFLARE_TUNNEL_TOKEN=... bash scripts/setup-vps.sh
#
# Variáveis: DOMINIO e REPO_URL (obrigatórias), BRANCH (padrão master),
#   CLOUDFLARE_TUNNEL_TOKEN (opcional: sem ele, o script imprime o comando para instalar o túnel depois).
# No Cloudflare Zero Trust o túnel publica painel.DOMINIO e agendar.DOMINIO em http://127.0.0.1:80.
# Atualizações depois do primeiro setup (com backup e rollback): cd /var/www/kore-gestao && git pull &&
#   sudo -u kore SERVICO_API=kore-api ./scripts/deploy-producao.sh   (o kore precisa de sudo para systemctl kore-api)
set -euo pipefail

DOMINIO="${DOMINIO:-}"
REPO_URL="${REPO_URL:-}"
BRANCH="${BRANCH:-master}"
CLOUDFLARE_TUNNEL_TOKEN="${CLOUDFLARE_TUNNEL_TOKEN:-}"
APP=/var/www/kore-gestao
USUARIO=kore
BANCO=kore_prod
ROLE_MIGRADOR=kore_migrator
ROLE_APP=kore_app

falha() { echo "ERRO: $*" >&2; exit 1; }
passo() { echo; echo "==> $*"; }
como_kore() { sudo -u "$USUARIO" -H "$@"; }

# Lê CHAVE=VALOR do .env sem executar nada (mesma regra do scripts/deploy-producao.sh)
ler_env() {
  local chave="$1" linha valor="" padrao="^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=[[:space:]]*(.*)$"
  while IFS= read -r linha || [ -n "$linha" ]; do
    linha="${linha%$'\r'}"
    [[ "$linha" =~ $padrao ]] || continue
    valor="${BASH_REMATCH[2]}"
    if [[ "$valor" =~ ^\"([^\"]*)\" || "$valor" =~ ^\'([^\']*)\' ]]; then
      valor="${BASH_REMATCH[1]}"
    else
      valor="${valor%%[[:space:]]#*}"
      valor="${valor%"${valor##*[![:space:]]}"}"
    fi
  done < "$APP/.env"
  printf '%s' "$valor"
}

[ "$(id -u)" -eq 0 ] || falha "rode como root (sudo -i)."
[[ "$DOMINIO" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$ ]] || falha "defina DOMINIO (ex.: DOMINIO=suaempresa.com.br)."
[ -n "$REPO_URL" ] || falha "defina REPO_URL (endereço git do projeto)."
case "$(dpkg --print-architecture)" in amd64|arm64) ;; *) falha "arquitetura $(dpkg --print-architecture) não suportada (amd64 ou arm64)." ;; esac
export DEBIAN_FRONTEND=noninteractive

passo "1/8 Pacotes do sistema e firewall (só SSH entra; o site chega pelo túnel)"
apt-get update -q
apt-get upgrade -yq
apt-get install -yq ca-certificates curl gnupg git openssl ufw nginx postgresql redis-server
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw --force enable

passo "2/8 Node.js 22 LTS e cloudflared"
if [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" != "22" ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -yq nodejs
fi
if ! command -v cloudflared >/dev/null; then
  # Repositório oficial da Cloudflare: publica amd64 e arm64
  install -d -m 0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg
  echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' > /etc/apt/sources.list.d/cloudflared.list
  apt-get update -q
  apt-get install -yq cloudflared
fi
systemctl enable --now postgresql redis-server

passo "3/8 Usuário $USUARIO e banco $BANCO"
id "$USUARIO" >/dev/null 2>&1 || useradd --system --create-home --home-dir "/home/$USUARIO" --shell /usr/sbin/nologin "$USUARIO"
install -d -o "$USUARIO" -g "$USUARIO" -m 755 "$APP"
# Duas roles: kore_migrator (dona das tabelas, BYPASSRLS: migrações, login e painel do Super Admin) e kore_app
# (NOSUPERUSER NOBYPASSRLS: a API das empresas, isolada pelo RLS). Senhas novas só no primeiro setup (sem .env)
SENHA_BANCO=""
SENHA_APP=""
criar_role() { # nome senha atributos
  local acao=CREATE
  [ "$(sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname = '$1'")" = 1 ] && acao=ALTER
  # Pela entrada padrão, não na linha de comando: a senha não aparece no "ps" (é hexadecimal, sem aspas a escapar)
  printf "%s ROLE %s WITH LOGIN PASSWORD '%s' %s;\n" "$acao" "$1" "$2" "$3" | sudo -u postgres psql -q -v ON_ERROR_STOP=1 >/dev/null
}
if [ ! -f "$APP/.env" ]; then
  SENHA_BANCO="$(openssl rand -hex 32)"
  SENHA_APP="$(openssl rand -hex 32)"
  criar_role "$ROLE_MIGRADOR" "$SENHA_BANCO" "NOSUPERUSER BYPASSRLS"
  criar_role "$ROLE_APP" "$SENHA_APP" "NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE"
elif ! grep -q '^DATABASE_APP_URL=' "$APP/.env"; then
  # Instalação anterior à multiempresa: cria a role da aplicação e acrescenta a URL dela ao .env
  # A dona antiga das tabelas precisa de BYPASSRLS para as migrações (o RLS é FORCE)
  dona="$(sed -nE 's|^DATABASE_URL=["'"'"']?postgres(ql)?://([^:@/]+)[:@].*|\2|p' "$APP/.env" | tail -1)"
  [ -n "$dona" ] || falha "não achei o usuário em DATABASE_URL no $APP/.env (esperado: postgresql://usuario:senha@host/banco)."
  sudo -u postgres psql -q -v ON_ERROR_STOP=1 -c "ALTER ROLE \"$dona\" BYPASSRLS;" >/dev/null
  SENHA_APP="$(openssl rand -hex 32)"
  criar_role "$ROLE_APP" "$SENHA_APP" "NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE"
  # Por último: é esta linha que faz a próxima execução pular o bloco
  printf '\nDATABASE_APP_URL="postgresql://%s:%s@127.0.0.1:5432/%s"\n' "$ROLE_APP" "$SENHA_APP" "$BANCO" >> "$APP/.env"
fi
# Também na instalação anterior ao painel do Super Admin: sem este segredo a API nova não sobe
if [ -f "$APP/.env" ] && ! grep -qE '^JWT_MASTER_SECRET="?.{32,}' "$APP/.env"; then
  sed -i '/^JWT_MASTER_SECRET=/d' "$APP/.env"
  printf '\nJWT_MASTER_SECRET="%s"\n' "$(openssl rand -hex 32)" >> "$APP/.env"
fi
[ "$(sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = '$BANCO'")" = 1 ] \
  || sudo -u postgres createdb --owner="$ROLE_MIGRADOR" "$BANCO"

passo "4/8 Código em $APP (branch $BRANCH) e .env"
if [ -d "$APP/.git" ]; then
  como_kore git -C "$APP" fetch --prune origin "$BRANCH"
  como_kore git -C "$APP" checkout "$BRANCH"
  como_kore git -C "$APP" pull --ff-only origin "$BRANCH"
else
  [ -z "$(ls -A "$APP")" ] || falha "$APP existe, não está vazio e não é um repositório git."
  como_kore git clone --branch "$BRANCH" "$REPO_URL" "$APP"
fi
if [ ! -f "$APP/.env" ]; then
  (
    umask 077
    cat > "$APP/.env" <<EOF
# Gerado por scripts/setup-vps.sh em $(date +%Y-%m-%dT%H:%M:%S%z). Segredos gerados na hora: não versionar.
NODE_ENV=production
HOST=127.0.0.1
PORT=3333
DATABASE_URL="postgresql://${ROLE_MIGRADOR}:${SENHA_BANCO}@127.0.0.1:5432/${BANCO}"
DATABASE_APP_URL="postgresql://${ROLE_APP}:${SENHA_APP}@127.0.0.1:5432/${BANCO}"
JWT_MASTER_SECRET="$(openssl rand -hex 32)"
JWT_SECRET="$(openssl rand -hex 32)"
JWT_EXPIRES_IN=2h
PAYMENT_WEBHOOK_SECRET="$(openssl rand -hex 32)"
REDIS_URL="redis://127.0.0.1:6379"
# Um proxy na frente da API (nginx local, que já lê o IP real do CF-Connecting-IP)
TRUST_PROXY=1
CORS_ORIGINS="https://painel.${DOMINIO},https://agendar.${DOMINIO}"
LIMPEZA_AGENDAMENTOS_DIAS=30
# Anti-robô do totem (opcional): chaves do Cloudflare Turnstile
TURNSTILE_SECRET_KEY=
TURNSTILE_SITE_KEY=

# Frontend (build do Vite)
VITE_API_URL=/api
VITE_SOCKET_URL=/
VITE_AUTOATENDIMENTO_HOST="agendar.${DOMINIO}"
VITE_TV_HOST="tv.${DOMINIO}"
VITE_AUTOATENDIMENTO_URL="https://agendar.${DOMINIO}"
EOF
  )
  chown "$USUARIO:$USUARIO" "$APP/.env"
  echo ".env criado (permissão 600)."
else
  echo "Mantendo o .env que já existe."
fi
chmod 600 "$APP/.env"
unset SENHA_BANCO

passo "5/8 Dependências, migrations e build"
# devDependencies entram (tsx roda a API e o Vite gera o build); NODE_ENV vazio só durante a instalação
como_kore env -u DATABASE_URL NODE_ENV= npm --prefix "$APP" ci --include=dev
como_kore npm --prefix "$APP/backend" run prisma:generate
# Banco que já tem dados: cópia antes de migrar (no primeiro setup ele está vazio)
if [ -n "$(sudo -u postgres psql -d "$BANCO" -tAc "SELECT to_regclass('public._prisma_migrations')")" ]; then
  # Do usuário da API: o deploy-producao.sh grava os backups dele na mesma pasta
  install -d -o "$USUARIO" -g "$USUARIO" -m 700 "$APP/backups"
  COPIA="$APP/backups/antes-setup-$(date +%Y%m%d-%H%M%S).dump"
  (umask 077; sudo -u postgres pg_dump --format=custom --no-owner "$BANCO" > "$COPIA") && pg_restore --list "$COPIA" >/dev/null \
    || falha "o backup antes da migration falhou: nada foi migrado."
  chown "$USUARIO:$USUARIO" "$COPIA"
  echo "Backup antes da migration: $COPIA"
fi
como_kore env DATABASE_URL="$(ler_env DATABASE_URL)" npm --prefix "$APP/backend" run prisma:deploy
# A API (kore_app) lê e grava os dados das empresas (sempre sob RLS), nunca a tabela do Super Admin. Repetível
sudo -u postgres psql -q -v ON_ERROR_STOP=1 -d "$BANCO" >/dev/null <<SQL
GRANT USAGE ON SCHEMA public TO $ROLE_APP;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO $ROLE_APP;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO $ROLE_APP;
REVOKE ALL ON "SuperAdmin", "_prisma_migrations" FROM $ROLE_APP;
SQL
VARIAVEIS_VITE=()
for chave in VITE_API_URL VITE_SOCKET_URL VITE_AUTOATENDIMENTO_HOST VITE_TV_HOST VITE_AUTOATENDIMENTO_URL; do
  VARIAVEIS_VITE+=("$chave=$(ler_env "$chave")")
done
como_kore env "${VARIAVEIS_VITE[@]}" npm --prefix "$APP" run build
[ -z "$(find "$APP/frontend/dist" -name '*.map' -print -quit)" ] || falha "o build gerou source maps (.map): não publique."
como_kore sh -c "git -C '$APP' rev-parse --short=12 HEAD > '$APP/backend/.versao'"

passo "6/8 Serviço kore-api e nginx"
install -m 644 "$APP/docs/systemd/kore-api.service.example" /etc/systemd/system/kore-api.service
systemctl daemon-reload
systemctl enable kore-api
systemctl restart kore-api
install -m 644 "$APP/docs/nginx/gestao-seguranca.conf" "$APP/docs/nginx/gestao-proxy.conf" /etc/nginx/snippets/
sed -e "s|__DOMINIO__|$DOMINIO|g" -e "s|__CAMINHO_FRONTEND__|$APP/frontend/dist|g" \
  "$APP/docs/nginx-vps-tunnel.conf.example" > /etc/nginx/sites-available/kore-gestao
ln -sf /etc/nginx/sites-available/kore-gestao /etc/nginx/sites-enabled/kore-gestao
rm -f /etc/nginx/sites-enabled/default
nginx -t || falha "configuração do nginx inválida: nada foi recarregado."
systemctl enable nginx
systemctl reload nginx || systemctl restart nginx

# Backup diário às 03:15 (os Termos prometem cópia diária). Idempotente: troca só a linha do backup no crontab do kore
install -d -o "$USUARIO" -g "$USUARIO" -m 700 /var/backups/kore-gestao
LINHA_BACKUP="15 3 * * * $APP/scripts/backup-postgres.sh >> /var/backups/kore-gestao/backup.log 2>&1"
{ crontab -u "$USUARIO" -l 2>/dev/null | grep -v 'backup-postgres.sh' || true; echo "$LINHA_BACKUP"; } | crontab -u "$USUARIO" -
echo "Backup diário agendado (03:15, crontab de $USUARIO). Cópia fora do servidor: RCLONE_REMOTE=... no .env."

echo "Esperando a API em 127.0.0.1:3333/health..."
for _ in $(seq 1 30); do
  [[ "$(curl -fs --max-time 2 http://127.0.0.1:3333/health || true)" == *'"ok"'* ]] && break
  sleep 2
done

passo "7/8 Cloudflare Tunnel"
if systemctl list-unit-files cloudflared.service >/dev/null 2>&1 && systemctl is-enabled --quiet cloudflared 2>/dev/null; then
  echo "cloudflared já instalado como serviço."
elif [ -n "$CLOUDFLARE_TUNNEL_TOKEN" ]; then
  cloudflared service install "$CLOUDFLARE_TUNNEL_TOKEN"
  echo "Túnel instalado como serviço (cloudflared)."
else
  echo "Sem CLOUDFLARE_TUNNEL_TOKEN. Depois de criar o túnel no Zero Trust, rode como root:"
  echo "  cloudflared service install <TOKEN_DO_TUNEL>"
fi

passo "8/8 Teste local (via nginx)"
saude="$(curl -s -o /dev/null -w '%{http_code}' -H "Host: painel.${DOMINIO}" http://127.0.0.1/health)"
publico="$(curl -s -o /dev/null -w '%{http_code}' -H "Host: agendar.${DOMINIO}" http://127.0.0.1/api/clientes)"
echo "painel /health -> $saude (esperado 200); agendar /api/clientes -> $publico (esperado 404)"
[ "$saude" = 200 ] || falha "a API não respondeu pelo nginx. Veja: journalctl -u kore-api -n 100"
[ "$publico" = 404 ] || falha "o host público não está isolado (/api/clientes deveria dar 404)."
echo
echo "Pronto. Painel: https://painel.${DOMINIO}   Totem: https://agendar.${DOMINIO}"
echo "Primeiro acesso: crie o administrador com  sudo -u $USUARIO -H npm --prefix $APP/backend run criar-usuario"
