#!/usr/bin/env bash
# Tägliche, verschlüsselte Off-site-Sicherung der Lane-1-Datenbank.
#
# Ablauf: pg_dump (Custom-Format) → direkt per Pipe mit age für den
# öffentlichen Schlüssel der Betreiber:in verschlüsseln (ein Klartext-Dump
# berührt nie die Platte) → per rsync (über SSH) zu einem Speicher bei einem
# anderen Anbieter in der EU hochladen → lokale und entfernte Sicherungen
# löschen, die älter als die Aufbewahrungsfrist sind (Standard 30 Tage).
# Jeder Fehler beendet das Skript mit einem Exit-Code ungleich 0 und einem
# Eintrag im Fehlerprotokoll.
#
# Der private Schlüssel liegt NIE auf dem Server; er wird nur zum
# Wiederherstellen gebraucht (docs/deployment/restore-runbook.md).
#
# Konfiguration über Umgebungsvariablen (z. B. in /etc/lane1/backup.env,
# eingebunden über den Cron-Eintrag, siehe docs/deployment/deployment.md):
#   BACKUP_REMOTE           Pflicht. rsync-Ziel, z. B. u123@u123.your-storagebox.de:lane1
#   BACKUP_AGE_RECIPIENT    Pflicht. Öffentlicher age-Schlüssel (age1…)
#   BACKUP_DIR              Lokales Verzeichnis (Standard: /home/deploy/backups)
#   BACKUP_PG_ARGS          Verbindungsargumente für pg_dump
#                           (Standard: -h 127.0.0.1 -U lane1_app lane1; Passwort aus ~/.pgpass)
#   BACKUP_RETENTION_DAYS   Aufbewahrung in Tagen (Standard: 30)
#   BACKUP_SSH_KEY          Optional: SSH-Schlüssel für das Ziel
#   BACKUP_SSH_PORT         Optional: SSH-Port des Ziels (z. B. 23 bei Hetzner Storage Box)
#   BACKUP_LOG              Fehlerprotokoll (Standard: $BACKUP_DIR/backup-errors.log)
set -Eeuo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/home/deploy/backups}"
BACKUP_PG_ARGS="${BACKUP_PG_ARGS:--h 127.0.0.1 -U lane1_app lane1}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
BACKUP_LOG="${BACKUP_LOG:-$BACKUP_DIR/backup-errors.log}"

STEP="Start"
TMP_FILE=""
EMPTY_DIR=""

log_error() {
  mkdir -p "$(dirname "$BACKUP_LOG")" 2>/dev/null || true
  echo "$(date -u +%FT%TZ) lane1-backup FEHLER [$STEP]: $1" | tee -a "$BACKUP_LOG" >&2
}

cleanup() {
  [ -n "$TMP_FILE" ] && rm -f "$TMP_FILE"
  [ -n "$EMPTY_DIR" ] && rm -rf "$EMPTY_DIR"
  return 0
}

on_error() {
  local status=$?
  log_error "Schritt fehlgeschlagen (Exit-Code $status). Details siehe Ausgabe oben bzw. Cron-Mail."
  exit "$status"
}
trap on_error ERR
trap cleanup EXIT

STEP="Konfiguration"
if [ -z "${BACKUP_REMOTE:-}" ] || [ -z "${BACKUP_AGE_RECIPIENT:-}" ]; then
  log_error "BACKUP_REMOTE und BACKUP_AGE_RECIPIENT müssen gesetzt sein."
  exit 2
fi
case "$BACKUP_RETENTION_DAYS" in
  ''|*[!0-9]*) log_error "BACKUP_RETENTION_DAYS muss eine ganze Zahl sein."; exit 2 ;;
esac
for tool in pg_dump age rsync; do
  command -v "$tool" >/dev/null 2>&1 || { log_error "$tool ist nicht installiert."; exit 2; }
done
mkdir -p "$BACKUP_DIR"

RSYNC_SSH=(ssh -o BatchMode=yes)
[ -n "${BACKUP_SSH_KEY:-}" ] && RSYNC_SSH+=(-i "$BACKUP_SSH_KEY")
[ -n "${BACKUP_SSH_PORT:-}" ] && RSYNC_SSH+=(-p "$BACKUP_SSH_PORT")
rsync_remote() { rsync -e "${RSYNC_SSH[*]}" "$@"; }

STAMP="$(date -u +%Y-%m-%dT%H%M%SZ)"
NAME="lane1-$STAMP.dump.age"
TARGET="$BACKUP_DIR/$NAME"
TMP_FILE="$BACKUP_DIR/.$NAME.partial"

# 1) Sichern und verschlüsseln in einem Schritt. pipefail sorgt dafür, dass
#    ein Fehler von pg_dump ebenso zum Abbruch führt wie einer von age.
STEP="pg_dump/Verschlüsselung"
# shellcheck disable=SC2086 # BACKUP_PG_ARGS ist bewusst eine Argumentliste
if ! pg_dump -Fc $BACKUP_PG_ARGS | age -r "$BACKUP_AGE_RECIPIENT" -o "$TMP_FILE"; then
  log_error "pg_dump oder age ist fehlgeschlagen; es wurde keine Sicherung geschrieben."
  exit 1
fi
mv "$TMP_FILE" "$TARGET"
TMP_FILE=""

# 2) Hochladen.
STEP="Upload"
if ! rsync_remote -t -- "$TARGET" "$BACKUP_REMOTE/"; then
  log_error "Upload nach $BACKUP_REMOTE fehlgeschlagen; die verschlüsselte Sicherung liegt weiterhin lokal unter $TARGET."
  exit 1
fi

# 3) Aufbewahrung: maßgeblich ist das Datum im Dateinamen (UTC), nicht die
#    Änderungszeit — so gilt dieselbe Regel lokal und am Ziel. Gelöscht wird
#    alles, dessen Datum vor dem Stichtag liegt (Vergleich als Text genügt
#    für YYYY-MM-DD). Andere Dateien am Ziel bleiben unberührt.
STEP="Aufbewahrung"
CUTOFF="$(date -u -d "-$BACKUP_RETENTION_DAYS days" +%F)"
is_expired() {
  local name="$1" day
  day="${name#lane1-}"
  day="${day:0:10}"
  [[ "$day" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && [[ "$day" < "$CUTOFF" ]]
}

for file in "$BACKUP_DIR"/lane1-*.dump.age; do
  [ -e "$file" ] || continue
  if is_expired "$(basename "$file")"; then rm -f -- "$file"; fi
done

# Entfernte Dateien löschen, ohne Shell-Zugriff auf das Ziel zu brauchen:
# ein leeres Verzeichnis mit --delete übertragen, aber nur die abgelaufenen
# Namen einschließen.
REMOTE_EXPIRED=()
while IFS= read -r line; do
  name="${line##* }"
  [[ "$name" == lane1-*.dump.age ]] || continue
  if is_expired "$name"; then REMOTE_EXPIRED+=("--include=$name"); fi
done < <(rsync_remote --list-only -- "$BACKUP_REMOTE/")

if [ ${#REMOTE_EXPIRED[@]} -gt 0 ]; then
  EMPTY_DIR="$(mktemp -d)"
  if ! rsync_remote -r --delete "${REMOTE_EXPIRED[@]}" --exclude='*' -- "$EMPTY_DIR/" "$BACKUP_REMOTE/"; then
    log_error "Alte Sicherungen am Ziel konnten nicht gelöscht werden."
    exit 1
  fi
fi

echo "$(date -u +%FT%TZ) lane1-backup OK: $NAME (Aufbewahrung ab $CUTOFF)"
