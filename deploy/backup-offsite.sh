#!/bin/sh
# The scheduled backup: the database and the project files, sent encrypted to an SFTP
# server with restic, and recorded in Solen, which warns the administrators (ADR 0012).
#   sh deploy/backup-offsite.sh                        back up and send (what cron runs)
#   sh deploy/backup-offsite.sh list                   the backups kept on the server
#   sh deploy/backup-offsite.sh restore [id] [--yes]   replace the data with one (latest)
. "$(dirname "$0")/lib.sh"

# restic in its own container, with the SSH key of deploy/ssh and the project files.
# MOUNT adds the folder of the database dump.
MOUNT=''
restic() {
  compose run --rm --no-deps -T ${MOUNT:+-v "$MOUNT"} backup "$@" </dev/null
}

[ -f "$DEPLOY_DIR/ssh/known_hosts" ] ||
  fail "$DEPLOY_DIR/ssh/known_hosts est introuvable (docs/installation.md)."
compose run --rm --no-deps -T --entrypoint sh backup \
  -c '[ -n "$RESTIC_REPOSITORY" ] && [ -n "$RESTIC_PASSWORD" ]' </dev/null >/dev/null 2>&1 ||
  fail 'remplissez BACKUP_REPOSITORY et BACKUP_PASSWORD dans deploy/.env.'

# One repository, one host: each run only reads what changed since the one before.
send_paths() {
  tag=$1
  shift
  restic backup --host solen --tag "$tag" --group-by host \
    --exclude /data/storage/.restore-tmp "$@"
}

send() {
  start_postgres
  # 10: there is no repository yet. Anything else (wrong password, no access) stops here.
  status=0
  restic cat config >/dev/null 2>&1 || status=$?
  if [ "$status" -eq 10 ]; then
    restic init
  elif [ "$status" -ne 0 ]; then
    restic cat config >/dev/null
  fi
  # Only the locks left by a run that died.
  restic unlock

  say 'Envoi des fichiers modifiés, Solen allumé…'
  # 3: a file was renamed or deleted while it was read. The second pass settles it.
  status=0
  send_paths warmup /data/storage || status=$?
  [ "$status" -eq 0 ] || [ "$status" -eq 3 ] || exit "$status"

  # Short stop: the database and what changed in the meantime, taken together.
  stop_solen
  say 'Base de données…'
  # What restic reads is kept apart from the log of the run.
  mkdir "$work/data"
  # Not compressed: restic compresses, and only sends the parts that changed.
  in_postgres 'pg_dump -U "$POSTGRES_USER" -Fc -Z0 "$POSTGRES_DB"' </dev/null >"$work/data/database.dump"
  cat >"$work/data/manifest" <<EOF
format=1
date=$(date -u +%Y-%m-%dT%H:%M:%SZ)
secret=$(secret_fingerprint)
EOF
  MOUNT="$work/data:/backup:ro"
  send_paths solen /data/storage /backup
  MOUNT=''
  start_solen

  restic stats latest --host solen --tag solen --mode restore-size --json |
    sed -n 's/.*"total_size":\([0-9]*\).*/\1/p' >"$work/size"

  say 'Tri des anciennes sauvegardes…'
  restic forget --host solen --tag warmup --group-by host --keep-last 1
  compose run --rm --no-deps -T --entrypoint sh backup -c \
    'restic forget --host solen --tag solen --group-by host,tags --prune \
       --keep-daily "$KEEP_DAILY" --keep-weekly "$KEEP_WEEKLY" --keep-monthly "$KEEP_MONTHLY"' </dev/null
  restic check
}

# Records the run in Solen. A failed one is e-mailed to the administrators.
report() {
  compose run --rm --no-deps -T worker backup-report "$@"
}

run() {
  mkdir -p "$DEPLOY_DIR/backups"
  lock="$DEPLOY_DIR/backups/.offsite.lock"
  if [ -f "$lock" ] && kill -0 "$(cat "$lock")" 2>/dev/null; then
    fail 'une sauvegarde est déjà en cours.'
  fi
  echo $$ >"$lock"
  work=$(mktemp -d "$DEPLOY_DIR/backups/.offsite.XXXXXX")
  trap 'rm -rf "$work" "$lock"' EXIT
  trap 'exit 1' INT TERM

  started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  # What is said shows as it happens and is kept for the report. The subshell stops at the
  # first failure: never put it in an `if` or before `||`, which would turn `set -e` off.
  set +e
  {
    (
      set -e
      # Whatever stops the run, Solen does not stay stopped.
      trap start_solen EXIT
      trap 'exit 1' INT TERM
      send
    )
    echo $? >"$work/result"
  } 2>&1 | tee "$work/log" >&2
  set -e

  if [ "$(cat "$work/result")" = 0 ]; then
    report success "$started" "$(cat "$work/size")" </dev/null ||
      say 'Attention : la sauvegarde est faite, mais Solen n’a pas pu l’enregistrer.'
    say 'Sauvegarde envoyée.'
  else
    tail -n 20 "$work/log" | report failure "$started" ||
      say 'Attention : Solen n’a pas pu prévenir les administrateurs.'
    fail 'la sauvegarde n’a pas été envoyée.'
  fi
}

# A file of the backup's own folder (database dump, manifest), written where asked.
read_saved() {
  restic dump --host solen --tag solen "$1" "/backup/$2" >"$work/$2"
}

restore() {
  id=latest
  yes=''
  for argument in "$@"; do
    case "$argument" in
      --yes) yes=--yes ;;
      *) id=$argument ;;
    esac
  done

  mkdir -p "$DEPLOY_DIR/backups"
  work=$(mktemp -d "$DEPLOY_DIR/backups/.restore.XXXXXX")
  trap 'status=$?; rm -rf "$work"; [ "$status" -eq 0 ] || restore_failed' EXIT
  trap 'exit 1' INT TERM

  { read_saved "$id" manifest && read_saved "$id" database.dump; } ||
    fail 'la sauvegarde n’a pas pu être lue, rien n’a changé.'
  grep -qx 'format=1' "$work/manifest" || fail 'ce format de sauvegarde n’est pas connu de cette version.'
  say "Sauvegarde du $(sed -n 's/^date=//p' "$work/manifest")."
  warn_other_secret "$(sed -n 's/^secret=//p' "$work/manifest")"
  confirm_restore "$yes"

  start_postgres
  load_database "$work/database.dump"

  stop_solen
  say 'Lecture des fichiers…'
  files 'rm -rf /data/storage/.restore-tmp && mkdir /data/storage/.restore-tmp' </dev/null
  BACKUP_STORAGE_MODE=rw restic restore "$id:/data/storage" --host solen --tag solen \
    --target /data/storage/.restore-tmp

  replace_with_restored
}

command=${1:-run}
[ "$#" -eq 0 ] || shift
case "$command" in
  run) run ;;
  list) restic snapshots --host solen --tag solen ;;
  restore) restore "$@" ;;
  *) fail 'utilisation : sh deploy/backup-offsite.sh [run|list|restore [id] [--yes]]' ;;
esac
