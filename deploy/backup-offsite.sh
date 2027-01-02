#!/bin/sh
# The scheduled backup: an archive made by backup.sh, sent encrypted to an SFTP server
# with restic, and recorded in Solen, which warns the administrators (ADR 0012).
#   sh deploy/backup-offsite.sh             back up and send (what cron runs)
#   sh deploy/backup-offsite.sh list        the backups kept on the server
#   sh deploy/backup-offsite.sh fetch [id]  bring one back into deploy/backups (latest by default)
. "$(dirname "$0")/lib.sh"

# The archive is sent under one name, so that restic only sends what changed.
NAME=solen.tar

# restic in its own container, with the SSH key and the known hosts of deploy/ssh.
MOUNT=''
restic() {
  compose run --rm --no-deps -T ${MOUNT:+-v "$MOUNT"} backup "$@" </dev/null
}

[ -f "$DEPLOY_DIR/ssh/known_hosts" ] ||
  fail "$DEPLOY_DIR/ssh/known_hosts est introuvable (docs/installation.md)."
compose run --rm --no-deps -T --entrypoint sh backup \
  -c '[ -n "$RESTIC_REPOSITORY" ] && [ -n "$RESTIC_PASSWORD" ]' </dev/null >/dev/null 2>&1 ||
  fail 'remplissez BACKUP_REPOSITORY et BACKUP_PASSWORD dans deploy/.env.'

send() {
  start_postgres
  say 'Copie locale…'
  archive=$(sh "$DEPLOY_DIR/backup.sh" "$work")
  mv "$archive" "$work/$NAME"
  du -k "$work/$NAME" | awk '{ print $1 * 1024 }' >"$work/size"

  say 'Envoi vers le serveur de sauvegarde…'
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
  MOUNT="$work:/backup:ro"
  restic backup --host solen --tag solen "/backup/$NAME"
  MOUNT=''
  say 'Tri des anciennes sauvegardes…'
  restic forget --host solen --tag solen --group-by host,tags \
    --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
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

case "${1:-run}" in
  run) run ;;
  list) restic snapshots --host solen --tag solen ;;
  fetch)
    id=${2:-latest}
    mkdir -p "$DEPLOY_DIR/backups"
    out="$DEPLOY_DIR/backups/solen-sftp-$(date -u +%Y%m%d-%H%M%S).tar"
    restic dump --host solen --tag solen "$id" "/backup/$NAME" >"$out" || {
      rm -f "$out"
      fail 'la sauvegarde n’a pas pu être récupérée.'
    }
    say 'Restaurez-la avec : sh deploy/restore.sh <archive>'
    printf '%s\n' "$out"
    ;;
  *) fail 'utilisation : sh deploy/backup-offsite.sh [run|list|fetch [id]]' ;;
esac
