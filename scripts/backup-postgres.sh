#!/usr/bin/env bash
# Backup diário do banco (pg_dump | gzip), 14 dias de retenção local e cópia opcional para a nuvem (rclone, ex.: R2).
#
#   sudo -u kore /var/www/kore-gestao/scripts/backup-postgres.sh
# Agendar todo dia às 03:15 (crontab do kore: sudo crontab -u kore -e):
#   15 3 * * * /var/www/kore-gestao/scripts/backup-postgres.sh >> /var/backups/kore-gestao/backup.log 2>&1
#
# Variáveis: ENV_FILE (padrão /var/www/kore-gestao/.env, de onde vem DATABASE_URL), PASTA_BACKUP
# O dump precisa da role dona (kore_migrator, BYPASSRLS): com a kore_app o RLS da multiempresa esconderia as linhas.
#   (padrão /var/backups/kore-gestao, criada com permissão 700), DIAS_RETENCAO (padrão 14),
#   RCLONE_REMOTE (opcional, ex.: r2:kore-backups/gestao; configure antes com "rclone config" como o mesmo usuário),
#   UPLOADS_PASTA (imagens; padrão <pasta do .env>/backend/storage/uploads/empresas). As duas também podem ficar no .env.
set -euo pipefail

ENV_FILE="${ENV_FILE:-/var/www/kore-gestao/.env}"
PASTA_BACKUP="${PASTA_BACKUP:-/var/backups/kore-gestao}"
DIAS_RETENCAO="${DIAS_RETENCAO:-14}"
RCLONE_REMOTE="${RCLONE_REMOTE:-}"

falha() { echo "$(date -Is) ERRO: $*" >&2; exit 1; }

[ -r "$ENV_FILE" ] || falha "não consegui ler $ENV_FILE."
[[ "$DIAS_RETENCAO" =~ ^[1-9][0-9]*$ ]] || falha "DIAS_RETENCAO precisa ser um número inteiro positivo."
for programa in pg_dump gzip node; do command -v "$programa" >/dev/null || falha "$programa não instalado."; done

# DATABASE_URL do .env sem executá-lo (aceita aspas); a última ocorrência vence, como no dotenv
url="$(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?DATABASE_URL[[:space:]]*=[[:space:]]*["'\'']?([^"'\'']*)["'\'']?[[:space:]]*$/\2/p' "$ENV_FILE" | tail -n 1)"
[ -n "$url" ] || falha "DATABASE_URL não está em $ENV_FILE."
# RCLONE_REMOTE pode ficar no .env: sobrevive a um novo setup-vps.sh, que reescreve a linha do crontab
[ -n "$RCLONE_REMOTE" ] || RCLONE_REMOTE="$(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?RCLONE_REMOTE[[:space:]]*=[[:space:]]*["'\'']?([^"'\'']*)["'\'']?[[:space:]]*$/\2/p' "$ENV_FILE" | tail -n 1)"

# Conexão pelo ambiente (PG*): a senha não aparece no "ps"
# shellcheck disable=SC2016 # o $ é do template literal do JavaScript, não do shell
partes="$(node -e '
  const u = new URL(process.argv[1].split("?")[0]);
  if (!u.hostname || u.pathname.length < 2) throw new Error("sem host ou banco");
  const q = (v) => "\x27" + String(v).replace(/\x27/g, "\x27\\\x27\x27") + "\x27";
  const d = decodeURIComponent;
  console.log(`export PGHOST=${q(d(u.hostname))} PGPORT=${q(u.port || 5432)} PGUSER=${q(d(u.username))} PGPASSWORD=${q(d(u.password))} PGDATABASE=${q(d(u.pathname.slice(1)))}`);
' "$url" 2>/dev/null)" || falha "DATABASE_URL inválida (precisa de host e nome do banco)."
eval "$partes"

umask 077
mkdir -p "$PASTA_BACKUP"
chmod 700 "$PASTA_BACKUP"
destino="$PASTA_BACKUP/${PGDATABASE}-$(date +%Y%m%d-%H%M%S).sql.gz"
temporario="$destino.parcial"
trap 'rm -f "$temporario"' EXIT

# pipefail: falha do pg_dump no meio derruba o backup (o .parcial é apagado, nada incompleto fica com nome final)
pg_dump --no-owner --no-privileges | gzip -9 > "$temporario"
gzip -t "$temporario" || falha "o arquivo gerado não é um gzip válido."
[ "$(gzip -dc "$temporario" | head -c 1 | wc -c)" -eq 1 ] || falha "backup vazio."
chmod 600 "$temporario"
mv "$temporario" "$destino"
echo "$(date -Is) Backup: $destino ($(du -h "$destino" | cut -f1))"

# Imagens enviadas pelas empresas (logo e capa do login): não estão no banco. UPLOADS_PASTA do .env ou a pasta padrão
uploads="$(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?UPLOADS_PASTA[[:space:]]*=[[:space:]]*["'\'']?([^"'\'']*)["'\'']?[[:space:]]*$/\2/p' "$ENV_FILE" | tail -n 1)"
uploads="${uploads:-$(dirname "$ENV_FILE")/backend/storage/uploads/empresas}"
destino_uploads=""
erro_uploads=0
if [ -d "$uploads" ]; then
  destino_uploads="$PASTA_BACKUP/uploads-$(date +%Y%m%d-%H%M%S).tar.gz"
  tar -czf "$destino_uploads.parcial" -C "$uploads" . && chmod 600 "$destino_uploads.parcial" && mv "$destino_uploads.parcial" "$destino_uploads" \
    || { rm -f "$destino_uploads.parcial"; destino_uploads=""; erro_uploads=1; echo "$(date -Is) ERRO: o backup das imagens ($uploads) falhou; o do banco segue para a nuvem." >&2; }
  [ -z "$destino_uploads" ] || echo "$(date -Is) Imagens: $destino_uploads"
fi

# Retenção local: apaga os que passaram do prazo (só os deste banco, só .sql.gz)
find "$PASTA_BACKUP" -maxdepth 1 -type f -name "${PGDATABASE}-*.sql.gz" -mtime +"$((DIAS_RETENCAO - 1))" -print -delete
find "$PASTA_BACKUP" -maxdepth 1 -type f -name "uploads-*.tar.gz" -mtime +"$((DIAS_RETENCAO - 1))" -print -delete

if [ -n "$RCLONE_REMOTE" ]; then
  command -v rclone >/dev/null || falha "RCLONE_REMOTE definido, mas o rclone não está instalado (apt install rclone)."
  for arquivo in "$destino" ${destino_uploads:+"$destino_uploads"}; do rclone copy --no-traverse "$arquivo" "$RCLONE_REMOTE" || falha "envio de $arquivo para $RCLONE_REMOTE falhou (o backup local ficou em $PASTA_BACKUP)."; done
  echo "$(date -Is) Enviado para $RCLONE_REMOTE"
fi

# Falha das imagens não impede o envio do banco, mas o cron precisa ver o erro
[ "$erro_uploads" -eq 0 ] || exit 1
