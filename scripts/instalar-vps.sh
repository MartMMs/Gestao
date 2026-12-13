#!/usr/bin/env bash
# Primeiro deploy em VPS Linux (Ubuntu/Debian) usando o banco de produção "gestao" (sem dados demo).
# Instala dependências, cria o banco PostgreSQL, configura o .env, aplica migrations, gera o build,
# cria o serviço systemd (gestao-api) e configura o Nginx com HTTPS (Let's Encrypt).
#
# Pré-requisito (no painel do seu domínio):
#   Crie registros DNS tipo A apontando para o IP público desta VPS:
#     painel.<DOMINIO>   -> IP da VPS
#     agendar.<DOMINIO>  -> IP da VPS
#     tv.<DOMINIO>       -> IP da VPS
#
# Uso (dentro da pasta do projeto na VPS, ex.: /var/www/gestao):
#   DOMINIO=suaempresa.com.br EMAIL_SSL=voce@suaempresa.com.br ./scripts/instalar-vps.sh
#
# Variáveis opcionais:
#   DB_NAME=gestao          Nome do banco PostgreSQL (padrão: gestao; recusa nomes demo/teste)
#   DB_USER=gestao          Usuário do PostgreSQL (padrão: gestao)
#   DATABASE_URL=...        Use um PostgreSQL externo/existente em vez de criar um local
#   SERVICO_API=gestao-api  Nome da unidade do systemd (padrão: gestao-api)
#   PORTA_API=3333          Porta interna da API em 127.0.0.1 (padrão: 3333)
#   PULAR_PACOTES=1         Pula apt-get (use se Node 20+, Postgres, Redis e Nginx já estão instalados)
#   PULAR_SSL=1             Pula emissão de certificado SSL (use se o DNS ainda não propagou)
#
# Para atualizações futuras (depois do git pull), use o script com backup e rollback automático:
#   SERVICO_API=gestao-api ./scripts/deploy-producao.sh
set -Eeuo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
RAIZ="$PWD"

DOMINIO="${DOMINIO:-}"
EMAIL_SSL="${EMAIL_SSL:-}"
DB_NAME="${DB_NAME:-gestao}"
DB_USER="${DB_USER:-gestao}"
SERVICO_API="${SERVICO_API:-gestao-api}"
PORTA_API="${PORTA_API:-3333}"
PULAR_PACOTES="${PULAR_PACOTES:-0}"
PULAR_SSL="${PULAR_SSL:-0}"
USUARIO_APP="${USUARIO_APP:-${SUDO_USER:-$(id -un)}}"

falha() { echo "ERRO: $*" >&2; exit 1; }
passo() { echo; echo "==> $*"; }
aviso() { echo "AVISO: $*" >&2; }

# Executa comando como root (direto se já for root, ou via sudo)
como_root() {
  if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo "$@"; fi
}

# Executa comando como o usuário da aplicação (evita criar node_modules/dist pertencentes ao root)
como_app() {
  if [ "$(id -un)" = "$USUARIO_APP" ]; then
    "$@"
  else
    sudo -u "$USUARIO_APP" -H "$@"
  fi
}

# Lê CHAVE=VALOR de um .env sem executar código (mesma lógica do scripts/deploy-producao.sh)
ler_env() {
  local arquivo="$1" chave="$2" linha valor=""
  local padrao="^[[:space:]]*(export[[:space:]]+)?${chave}[[:space:]]*=[[:space:]]*(.*)$"
  [ -f "$arquivo" ] || return 0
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
  done < "$arquivo"
  printf '%s' "$valor"
}

passo "1/8 Conferindo parâmetros e ambiente"
[ -n "$DOMINIO" ] || falha "defina DOMINIO (ex.: DOMINIO=suaempresa.com.br EMAIL_SSL=voce@suaempresa.com.br ./scripts/instalar-vps.sh)."
[[ "$DOMINIO" =~ ^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$ ]] || falha "DOMINIO inválido ('$DOMINIO'): informe só o domínio, sem http:// ou barra (ex.: suaempresa.com.br)."
if [ "$PULAR_SSL" != "1" ] && [ -z "$EMAIL_SSL" ]; then
  falha "defina EMAIL_SSL para o certificado HTTPS (ex.: EMAIL_SSL=voce@suaempresa.com.br) ou use PULAR_SSL=1."
fi
[[ "$DB_NAME" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]] || falha "DB_NAME inválido ('$DB_NAME'): use apenas letras, números e underline."
[[ "$DB_USER" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]] || falha "DB_USER inválido ('$DB_USER'): use apenas letras, números e underline."
[[ "$PORTA_API" =~ ^[0-9]+$ ]] || falha "PORTA_API inválida ('$PORTA_API')."

# Impede usar banco demo/teste por engano em produção
DB_NAME_MINUSCULO="$(printf '%s' "$DB_NAME" | tr '[:upper:]' '[:lower:]')"
if [ "${PERMITIR_BANCO_TESTE:-0}" != "1" ] && [[ "$DB_NAME_MINUSCULO" == *demo* || "$DB_NAME_MINUSCULO" == *test* ]]; then
  falha "DB_NAME ('$DB_NAME') parece um banco de teste/demo. Use o banco real (ex.: DB_NAME=gestao)."
fi

if [ "$USUARIO_APP" = "root" ]; then
  aviso "rodando como root sem SUDO_USER. Recomenda-se rodar com um usuário comum usando sudo (ou defina USUARIO_APP=seu_usuario)."
fi
if [ "$(id -u)" -ne 0 ]; then
  command -v sudo >/dev/null || falha "instale o sudo ou execute como root."
  sudo -v
fi

AGENDAR="agendar.$DOMINIO"
PAINEL="painel.$DOMINIO"
TV="tv.$DOMINIO"
echo "Projeto: $RAIZ"
echo "Usuário da aplicação: $USUARIO_APP"
echo "Domínios: $PAINEL | $AGENDAR | $TV"
echo "Banco PostgreSQL: $DB_NAME"

# Evita conflito com um backend/.env antigo de teste (o sistema lê o .env da raiz)
if [ -f "$RAIZ/backend/.env" ]; then
  aviso "encontrei backend/.env antigo. Movendo para backend/.env.antigo para o Prisma usar sempre o .env da raiz."
  mv "$RAIZ/backend/.env" "$RAIZ/backend/.env.antigo"
fi

passo "2/8 Instalando pacotes do sistema (Node.js 22, PostgreSQL, Redis, Nginx, Certbot)"
if [ "$PULAR_PACOTES" = "1" ]; then
  echo "PULAR_PACOTES=1: pulando instalação via apt-get."
else
  command -v apt-get >/dev/null || falha "este script usa apt-get (Ubuntu/Debian). Instale Node 22, PostgreSQL, Redis, Nginx e Certbot manualmente e rode com PULAR_PACOTES=1."
  como_root apt-get update -y
  como_root apt-get install -y curl ca-certificates gnupg openssl git postgresql postgresql-contrib redis-server nginx certbot python3-certbot-nginx

  NODE_MAJOR="$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || echo 0)"
  if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
    echo "Instalando Node.js 22 LTS..."
    curl -fsSL https://deb.nodesource.com/setup_22.x | como_root bash -
    como_root apt-get install -y nodejs
  fi
fi

for cmd in node npm psql pg_dump pg_restore redis-cli nginx openssl; do
  command -v "$cmd" >/dev/null || falha "programa obrigatório não encontrado: $cmd"
done

como_root systemctl enable --now postgresql redis-server nginx

passo "3/8 Preparando o banco PostgreSQL ($DB_NAME) e o arquivo .env"
URL_DO_ENV="$(ler_env "$RAIZ/.env" DATABASE_URL)"
JWT_DO_ENV="$(ler_env "$RAIZ/.env" JWT_SECRET)"

if [ -n "${DATABASE_URL:-}" ]; then
  echo "Usando DATABASE_URL informada pelo ambiente (pulando criação do banco local)."
elif [ -n "$URL_DO_ENV" ]; then
  echo "Mantendo DATABASE_URL já configurada em .env."
  DATABASE_URL="$URL_DO_ENV"
else
  DB_PASS="$(openssl rand -hex 24)"
  USUARIO_EXISTE="$(como_root su - postgres -c "psql -tAc \"SELECT 1 FROM pg_roles WHERE rolname='${DB_USER}'\"" | tr -d '[:space:]')"
  if [ "$USUARIO_EXISTE" = "1" ]; then
    echo "Usuário PostgreSQL '$DB_USER' já existe; atualizando senha para o novo .env..."
    como_root su - postgres -c "psql -v ON_ERROR_STOP=1" <<SQL
ALTER ROLE "${DB_USER}" WITH LOGIN PASSWORD '${DB_PASS}';
SQL
  else
    echo "Criando usuário PostgreSQL '$DB_USER'..."
    como_root su - postgres -c "psql -v ON_ERROR_STOP=1" <<SQL
CREATE ROLE "${DB_USER}" WITH LOGIN PASSWORD '${DB_PASS}';
SQL
  fi

  BANCO_EXISTE="$(como_root su - postgres -c "psql -tAc \"SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'\"" | tr -d '[:space:]')"
  if [ "$BANCO_EXISTE" = "1" ]; then
    echo "Banco '$DB_NAME' já existe (dados preservados)."
  else
    echo "Criando banco '$DB_NAME'..."
    como_root su - postgres -c "psql -v ON_ERROR_STOP=1" <<SQL
CREATE DATABASE "${DB_NAME}" OWNER "${DB_USER}";
SQL
  fi
  DATABASE_URL="postgresql://${DB_USER}:${DB_PASS}@127.0.0.1:5432/${DB_NAME}"
  unset DB_PASS
fi

if [ -f "$RAIZ/.env" ]; then
  echo "Arquivo .env já existe: preservando segredos existentes (backup em .env.backup)."
  cp -p "$RAIZ/.env" "$RAIZ/.env.backup"
  chmod 600 "$RAIZ/.env.backup"
fi

JWT_SECRET="${JWT_DO_ENV:-$(openssl rand -hex 32)}"

if [ ! -f "$RAIZ/.env" ] || [ "${REGERAR_ENV:-0}" = "1" ]; then
  (
    umask 077
    cat > "$RAIZ/.env" <<EOF
# Gerado por scripts/instalar-vps.sh em $(date +%Y-%m-%dT%H:%M:%S%z)
NODE_ENV=production
DATABASE_URL="${DATABASE_URL}"
JWT_SECRET="${JWT_SECRET}"
PORT=${PORTA_API}
HOST=127.0.0.1
JWT_EXPIRES_IN=2h
REDIS_URL="redis://127.0.0.1:6379"
TRUST_PROXY=1
CORS_ORIGINS="https://${AGENDAR},https://${PAINEL},https://${TV}"
LIMPEZA_AGENDAMENTOS_DIAS=30

# Frontend (build do Vite)
VITE_API_URL=/api
VITE_SOCKET_URL=/
VITE_AUTOATENDIMENTO_HOST="${AGENDAR}"
VITE_TV_HOST="${TV}"
VITE_AUTOATENDIMENTO_URL="https://${AGENDAR}"
EOF
  )
  como_root chown "${USUARIO_APP}:${USUARIO_APP}" "$RAIZ/.env"
  como_root chmod 600 "$RAIZ/.env"
  echo "Arquivo .env criado em $RAIZ/.env (permissão 600)."
else
  echo "Mantendo .env atual. Se precisar recriar com os novos domínios, rode com REGERAR_ENV=1."
fi

passo "4/8 Instalando dependências do Node e aplicando migrations no banco"
como_app env -u DATABASE_URL NODE_ENV= npm ci --include=dev
como_app npm --prefix backend run prisma:generate
como_app env DATABASE_URL="$DATABASE_URL" npm --prefix backend run prisma:deploy

passo "5/8 Gerando build de produção do frontend"
como_app npm run build
if [ -n "$(find "$RAIZ/frontend/dist" -name '*.map' -print -quit)" ]; then
  falha "o build gerou arquivos .map: verifique frontend/vite.config.ts antes de publicar."
fi
[ -f "$RAIZ/frontend/dist/favicon.svg" ] || aviso "favicon.svg não encontrado em frontend/dist/."

VERSAO_ATUAL="$(git rev-parse --short=12 HEAD 2>/dev/null || echo manual)"
printf '%s\n' "$VERSAO_ATUAL" > "$RAIZ/backend/.versao"
como_root chown "${USUARIO_APP}:${USUARIO_APP}" "$RAIZ/backend/.versao"

passo "6/8 Configurando serviço systemd ($SERVICO_API)"
NODE_BIN="$(command -v node)"
como_root tee "/etc/systemd/system/${SERVICO_API}.service" >/dev/null <<EOF
[Unit]
Description=Gestao API (Node.js)
After=network-online.target postgresql.service redis-server.service
Wants=network-online.target

[Service]
Type=simple
User=${USUARIO_APP}
WorkingDirectory=${RAIZ}/backend
EnvironmentFile=${RAIZ}/.env
ExecStart=${NODE_BIN} ${RAIZ}/node_modules/tsx/dist/cli.mjs server.ts
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

como_root systemctl daemon-reload
como_root systemctl enable "$SERVICO_API"
como_root systemctl restart "$SERVICO_API"

echo "Aguardando a API responder em http://127.0.0.1:${PORTA_API}/health..."
SAUDAVEL=0
for _ in $(seq 1 30); do
  if curl -fsS --max-time 2 "http://127.0.0.1:${PORTA_API}/health" 2>/dev/null | grep -q '"ok"'; then
    SAUDAVEL=1
    break
  fi
  sleep 1
done
if [ "$SAUDAVEL" != "1" ]; then
  como_root journalctl -u "$SERVICO_API" -n 40 --no-pager >&2 || true
  falha "a API não respondeu ok em http://127.0.0.1:${PORTA_API}/health."
fi
printf '%s\n' "$VERSAO_ATUAL" > "$RAIZ/.versao-publicada"
como_root chown "${USUARIO_APP}:${USUARIO_APP}" "$RAIZ/.versao-publicada"
echo "API rodando e saudável (versão $VERSAO_ATUAL)."

passo "7/8 Configurando Nginx e certificado HTTPS"
# Verifica se o usuário do Nginx (www-data) consegue enxergar frontend/dist
if id www-data >/dev/null 2>&1; then
  if ! como_root su -s /bin/sh www-data -c "test -r '$RAIZ/frontend/dist/index.html'"; then
    aviso "o usuário www-data (Nginx) não consegue ler $RAIZ/frontend/dist/index.html."
    aviso "Se o projeto está dentro de /home/..., mova para /var/www/gestao ou libere travessia com: chmod o+x $(dirname "$RAIZ") && chmod -R a+rX '$RAIZ/frontend/dist'"
  fi
fi

como_root mkdir -p /etc/nginx/snippets /var/www/certbot
como_root cp "$RAIZ/docs/nginx/gestao-seguranca.conf" /etc/nginx/snippets/gestao-seguranca.conf
como_root cp "$RAIZ/docs/nginx/gestao-proxy.conf" /etc/nginx/snippets/gestao-proxy.conf

# Remove o site default se ainda estiver habilitado (evita conflito de default_server na porta 80)
if [ -L /etc/nginx/sites-enabled/default ]; then
  como_root rm -f /etc/nginx/sites-enabled/default
fi

if [ "$PULAR_SSL" = "1" ]; then
  aviso "PULAR_SSL=1: pulando certificado HTTPS e ativação do bloco SSL do Nginx."
  echo "Quando o DNS apontar para esta VPS, rode novamente sem PULAR_SSL=1:"
  echo "  DOMINIO=$DOMINIO EMAIL_SSL=seu@email.com PULAR_PACOTES=1 ./scripts/instalar-vps.sh"
else
  # Sobe configuração HTTP temporária só para validar o desafio ACME do Let's Encrypt
  como_root tee /etc/nginx/sites-available/gestao >/dev/null <<EOF
server {
  listen 80;
  listen [::]:80;
  server_name ${AGENDAR} ${PAINEL} ${TV};
  location /.well-known/acme-challenge/ { root /var/www/certbot; }
  location / { return 444; }
}
EOF
  como_root ln -sfn /etc/nginx/sites-available/gestao /etc/nginx/sites-enabled/gestao
  como_root nginx -t
  como_root systemctl reload nginx

  echo "Emitindo/validando certificado HTTPS para ${AGENDAR}, ${PAINEL} e ${TV}..."
  como_root certbot certonly --webroot -w /var/www/certbot \
    -d "$AGENDAR" -d "$PAINEL" -d "$TV" \
    --cert-name "$AGENDAR" \
    --non-interactive --agree-tos -m "$EMAIL_SSL" --keep-until-expiring

  # Monta a configuração final de produção a partir de docs/nginx-https.conf.example
  NGINX_TEMP="$(mktemp)"
  sed \
    -e "s|suaempresa\.com|${DOMINIO}|g" \
    -e "s|/var/www/gestao|${RAIZ}|g" \
    -e "s|127\.0\.0\.1:3333|127.0.0.1:${PORTA_API}|g" \
    "$RAIZ/docs/nginx-https.conf.example" > "$NGINX_TEMP"

  # Compatibilidade com Nginx < 1.25.1 (Ubuntu 22.04/24.04): converte "http2 on;" para "listen 443 ssl http2;"
  NGINX_VER="$(nginx -v 2>&1 | sed -E 's/.*nginx\/([0-9]+\.[0-9]+\.[0-9]+).*/\1/' || echo 0.0.0)"
  if [ "$(printf '%s\n%s\n' "1.25.1" "$NGINX_VER" | sort -V | head -n1)" != "1.25.1" ]; then
    echo "Nginx $NGINX_VER (< 1.25.1): ajustando diretiva http2 para sintaxe compatível..."
    sed -i \
      -e 's/listen 443 ssl;/listen 443 ssl http2;/g' \
      -e 's/listen \[::\]:443 ssl;/listen [::]:443 ssl http2;/g' \
      -e '/^[[:space:]]*http2 on;[[:space:]]*$/d' \
      "$NGINX_TEMP"
  fi

  como_root mv "$NGINX_TEMP" /etc/nginx/sites-available/gestao
  como_root chmod 644 /etc/nginx/sites-available/gestao
  como_root ln -sfn /etc/nginx/sites-available/gestao /etc/nginx/sites-enabled/gestao
  como_root nginx -t
  como_root systemctl reload nginx
fi

passo "8/8 Instalação concluída!"
cat <<EOF

Sistema publicado no banco "${DB_NAME}" (sem dados de teste).

Endereços:
  Painel da equipe: https://${PAINEL}
  Totem (clientes): https://${AGENDAR}
  Painel da TV:     https://${TV}

Próximo passo obrigatório — crie o primeiro usuário administrador:
  cd ${RAIZ}
  npm --prefix backend run criar-usuario -- --usuario admin --nome "Administrador" --papel admin

Para testar tudo no ar:
  npm run check:site -- https://${PAINEL} --sem-psi

Para atualizar o sistema nas próximas vezes (com backup e rollback automático):
  cd ${RAIZ}
  git pull
  SERVICO_API=${SERVICO_API} ./scripts/deploy-producao.sh

Logs da API:
  journalctl -u ${SERVICO_API} -f
EOF
