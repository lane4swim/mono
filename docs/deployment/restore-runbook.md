# Wiederherstellungs-Runbook (Datenbank aus der Off-site-Sicherung)

Dieses Runbook beschreibt, wie Lane 1 nach einem Totalausfall des Servers
aus der täglichen, verschlüsselten Sicherung (`scripts/backup.sh`, siehe
Abschnitt 12 der Deployment-Anleitung) auf einem **frischen Host**
wiederhergestellt wird.

**Zielvorgabe:** Der Dienst ist innerhalb von **24 Stunden** nach
Entscheidung zur Wiederherstellung wieder erreichbar; verloren gehen
höchstens die Änderungen seit der letzten nächtlichen Sicherung (Daten, die
noch in den Warteschlangen der Geräte liegen, werden nach der
Wiederherstellung automatisch nachsynchronisiert).

Die Wiederherstellung wird **geübt**: das erste Mal innerhalb von 24 Stunden
nach Einrichtung der Sicherung, danach mindestens einmal pro Jahr und nach
größeren Änderungen am Server. Jede Übung wird im
[Übungsprotokoll](#übungsprotokoll) festgehalten.

## Voraussetzungen

| Was | Wo |
|---|---|
| Privater age-Schlüssel (`lane1-backup-key.txt`) | Passwortmanager des Vereins bzw. ausgedruckte Kopie — **nicht** auf dem Server |
| Zugang zum Off-site-Speicher (SSH-Schlüssel oder Passwort des Anbieters) | Passwortmanager |
| Zugangsdaten für den neuen Server, Domain/DNS | Hoster-Konto |
| Inhalt der bisherigen `.env` (JWT-Schlüssel, VAPID-Schlüssel, MFA-Schlüssel, Mail-Zugang) | Passwortmanager |

Ohne den bisherigen `MFA_ENCRYPTION_KEY` können Konten mit Zwei-Faktor-
Anmeldung ihre TOTP-Codes nicht mehr nutzen (Zurücksetzen durch Admins
nötig); ohne die bisherigen JWT-Schlüssel müssen sich alle Geräte neu
anmelden — das ist unkritisch.

## Wiederherstellung

1. **Neuen Server aufsetzen** nach der jeweiligen Deployment-Anleitung bis
   einschließlich Schritt 6 (Software, PostgreSQL, Datenbank `lane1` mit den
   Rollen `lane1_migrator` und `lane1_app` und den dort angegebenen
   `GRANT`-/`ALTER DEFAULT PRIVILEGES`-Befehlen). **Noch kein**
   `prisma migrate deploy` ausführen — die Datenbank muss leer sein.

2. **Neueste Sicherung holen** (auf dem neuen Server):
   ```bash
   mkdir -p ~/restore && cd ~/restore
   rsync -e "ssh -p 23" --list-only u123456@u123456.your-storagebox.de:lane1/ | tail -n 5
   rsync -e "ssh -p 23" -t u123456@u123456.your-storagebox.de:lane1/lane1-JJJJ-MM-TTTHHMMSSZ.dump.age .
   ```

3. **Privaten Schlüssel vorübergehend bereitstellen** (z. B. per `scp` vom
   eigenen Rechner nach `~/restore/lane1-backup-key.txt`, `chmod 600`).

4. **Entschlüsseln und einspielen** — als `lane1_migrator`, damit die
   Tabellen wie bei einer normalen Installation dieser Rolle gehören.
   `--no-owner --no-acl` übernimmt keine Eigentümer und Rechte aus der
   Sicherung; die Rechte von `lane1_app` entstehen über die
   `ALTER DEFAULT PRIVILEGES` aus Schritt 1:
   ```bash
   age -d -i lane1-backup-key.txt lane1-JJJJ-MM-TTTHHMMSSZ.dump.age \
     | pg_restore -h 127.0.0.1 -U lane1_migrator -d lane1 --no-owner --no-acl --exit-on-error
   ```

5. **Schlüssel und entschlüsselte Daten vom Server entfernen:**
   ```bash
   shred -u lane1-backup-key.txt
   ```
   (Die Pipe in Schritt 4 schreibt keinen Klartext auf die Platte.)

6. **Schema auf den Stand des Codes bringen** und weiter nach Anleitung:
   Projekt holen (Schritt 7), `.env` aus dem Passwortmanager wiederherstellen,
   `prisma migrate deploy` mit `lane1_migrator` (spielt nur Migrationen ein,
   die neuer sind als die Sicherung), Backend starten (Schritt 8), Nginx und
   HTTPS (Schritte 9–10), DNS auf die neue IP umstellen.

7. **Prüfen:** `curl -fsS https://DOMAIN/health`, Anmeldung mit einem
   Admin-Konto, eine Änderung auf einem Gerät speichern und auf einem
   zweiten Gerät nach dem Abgleich sehen, Audit-Log öffnen.

8. **Sicherung wieder einrichten** (Abschnitt 12.1 der Anleitung) und einmal
   von Hand ausführen.

## Übungsprotokoll

Für die Übung einen **separaten** Host oder eine separate Datenbank
verwenden, nie den Produktivserver. Vorlage je Übung kopieren und ausfüllen:

| Feld | Eintrag |
|---|---|
| Datum, durchführende Person | |
| Verwendete Sicherung (Dateiname) | |
| Ziel-Host / Datenbank | |
| Beginn (Uhrzeit) | |
| Ende: Dienst erreichbar, Prüfungen aus Schritt 7 bestanden (Uhrzeit) | |
| Dauer gesamt (Vorgabe: höchstens 24 Stunden) | |
| Alter der Sicherung zum Zeitpunkt der Übung | |
| Probleme und Abweichungen vom Runbook | |
| Nötige Änderungen am Runbook (erledigt am) | |
| Übungsumgebung wieder abgebaut, Schlüssel entfernt (ja/nein) | |

### Protokollierte Übungen

| Datum | Person | Sicherung | Dauer | Ergebnis |
|---|---|---|---|---|
| | | | | |
