// Phase 1: echte Authentifizierungs-Routen (ersetzen die 501-Platzhalter
// aus Phase 0). Siehe Abschnitt 5 des Backend-Entwicklungsplans.
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest, onRequestAsyncHookHandler } from 'fastify';
import {
  AcceptInvitationRequestSchema,
  LoginRequestSchema,
  LoginMfaRequestSchema,
  RefreshRequestSchema,
  LogoutRequestSchema,
  UpdateMeRequestSchema,
  ForgotPasswordRequestSchema,
  ResetPasswordRequestSchema,
  ChangePasswordRequestSchema,
  ChangeEmailRequestSchema,
  DeleteAccountRequestSchema,
  UpdateUserRolesRequestSchema,
  NormalizedEmailSchema,
} from '@lane1/shared-types';
import type { AuthService } from './auth.service.js';
import { LastAdminError } from '../shared/errors.js';
import { requireAnyRole } from '../../plugins/authorize.js';
import { parseInput } from '../../plugins/parseInput.js';

// Rate-Limit-Schlüssel für /api/me/password und /api/me/email: ein Hash des
// vorgelegten Access Tokens, damit sich Personen hinter derselben NAT-IP
// (Vereinsheim-WLAN) kein gemeinsames Budget teilen. request.user steht im
// keyGenerator noch nicht zur Verfügung: der globale Rate-Limit-Hook
// (plugins/security.ts: hook: 'preHandler') läuft vor jedem route-eigenen
// preHandler, also auch vor app.authenticate. Der rohe Authorization-Header
// ist dagegen schon da und trennt die Budgets genauso zuverlässig wie
// request.user.sub.
//
// Bewusst NICHT dasselbe Muster für /auth/refresh, /auth/register,
// /auth/logout und /auth/reset-password unten (siehe deren jeweilige
// Kommentare): dort steht kein bereits gültiges, vom Server ausgestelltes
// Geheimnis zur Verfügung, sondern GENAU der Wert, den ein Angreifer zu
// erraten/stehlen versucht (Refresh-/Einladungs-/Reset-Token). Ein
// Schlüssel aus DIESEM Wert ließe sich durch einfaches Wechseln des
// geratenen Werts bei jedem Versuch umgehen — jeder neue Versuch bekäme
// sein eigenes, frisches Budget, wodurch das Limit seinen eigentlichen
// Zweck (das Durchprobieren vieler Werte zu verlangsamen) verlöre. Beim
// Access Token hier ist das anders: ein Angreifer besitzt zu jedem
// Zeitpunkt höchstens die Token, die er tatsächlich erbeutet hat, und
// kann sie nicht beliebig neu erzeugen — der Schlüssel bleibt für seine
// Versuche stabil.
export function accessTokenRateLimitKey(request: FastifyRequest): string {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) return `${request.ip}:no-token`;
  return createHash('sha256').update(header).digest('hex');
}

// Schlüssel für /auth/login und /auth/forgot-password: IP + E-Mail, die
// E-Mail normalisiert über dasselbe Schema wie die Request-Validierung.
// Der rohe Body-Wert würde sonst jeder Groß-/Kleinschreibungs- oder
// Leerzeichen-Variante derselben Adresse ein eigenes Budget geben, obwohl
// alle dasselbe Konto treffen (findByEmail() vergleicht case-insensitiv) —
// das Limit wäre damit beliebig umgehbar (Issue #89). Ungültige/fehlende
// Werte teilen sich einen gemeinsamen Zähler pro IP.
export function ipAndEmailRateLimitKey(request: FastifyRequest): string {
  const parsed = NormalizedEmailSchema.safeParse((request.body as { email?: unknown } | undefined)?.email);
  return `${request.ip}:${parsed.success ? parsed.data : 'invalid'}`;
}

// Zusätzliche, reine IP-Obergrenze für /auth/login und /auth/forgot-password
// (Issue #90). Deren eigenes Limit ist nach IP + E-Mail geschlüsselt (damit
// sich ein Verein hinter gemeinsamer NAT-IP nicht selbst aussperrt) und
// ersetzt für diese Routen das globale 100/min-Limit — mit jeder Anfrage
// eine andere E-Mail-Adresse lieferte so pro IP ein unbegrenztes Budget.
// Bei /auth/login kostet jeder Versuch eine argon2id-Prüfung (~300 ms
// Rechenzeit), wodurch eine einzelne IP den Server auslasten konnte.
//
// Bewusst über app.createRateLimit() statt eines zweiten app.rateLimit()-
// Hooks: alle Hooks des Plugins teilen sich ein Flag pro Request und laufen
// nur einmal — ein vorgeschalteter zweiter Hook hätte das E-Mail-Limit der
// Route stillschweigend übersprungen. createRateLimit() zählt nur und hat
// einen eigenen Zähler-Speicher je Aufruf.
//
// Läuft als onRequest-Hook, also vor dem Body-Parsing: eine Anfrage über
// der Grenze wird abgewiesen, bevor Arbeit anfällt.
const AUTH_PER_IP_MAX_PER_MINUTE = 30;

export function perIpAuthCeiling(app: FastifyInstance): onRequestAsyncHookHandler {
  const limiter = app.createRateLimit({
    max: AUTH_PER_IP_MAX_PER_MINUTE,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.ip,
  });
  return async (request, reply) => {
    const result = await limiter(request);
    if (result.isAllowed || !result.isExceeded) return;
    // Gleiche Form wie die 429-Antworten des Plugins selbst (ein Fehler mit
    // statusCode, von plugins/httpErrorHandler.ts in JSON übersetzt).
    reply.header('retry-after', result.ttlInSeconds);
    throw Object.assign(new Error(`Rate limit exceeded, retry in ${result.ttlInSeconds} seconds`), { statusCode: 429 });
  };
}

export async function authRoutes(app: FastifyInstance, opts: { authService: AuthService }) {
  const { authService } = opts;

  app.post(
    '/auth/register',
    {
      // Trotz Einladungspflicht weiterhin rate-limitiert — verhindert
      // automatisiertes Durchprobieren von Einladungs-Tokens. Bewusst
      // weiterhin NUR nach IP geschlüsselt, nicht nach dem Token selbst
      // (siehe die ausführliche Begründung bei accessTokenRateLimitKey()
      // oben). 20 pro Minute, damit eine Trainingsgruppe, die gemeinsam im
      // Vereinsheim-WLAN mehrere Einladungen annimmt, sich nicht
      // gegenseitig aussperrt.
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const body = parseInput(AcceptInvitationRequestSchema, request.body, reply);
      if (!body) return;

      // EmailAlreadyRegisteredError/AthleteAlreadyLinkedError/
      // InvalidInvitationError: alle drei über die zentrale
      // Fehler-Registry abgedeckt (siehe plugins/httpErrorHandler.ts) —
      // kein eigenes catch mehr nötig.
      const result = await authService.acceptInvitation(body);
      return reply.code(201).send(result);
    },
  );

  app.post(
    '/auth/login',
    {
      onRequest: perIpAuthCeiling(app),
      // Abschnitt 5.2: Rate-Limiting speziell gegen Brute-Force auf Login —
      // Schlüssel kombiniert IP + E-Mail, damit ein Angreifer nicht durch
      // Verteilung auf viele E-Mails oder viele IPs den Grenzwert umgeht,
      // ohne legitime Nutzer:innen mit derselben IP (z. B. Verein/NAT)
      // gegenseitig zu blockieren.
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
          keyGenerator: ipAndEmailRateLimitKey,
        },
      },
    },
    async (request, reply) => {
      const body = parseInput(LoginRequestSchema, request.body, reply);
      if (!body) return;

      const result = await authService.login(body);
      return reply.code(200).send(result);
    },
  );

  // Zweiter Anmeldeschritt der Zwei-Faktor-Anmeldung (Issue #97). Zusätzlich
  // zur Grenze von 5 Fehlversuchen je mfaToken (modules/mfa/mfaChallenges.ts)
  // ein IP-Limit, damit sich nicht beliebig viele mfaTokens parallel
  // durchprobieren lassen.
  app.post(
    '/auth/login/mfa',
    {
      onRequest: perIpAuthCeiling(app),
      config: { rateLimit: { max: 10, timeWindow: '1 minute', keyGenerator: (request: FastifyRequest) => request.ip } },
    },
    async (request, reply) => {
      const body = parseInput(LoginMfaRequestSchema, request.body, reply);
      if (!body) return;
      const result = await authService.loginWithSecondFactor(body);
      return reply.code(200).send(result);
    },
  );

  app.post(
    '/auth/refresh',
    {
      // Spezifisches Rate-Limit (statt nur des globalen 100/min aus
      // plugins/security.ts) — verhindert automatisiertes Durchprobieren
      // gestohlener/erratener Refresh-Tokens sowie übermäßiges Ausnutzen
      // der Token-Rotation. Schlüssel bewusst nur nach IP (nicht nach
      // Refresh-Token, der ja gerade erst validiert werden soll und für
      // nicht authentifizierte Anfragen kein sinnvoller Schlüssel wäre) —
      // siehe die ausführliche Begründung bei accessTokenRateLimitKey()
      // oben, warum ein Schlüssel aus dem Token selbst hier sogar
      // KONTRAPRODUKTIV wäre.
      //
      // 60 pro Minute: apiClient.js erneuert jede angemeldete Sitzung
      // automatisch im Hintergrund (PROACTIVE_REFRESH_MARGIN_MS), mehrere
      // Geräte im selben Vereinsheim-WLAN teilen sich dabei eine
      // öffentliche IP. Bei 256 Bit Entropie des Refresh Tokens (siehe
      // auth/tokens.ts) bleibt Erraten auch mit diesem Grenzwert
      // unerreichbar.
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const body = parseInput(RefreshRequestSchema, request.body, reply);
      if (!body) return;

      const result = await authService.refresh(body.refreshToken);
      return reply.code(200).send(result);
    },
  );

  app.post(
    '/auth/logout',
    {
      // Ebenfalls spezifisch begrenzt (siehe /auth/refresh oben) — auch
      // wenn Logout selbst harmlos ist, verhindert das Limit, dass diese
      // Route zum Durchprobieren/Invalidieren fremder Refresh-Tokens
      // missbraucht wird. Strenger als /auth/refresh, weil Logout keine
      // automatische Hintergrundlast erzeugt und eine legitime
      // NAT-Kollision hier unrealistisch ist; ein Schlüssel
      // aus dem Refresh Token selbst wäre aus demselben Grund wie bei
      // /auth/refresh kontraproduktiv (siehe accessTokenRateLimitKey()
      // oben).
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const body = parseInput(LogoutRequestSchema, request.body, reply);
      if (!body) return;

      await authService.logout(body.refreshToken);
      return reply.code(204).send();
    },
  );

  // "Passwort vergessen" — öffentlich (keine Authentifizierung, die Person hat ja gerade ihr
  // Passwort vergessen). Liefert IMMER dieselbe generische 200-Antwort,
  // unabhängig davon, ob die E-Mail-Adresse zu einem Konto gehört (siehe
  // authService.requestPasswordReset() — verhindert User-Enumeration).
  //
  // Rate-Limit analog zu /auth/login (IP + E-Mail kombiniert — verhindert
  // sowohl das Fluten EINER Person mit Reset-E-Mails als auch das
  // Durchprobieren vieler E-Mail-Adressen von einer IP), aber strenger
  // (3 statt 5 pro Minute) und mit einem deutlich längeren Zeitfenster:
  // anders als ein fehlgeschlagener Login-Versuch löst ein Treffer hier
  // tatsächlich einen E-Mail-Versand aus — spürbar teurer zu missbrauchen
  // (SMTP-Kosten/-Reputation, Störung der betroffenen Person) als ein
  // weiterer Login-Fehlversuch.
  app.post(
    '/auth/forgot-password',
    {
      onRequest: perIpAuthCeiling(app),
      config: {
        rateLimit: {
          max: 3,
          timeWindow: '15 minutes',
          keyGenerator: ipAndEmailRateLimitKey,
        },
      },
    },
    async (request, reply) => {
      const body = parseInput(ForgotPasswordRequestSchema, request.body, reply);
      if (!body) return;

      await authService.requestPasswordReset(body.email);
      return reply.code(200).send({
        message: 'Falls ein Konto mit dieser E-Mail-Adresse existiert, wurde eine E-Mail zum Zurücksetzen des Passworts versendet.',
      });
    },
  );

  // Löst das per E-Mail zugestellte Reset-Token ein — meldet die Person
  // bei Erfolg direkt an (siehe authService.resetPassword()-Kommentar).
  // Rate-Limit analog zu /auth/refresh: nur nach IP (kein sinnvoller
  // Nutzer-Bezug vor der Anmeldung), verhindert automatisiertes
  // Durchprobieren erratener/gestohlener Reset-Tokens — das Token selbst
  // ist mit 256 Bit Entropie zwar praktisch nicht erratbar, dies ist
  // zusätzliche Tiefenverteidigung, analog zu /auth/refresh.
  // Strenger als /auth/refresh: ein Passwort-Reset ist eine seltene,
  // bewusste Einzelhandlung ohne automatischen Hintergrund-Trigger, eine
  // legitime NAT-Kollision ist hier unrealistisch; ein Schlüssel aus dem
  // vorgelegten Reset-Token wäre aus demselben Grund wie bei
  // /auth/refresh kontraproduktiv (siehe accessTokenRateLimitKey() oben).
  app.post(
    '/auth/reset-password',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const body = parseInput(ResetPasswordRequestSchema, request.body, reply);
      if (!body) return;

      // InvalidOrExpiredResetTokenError, MfaCodeRequiredError,
      // InvalidMfaCodeError, MfaLockedError: über die zentrale Fehler-Registry
      // abgedeckt (siehe plugins/httpErrorHandler.ts).
      const result = await authService.resetPassword(body.token, body.newPassword, { code: body.code, recoveryCode: body.recoveryCode });
      return reply.code(200).send(result);
    },
  );

  // Nutzerverwaltung: bestehende Vereinsmitglieder anzeigen, sortiert
  // nach Rolle (admin -> trainer -> athlete) und danach nach Namen (siehe
  // authService.listClubMembers()). Nur admin/superadmin — admin sieht
  // immer den eigenen Verein, superadmin muss ?clubId=<uuid> angeben.
  app.get<{ Querystring: { clubId?: string } }>(
    '/api/users',
    { preHandler: [app.authenticate, requireAnyRole('admin', 'superadmin')] },
    async (request, reply) => {
      const users = await authService.listClubMembers(
        { roles: request.user!.roles, clubId: request.user!.clubId },
        request.query.clubId,
      );
      return reply.code(200).send({ users });
    },
  );

  // Rollen einer Person im eigenen Verein ändern (docs/kampfrichter-modul-
  // plan.md, Abschnitt 1.4) — nur admin, nie superadmin (der zu keinem
  // Verein gehört und daher auch niemandes Rollen im Verein ändern kann).
  // ForeignClubUserError/CannotAssignSuperadminError/LastAdminError: über
  // die zentrale Fehler-Registry abgedeckt (siehe plugins/httpErrorHandler.ts).
  app.patch<{ Params: { userId: string } }>(
    '/api/users/:userId/roles',
    { preHandler: [app.authenticate, requireAnyRole('admin')] },
    async (request, reply) => {
      const body = parseInput(UpdateUserRolesRequestSchema, request.body, reply);
      if (!body) return;

      const user = await authService.updateUserRoles(request.params.userId, body.roles, { id: request.user!.sub, clubId: request.user!.clubId });
      return reply.code(200).send(user);
    },
  );

  // Mögliche Zuständige für ein Handlungsfeld (Trainer:innen + Admins des
  // eigenen Vereins) — für den Dropdown in apps/web/js/modules/actionItems.js.
  // Anders als /api/users auch für die Rolle "trainer" zugänglich (nicht
  // nur admin/superadmin): Trainer:innen legen Handlungsfelder selbst an
  // und müssen sie ggf. an eine Kollegin/einen Kollegen zuweisen können.
  app.get(
    '/api/users/trainers',
    { preHandler: [app.authenticate, requireAnyRole('trainer', 'admin')] },
    async (request, reply) => {
      const users = await authService.listAssignableTrainers({ clubId: request.user!.clubId });
      return reply.code(200).send({ users });
    },
  );

  app.get('/api/me', { preHandler: app.authenticate }, async (request, reply) => {
    const user = await authService.getMe(request.user!.sub);
    return reply.code(200).send(user);
  });

  app.patch('/api/me', { preHandler: app.authenticate }, async (request, reply) => {
    const body = parseInput(UpdateMeRequestSchema, request.body, reply);
    if (!body) return;

    const user = await authService.updateMe(request.user!.sub, body);
    return reply.code(200).send(user);
  });

  // Passwortwechsel für die eigene, eingeloggte Person — verlangt zusätzlich das aktuelle Passwort (siehe
  // authService.changePassword()-Kommentar für die Begründung). Liefert
  // wie login()/resetPassword() ein frisches Token-Paar, damit die
  // AKTUELLE Sitzung ohne erneuten Login weiterläuft, während alle
  // ANDEREN Sitzungen widerrufen werden.
  //
  // Rate-Limit verhindert automatisiertes Durchprobieren des aktuellen
  // Passworts mit einem entwendeten, noch gültigen Access Token. Geschlüsselt
  // pro Access Token statt pro IP, siehe accessTokenRateLimitKey() oben.
  app.post(
    '/api/me/password',
    {
      preHandler: app.authenticate,
      config: { rateLimit: { max: 5, timeWindow: '1 minute', keyGenerator: accessTokenRateLimitKey } },
    },
    async (request, reply) => {
      const body = parseInput(ChangePasswordRequestSchema, request.body, reply);
      if (!body) return;

      // InvalidCurrentPasswordError: über die zentrale Fehler-Registry
      // abgedeckt (siehe plugins/httpErrorHandler.ts).
      const result = await authService.changePassword(request.user!.sub, body.currentPassword, body.newPassword);
      return reply.code(200).send(result);
    },
  );

  // E-Mail-Wechsel für die eigene, eingeloggte Person — verlangt zusätzlich
  // das aktuelle Passwort: sonst reichte ein kurzzeitig entwendeter Access
  // Token, um die Adresse umzubiegen und per POST /auth/forgot-password das
  // Konto dauerhaft zu übernehmen. Deshalb ist `email` auch nicht Teil von
  // PATCH /api/me (siehe UpdateMeRequestSchema).
  // Liefert wie /api/me/password ein frisches Token-Paar, damit die
  // AKTUELLE Sitzung ohne erneuten Login weiterläuft, während alle
  // ANDEREN Sitzungen widerrufen werden.
  //
  // Rate-Limit-Schlüssel: wie /api/me/password, siehe
  // accessTokenRateLimitKey() oben.
  app.post(
    '/api/me/email',
    {
      preHandler: app.authenticate,
      config: { rateLimit: { max: 5, timeWindow: '1 minute', keyGenerator: accessTokenRateLimitKey } },
    },
    async (request, reply) => {
      const body = parseInput(ChangeEmailRequestSchema, request.body, reply);
      if (!body) return;

      // InvalidCurrentPasswordError/EmailAlreadyRegisteredError: über die
      // zentrale Fehler-Registry abgedeckt (siehe plugins/httpErrorHandler.ts).
      const result = await authService.changeEmail(request.user!.sub, body.currentPassword, body.newEmail);
      return reply.code(200).send(result);
    },
  );

  // Art. 15 DSGVO — Recht auf Auskunft: bündelt sämtliche zum eigenen
  // Konto gespeicherten Daten als JSON.
  app.get('/api/me/export', { preHandler: app.authenticate }, async (request, reply) => {
    const data = await authService.exportMyData(request.user!.sub);
    return reply.code(200).send(data);
  });

  // Art. 17 DSGVO — Recht auf Löschung: sofortiger Soft-Delete, endgültiger
  // Hard-Purge folgt zeitversetzt (siehe jobs/purgeExpiredDeletions.ts).
  // 200 statt 204, da die Antwort das Datum des endgültigen Löschens
  // mitteilt (Transparenzpflicht).
  //
  // Verlangt das aktuelle Passwort und bei aktiver Zwei-Faktor-Anmeldung
  // einen Code (DeleteAccountRequestSchema). Rate-Limit wie
  // /api/me/password, damit sich das Passwort mit einem entwendeten Access
  // Token nicht durchprobieren lässt.
  app.delete(
    '/api/me',
    {
      preHandler: app.authenticate,
      config: { rateLimit: { max: 5, timeWindow: '1 minute', keyGenerator: accessTokenRateLimitKey } },
    },
    async (request, reply) => {
      const body = parseInput(DeleteAccountRequestSchema, request.body ?? {}, reply);
      if (!body) return;
      let purgeAfter: Date;
      try {
        ({ purgeAfter } = await authService.requestAccountDeletion(request.user!.sub, body.currentPassword, {
          code: body.code,
          recoveryCode: body.recoveryCode,
        }));
      } catch (err) {
        // Die letzte Admin-Person erfährt zusätzlich, wen sie kontaktieren
        // kann, wenn niemand die Admin-Rolle übernehmen kann.
        if (err instanceof LastAdminError) {
          return reply.code(409).send({ error: 'last_admin', message: err.message, operatorContactEmail: authService.operatorContactEmail() });
        }
        throw err;
      }
      return reply.code(200).send({
        message: 'Ihr Konto wurde zur Löschung vorgemerkt und ist ab sofort deaktiviert.',
        purgeAfter: purgeAfter.toISOString(),
      });
    },
  );
}
