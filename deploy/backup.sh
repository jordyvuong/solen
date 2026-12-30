#!/bin/sh
# Saves the database and the project files in one archive (ADR 0012).
#   sh deploy/backup.sh [folder]     folder: deploy/backups by default
# The path of the archive is the only line written to stdout.
. "$(dirname "$0")/lib.sh"

out=${1:-$DEPLOY_DIR/backups}
mkdir -p "$out"
out=$(cd "$out" && pwd)
name="solen-$(date -u +%Y%m%d-%H%M%S)"
work=$(mktemp -d "$out/.$name.XXXXXX")

cleanup() {
  rm -rf "$work"
  start_solen
}
trap cleanup EXIT
trap 'exit 1' INT TERM

start_postgres
fingerprint=$(secret_fingerprint)
# Files kept on S3 or WebDAV are not on this server: they cannot be in the archive.
external=$(files 'printf %s "$STORAGE_DRIVER"' </dev/null)
if [ "$external" = local ]; then
  external=''
fi
if [ -z "$external" ] && [ "$(sql "SELECT to_regclass('organization_storage') IS NOT NULL")" = t ]; then
  external=$(sql "SELECT DISTINCT driver FROM organization_storage WHERE driver <> 'local'")
fi

stop_solen
say 'Base de données…'
in_postgres 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' </dev/null >"$work/database.dump"
say 'Fichiers des projets…'
files 'tar -C /data/storage -cf - .' </dev/null >"$work/files.tar"
start_solen

cat >"$work/manifest" <<EOF
format=1
date=$(date -u +%Y-%m-%dT%H:%M:%SZ)
secret=$fingerprint
EOF
tar -C "$work" -cf "$work/archive" manifest database.dump files.tar
mv "$work/archive" "$out/$name.tar"

say "Sauvegarde terminée ($(du -h "$out/$name.tar" | cut -f1))."
if [ -n "$external" ]; then
  say "Attention : des fichiers sont rangés sur un stockage externe (S3 ou WebDAV). Ils ne sont pas dans cette archive : sauvegardez-les là-bas."
fi
say 'Copiez-la hors de ce serveur, avec deploy/.env : sans BETTER_AUTH_SECRET, les secrets gardés en base sont illisibles.'
printf '%s\n' "$out/$name.tar"
