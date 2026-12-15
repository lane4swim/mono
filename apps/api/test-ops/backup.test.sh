#!/usr/bin/env bash
# TC-117 (IU-119): prüft scripts/backup.sh ohne echte Datenbank und ohne
# echtes Off-site-Ziel. pg_dump wird durch einen Stub im PATH ersetzt, das
# Ziel ist ein lokales Verzeichnis (rsync akzeptiert lokale Pfade genauso
# wie user@host:/pfad). Verschlüsselt wird mit einem echten age-Schlüsselpaar.
# Benötigt: bash, age, age-keygen, rsync.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
SCRIPT="$ROOT/scripts/backup.sh"
PLAINTEXT_MARKER='LANE1-PLAINTEXT-DUMP-MARKER'
failures=0
passed=0

fail() { echo "  ✗ $1"; failures=$((failures + 1)); }
ok() { echo "  ✓ $1"; passed=$((passed + 1)); }

# Frische Umgebung je Testfall: Stub-Verzeichnis, lokales Backup-Verzeichnis,
# "entferntes" Ziel und Schlüsselpaar.
setup() {
  WORK="$(mktemp -d)"
  mkdir -p "$WORK/bin" "$WORK/local" "$WORK/remote"
  age-keygen -o "$WORK/identity.txt" 2>/dev/null
  RECIPIENT="$(age-keygen -y "$WORK/identity.txt")"
  cat > "$WORK/bin/pg_dump" <<STUB
#!/usr/bin/env bash
if [ -n "\${FAKE_PG_DUMP_FAIL:-}" ]; then echo "pg_dump: connection refused" >&2; exit 1; fi
echo "$PLAINTEXT_MARKER"
echo "args: \$*"
STUB
  chmod +x "$WORK/bin/pg_dump"
}

teardown() { rm -rf "$WORK"; }

run_backup() {
  env PATH="$WORK/bin:$PATH" \
    BACKUP_DIR="$WORK/local" \
    BACKUP_REMOTE="${REMOTE_OVERRIDE:-$WORK/remote}" \
    BACKUP_AGE_RECIPIENT="${RECIPIENT_OVERRIDE:-$RECIPIENT}" \
    BACKUP_PG_ARGS="-h 127.0.0.1 -U lane1_app lane1" \
    "$@" bash "$SCRIPT" >"$WORK/stdout.log" 2>"$WORK/stderr.log"
}

contains_plaintext() { grep -rqs "$PLAINTEXT_MARKER" "$1"; }

days_ago() { date -u -d "-$1 days" +%F; }

echo "TC-117 scripts/backup.sh"

if [ ! -f "$SCRIPT" ]; then
  echo "  ✗ scripts/backup.sh fehlt"
  exit 1
fi

# AC-IU-119-1: verschlüsselter Dump am Ziel, kein Klartext lokal.
setup
if run_backup; then ok "AC-1 Lauf endet mit Exit-Code 0"; else fail "AC-1 Lauf endet mit Exit-Code 0 ($(cat "$WORK/stderr.log"))"; fi
remote_files=("$WORK"/remote/lane1-*.dump.age)
if [ ${#remote_files[@]} -eq 1 ] && [ -f "${remote_files[0]}" ]; then ok "AC-1 genau ein .dump.age am Ziel"; else fail "AC-1 genau ein .dump.age am Ziel"; fi
if ! contains_plaintext "$WORK/remote"; then ok "AC-1 Ziel enthält keinen Klartext"; else fail "AC-1 Ziel enthält keinen Klartext"; fi
if ! contains_plaintext "$WORK/local"; then ok "AC-1 lokal bleibt kein Klartext zurück"; else fail "AC-1 lokal bleibt kein Klartext zurück"; fi
if [ -f "${remote_files[0]}" ] && age -d -i "$WORK/identity.txt" "${remote_files[0]}" | grep -q "$PLAINTEXT_MARKER"; then ok "AC-1 mit dem privaten Schlüssel entschlüsselbar"; else fail "AC-1 mit dem privaten Schlüssel entschlüsselbar"; fi
if [ -f "${remote_files[0]}" ] && age -d -i "$WORK/identity.txt" "${remote_files[0]}" | grep -q -- "-Fc"; then ok "AC-1 pg_dump im Custom-Format aufgerufen"; else fail "AC-1 pg_dump im Custom-Format aufgerufen"; fi
teardown

# AC-IU-119-2: Kopien älter als 30 Tage verschwinden lokal und am Ziel, jüngere bleiben.
setup
old="lane1-$(days_ago 31)T030000Z.dump.age"
young="lane1-$(days_ago 29)T030000Z.dump.age"
for d in local remote; do echo x > "$WORK/$d/$old"; echo x > "$WORK/$d/$young"; done
echo "fremd" > "$WORK/remote/andere-datei.txt"
run_backup
for d in local remote; do
  if [ ! -e "$WORK/$d/$old" ]; then ok "AC-2 alte Kopie ($d) gelöscht"; else fail "AC-2 alte Kopie ($d) gelöscht"; fi
  if [ -e "$WORK/$d/$young" ]; then ok "AC-2 junge Kopie ($d) bleibt"; else fail "AC-2 junge Kopie ($d) bleibt"; fi
done
if [ -e "$WORK/remote/andere-datei.txt" ]; then ok "AC-2 fremde Dateien am Ziel bleiben unberührt"; else fail "AC-2 fremde Dateien am Ziel bleiben unberührt"; fi
teardown

# AC-IU-119-3: Fehler in pg_dump, Verschlüsselung oder Upload.
setup
if run_backup FAKE_PG_DUMP_FAIL=1; then fail "AC-3 pg_dump-Fehler: Exit-Code ungleich 0"; else ok "AC-3 pg_dump-Fehler: Exit-Code ungleich 0"; fi
if grep -qs "pg_dump" "$WORK/local/backup-errors.log"; then ok "AC-3 pg_dump-Fehler im Fehlerprotokoll"; else fail "AC-3 pg_dump-Fehler im Fehlerprotokoll"; fi
if ! ls "$WORK"/local/lane1-*.dump.age >/dev/null 2>&1 && ! ls "$WORK"/remote/lane1-*.dump.age >/dev/null 2>&1; then ok "AC-3 keine unvollständige Sicherung übrig"; else fail "AC-3 keine unvollständige Sicherung übrig"; fi
teardown

setup
if RECIPIENT_OVERRIDE="kein-gueltiger-schluessel" run_backup; then fail "AC-3 Verschlüsselungsfehler: Exit-Code ungleich 0"; else ok "AC-3 Verschlüsselungsfehler: Exit-Code ungleich 0"; fi
if [ -s "$WORK/local/backup-errors.log" ]; then ok "AC-3 Verschlüsselungsfehler im Fehlerprotokoll"; else fail "AC-3 Verschlüsselungsfehler im Fehlerprotokoll"; fi
if ! contains_plaintext "$WORK/local"; then ok "AC-3 auch nach Fehler kein Klartext lokal"; else fail "AC-3 auch nach Fehler kein Klartext lokal"; fi
teardown

setup
if REMOTE_OVERRIDE="$WORK/gibt-es-nicht/unter/verzeichnis" run_backup; then fail "AC-3 Upload-Fehler: Exit-Code ungleich 0"; else ok "AC-3 Upload-Fehler: Exit-Code ungleich 0"; fi
if grep -qs "Upload" "$WORK/local/backup-errors.log"; then ok "AC-3 Upload-Fehler im Fehlerprotokoll"; else fail "AC-3 Upload-Fehler im Fehlerprotokoll"; fi
teardown

# Fehlende Pflichtkonfiguration: kein stiller Lauf ohne Ziel oder Schlüssel.
setup
if env PATH="$WORK/bin:$PATH" BACKUP_DIR="$WORK/local" bash "$SCRIPT" >/dev/null 2>&1; then fail "fehlende Konfiguration: Exit-Code ungleich 0"; else ok "fehlende Konfiguration: Exit-Code ungleich 0"; fi
teardown

# TC-139 (IU-119): das Wiederherstellungs-Runbook existiert und enthält die
# Vorlage für das Übungsprotokoll mit der 24-Stunden-Vorgabe.
RUNBOOK="$ROOT/docs/deployment/restore-runbook.md"
if [ -f "$RUNBOOK" ]; then ok "TC-139 Runbook vorhanden"; else fail "TC-139 Runbook vorhanden"; fi
for heading in "## Wiederherstellung" "## Übungsprotokoll" "24 Stunden"; do
  if grep -qs "$heading" "$RUNBOOK"; then ok "TC-139 Runbook enthält \"$heading\""; else fail "TC-139 Runbook enthält \"$heading\""; fi
done
for guide in deployment-netcup.md deployment-raspberry-pi.md deployment-ovhcloud.md deployment.md; do
  if grep -qs "scripts/backup.sh" "$ROOT/docs/deployment/$guide"; then ok "Anleitung $guide verweist auf scripts/backup.sh"; else fail "Anleitung $guide verweist auf scripts/backup.sh"; fi
done

echo "$passed bestanden, $failures fehlgeschlagen"
[ "$failures" -eq 0 ]
