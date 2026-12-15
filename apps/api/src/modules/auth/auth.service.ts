// Geschäftslogik für Login/Refresh/Logout/Profil sowie — jetzt
// einladungsbasiert — das Registrieren via acceptInvitation(). Eine offene
// Selbstregistrierung (vormals register()) existiert nicht mehr: ein neues
// Konto entsteht ausschließlich durch Einlösen eines gültigen, nicht
// abgelaufenen, nicht bereits verwendeten Einladungs-Tokens (siehe
// modules/invitations/invitations.service.ts für dessen Ausstellung).
//
// Hängt bewusst nur von den Repository-Interfaces sowie den reinen
// Hilfsfunktionen aus auth/password.ts und auth/tokens.ts ab — dadurch
// vollständig ohne Datenbank testbar.
import type { LoginRequest, AcceptInvitationRequest, AccessTokenClaims } from '@lane1/shared-types';
import { CURRENT_CONSENT_VERSION } from '@lane1/shared-types';
import type { UserRepository, RefreshTokenRepository, UserRecord, PasswordResetTokenRepository } from './auth.repository.js';
import type { InvitationRecord } from '../invitations/invitations.repository.js';
import type { ParentLinkRepository } from '../parents/parents.repository.js';
import {
  InvitationNotFoundError,
  InvitationRevokedError,
  InvitationAlreadyUsedError,
  InvitationExpiredError,
} from '../invitations/invitations.service.js';
import type { ProfileDataGateway } from '../profile/profile.repository.js';
import { hashPassword, verifyPassword } from '../../auth/password.js';
import { assertPasswordPolicy } from '../../auth/passwordPolicy.js';
import { signMfaToken, verifyMfaToken, InvalidMfaTokenError, signMfaSetupToken } from '../../auth/tokens.js';
import { isMfaRequired, MfaNotConfiguredError, type MfaVerifier, type SecondFactorInput } from '../mfa/mfa.core.js';
import { isMfaLocked } from '../mfa/mfaLockout.js';
import type { MfaChallengeStore } from '../mfa/mfaChallenges.js';
import { InvalidMfaCodeError, MfaCodeRequiredError, MfaLockedError, MfaSetupRequiredError } from '../mfa/mfaErrors.js';
import { signAccessToken, generateRefreshToken, hashRefreshToken, generatePasswordResetToken, hashPasswordResetToken } from '../../auth/tokens.js';
import type { KeyPair } from '../../auth/keys.js';
import type { MailSender } from '../../mail/mailer.js';
import { type AuditLogWriter, userLabel, userLabelOr, UNKNOWN_ACTOR_LABEL, SYSTEM_ACTOR_LABEL } from '../auditLog/auditLog.service.js';
import { notifySecurityChange } from '../../mail/securityNotice.js';

// Fest einprogrammierter, gültig kodierter argon2id-Hash für ein beliebiges
// Dummy-Passwort — dient AUSSCHLIESSLICH dazu, login() bei einer unbekannten
// E-Mail-Adresse denselben Rechenaufwand durchlaufen zu lassen wie bei
// einer bekannten (siehe login()-Kommentar dort). Kein echtes Nutzerkonto
// verwendet diesen Wert; er muss nicht geheim gehalten werden.
const DUMMY_PASSWORD_HASH_FOR_TIMING_SAFETY =
  '$argon2id$v=19$m=65536,t=3,p=1$BwcHBwcHBwcHBwcHBwcHBw$+bswrS8sR9j3B1OQvLnpXgVUe+eYdjzgsPy1U28dBpk';

export class EmailAlreadyRegisteredError extends Error {
  constructor() {
    super('Diese E-Mail-Adresse ist bereits registriert.');
  }
}
// User.athleteId trägt ein Unique-Constraint (schema.prisma): zwei Konten
// dürfen nicht auf dasselbe Athletenprofil zeigen. Tritt praktisch nur auf,
// wenn ein Admin zwei Einladungen mit derselben athleteId ausstellt — die
// Ausstellung selbst prüft das nicht (invitations.service.ts).
export class AthleteAlreadyLinkedError extends Error {
  constructor() {
    super('Für dieses Athletenprofil existiert bereits ein Nutzerkonto.');
  }
}
export class InvalidCredentialsError extends Error {
  constructor() {
    // Bewusst generisch — verrät nicht, ob die E-Mail existiert oder nur
    // das Passwort falsch war (verhindert User-Enumeration).
    super('E-Mail-Adresse oder Passwort ist ungültig.');
  }
}
export class InvalidRefreshTokenError extends Error {
  constructor() {
    super('Refresh Token ist ungültig, abgelaufen oder wurde bereits verwendet.');
  }
}
export class UserNotFoundError extends Error {
  constructor() {
    super('Nutzer:in wurde nicht gefunden.');
  }
}
export class InvalidInvitationError extends Error {
  constructor(message = 'Die Einladung ist ungültig, abgelaufen, widerrufen oder bereits verwendet.') {
    super(message);
  }
}

export class ClubIdRequiredError extends Error {
  constructor() {
    super('Als Superadministrator:in muss der Verein (clubId) explizit angegeben werden.');
  }
}

// PATCH /api/users/:userId/roles (docs/Plans/kampfrichter-modul-plan.md,
// Abschnitt 1.4) — Ziel-Konto gehört nicht zum eigenen Verein. Bewusst wie
// bei qualifications.service.ts (QualificationForbiddenError) statt 404,
// analog dem dort bereits etablierten Muster für :userId-Routen.
export class ForeignClubUserError extends Error {
  constructor() {
    super('Diese Person gehört nicht zu Ihrem Verein.');
  }
}

// "superadmin" wird ausschließlich über scripts/createSuperAdmin.ts
// vergeben (siehe RoleSchema-Kommentar) — nie über diesen Endpunkt, auch
// nicht durch einen Admin des betroffenen Vereins.
export class CannotAssignSuperadminError extends Error {
  constructor() {
    super('"superadmin" kann nicht über diesen Endpunkt vergeben werden.');
  }
}

export { LastAdminError } from '../shared/errors.js';

export class InvalidCurrentPasswordError extends Error {
  constructor() {
    super('Das aktuelle Passwort ist nicht korrekt.');
  }
}
// Bewusst EIN gemeinsamer Fehlertyp für "Token existiert nicht" /
// "bereits verwendet" / "abgelaufen" — analog zu InvalidInvitationError
// oben bzw. InvalidRefreshTokenError: für den Aufrufer (die Person, die
// gerade einen Reset-Link öffnet) ist die Botschaft in allen drei Fällen
// dieselbe ("dieser Link funktioniert nicht mehr"), eine feinere
// Unterscheidung wäre zudem ein Informationsleck (ließe z. B. erkennen,
// ob ein Token je gültig war).
export class InvalidOrExpiredResetTokenError extends Error {
  constructor() {
    super('Der Link zum Zurücksetzen des Passworts ist ungültig, abgelaufen oder wurde bereits verwendet.');
  }
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

// Schmale Abhängigkeit statt der vollen InvitationRepository: erzwingt, dass
// acceptInvitation() unten dieselbe Gültigkeitsprüfung verwendet wie
// invitations.service.ts' preview() — nämlich GENAU dessen
// findValidByToken() —, statt die vier Prüfungen (nicht gefunden/
// widerrufen/verwendet/abgelaufen) hier ein zweites Mal, potenziell
// abweichend, zu implementieren — sie waren bereits einmal auseinander-
// gelaufen. In Produktion (app.ts) ist dies dieselbe InvitationsService-
// Instanz, die auch preview() bedient.
export interface InvitationValidator {
  findValidByToken(token: string): Promise<InvitationRecord>;
  markUsed(id: string): Promise<void>;
}

// Schmale Abhängigkeit (wie InvitationValidator oben) statt des vollen
// ClubRepository aus modules/invitations — dieser Service braucht nur
// findById(), um die gebuchten Module des Vereins in die Session-Antwort
// (login/refresh/acceptInvitation/getMe) einzubetten (siehe
// resolveClubContext() unten).
export interface ClubModulesLookup {
  findById(clubId: string): Promise<{
    name: string;
    enabledModules: string[];
    nationalID: string | null;
    nationalIDType: string | null;
    mfaRequiredForAdmins?: boolean;
  } | null>;
}

export interface AuthServiceDeps {
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  invitations: InvitationValidator;
  profileGateway: ProfileDataGateway;
  clubs: ClubModulesLookup;
  dataErasureRetentionDays: number;
  // OPERATOR_CONTACT_EMAIL; fehlt sie, liefern GET/PATCH /api/me und die
  // 409-Antwort last_admin null.
  operatorContactEmail?: string | null;
  keyPair: KeyPair;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  // "Passwort vergessen".
  passwordResetTokens: PasswordResetTokenRepository;
  mailer: MailSender;
  frontendBaseUrl: string;
  passwordResetTtlMinutes: number;
  // docs/Plans/vereinsverwaltung-phase3-plan.md, Abschnitt 2: protokolliert
  // Rollenänderung/Löschanfrage für die Admin-/Superadmin-Einsicht.
  auditLog: AuditLogWriter;
  // Phase 2, Abschnitt 4.2 (docs/Plans/phase2-plan.md) — Eltern-Kind-
  // Erstverknüpfung bei Einladungsannahme, siehe acceptInvitation() unten.
  parentLinks: ParentLinkRepository;
  // Zwei-Faktor-Anmeldung (Issue #97): zweiter Anmeldeschritt. Optional nur,
  // damit Tests ohne TOTP-Bezug nichts verdrahten müssen; fehlt sie, kann
  // sich ein Konto mit aktivem TOTP nicht anmelden (MfaNotConfiguredError).
  // `enforce` ist MFA_ENFORCE: Personen, für die TOTP Pflicht ist, erhalten
  // ohne eingerichtetes TOTP keine Sitzung, sondern ein setupToken.
  mfa?: { verifier: MfaVerifier; challenges: MfaChallengeStore; enforce?: boolean };
}

// Antwort von Schritt 1, wenn für das Konto TOTP aktiv ist: statt Tokens ein
// kurzlebiges mfaToken für POST /auth/login/mfa.
export interface MfaChallengeResponse {
  mfaRequired: true;
  mfaToken: string;
}

// Antwort von Schritt 1, wenn TOTP für das Konto Pflicht, aber noch nicht
// eingerichtet ist: ein setupToken nur für POST /auth/mfa-setup(/confirm).
export interface MfaSetupRequiredResponse {
  mfaSetupRequired: true;
  setupToken: string;
}

// Analog zu buildInviteUrl() in invitations.service.ts: die Annahme-/
// Zurücksetzen-Seite liegt im normalen Frontend, NICHT unter "/admin".
function buildPasswordResetUrl(frontendBaseUrl: string, token: string): string {
  return `${frontendBaseUrl.replace(/\/+$/, '')}/#/reset-password/${token}`;
}

// Nur `mfaEnabled` verlässt den Server — Secret (auch verschlüsselt),
// letzter Zeitschritt und Fehlversuchszähler nie (Issues #97, #109).
export function toPublicUser(user: UserRecord) {
  const {
    passwordHash: _passwordHash,
    totpSecretEnc: _totpSecretEnc,
    totpLastUsedStep: _totpLastUsedStep,
    mfaFailedCount: _mfaFailedCount,
    mfaFailedWindowStart: _mfaFailedWindowStart,
    mfaLockedUntil: _mfaLockedUntil,
    mfaLockoutCount: _mfaLockoutCount,
    totpEnabledAt,
    ...publicUser
  } = user;
  return { ...publicUser, mfaEnabled: Boolean(totpEnabledAt) };
}

// Lädt den Vereinskontext, den alle acht Aufrufstellen unten in ihre
// Session-/Profil-Antwort einbetten, in EINEM clubs.findById(). `clubId` ist
// nur für "superadmin" null (gehört zu keinem Verein) — dafür konsequent
// leere/null-Werte statt eines Fehlers.
//
// `clubNationalID`/`clubNationalIDType` sind die externe Vereinskennung für
// den Ergebnisimport (docs/Plans/dsv7-lenex-import-plan.md, Abschnitt 3.1): sie
// reisen in der Session-Antwort mit, damit das Frontend den eigenen Verein
// gegen die Importdatei abgleichen kann, ohne einen eigenen Endpunkt zu
// brauchen.
//
// `clubName` (docs/Plans/club-legal-info-plan.md): der Anzeigename des
// eigenen Vereins, analog zu den beiden Feldern oben mitgeliefert, damit
// das Frontend (z. B. modules/userManagement.js: die Überschrift der
// rechtlichen Angaben) ihn zeigen kann, ohne selbst GET /api/clubs/:id/
// legal-info oder einen Superadmin-only-Endpunkt abzufragen.
async function resolveClubContext(
  clubs: ClubModulesLookup,
  clubId: string | null,
): Promise<{ enabledModules: string[]; clubName: string | null; clubNationalID: string | null; clubNationalIDType: string | null }> {
  const club = clubId ? await clubs.findById(clubId) : null;
  return {
    enabledModules: club?.enabledModules ?? [],
    clubName: club?.name ?? null,
    clubNationalID: club?.nationalID ?? null,
    clubNationalIDType: club?.nationalIDType ?? null,
  };
}

export function createAuthService(deps: AuthServiceDeps) {
  async function issueTokens(user: UserRecord): Promise<AuthTokens> {
    const claims: AccessTokenClaims = {
      sub: user.id,
      roles: user.roles as AccessTokenClaims['roles'],
      clubId: user.clubId,
      athleteId: user.athleteId,
    };
    const accessToken = await signAccessToken(claims, deps.keyPair, deps.accessTtlSeconds);
    const refresh = generateRefreshToken(deps.refreshTtlDays);
    await deps.refreshTokens.create(user.id, refresh.tokenHash, refresh.expiresAt);
    return { accessToken, refreshToken: refresh.plainToken, expiresIn: deps.accessTtlSeconds };
  }

  async function issueSession(user: UserRecord) {
    const tokens = await issueTokens(user);
    const clubContext = await resolveClubContext(deps.clubs, user.clubId);
    return { ...tokens, user: toPublicUser(user), ...clubContext };
  }

  async function startMfaChallenge(user: UserRecord): Promise<MfaChallengeResponse> {
    if (!deps.mfa?.verifier.isAvailable()) throw new MfaNotConfiguredError();
    // Gesperrt: kein neues mfaToken, sonst ließe sich die Sperre durch
    // erneutes Anmelden umgehen (Issue #109).
    if (isMfaLocked(user, new Date())) throw new MfaLockedError();
    const { token } = await signMfaToken(user.id, deps.keyPair);
    return { mfaRequired: true, mfaToken: token };
  }

  // Ein falscher zweiter Faktor (Anmeldung oder Passwort-Reset): zählt
  // kontoweit mit (mfaLockout.ts) und meldet, ob dieser Versuch die Sperre
  // ausgelöst hat. Audit-Einträge ohne await, wie auth.loginFailed.
  async function recordSecondFactorFailure(user: UserRecord, metadata: Record<string, unknown>): Promise<boolean> {
    const { lockedUntil, newlyLocked } = await deps.users.recordMfaFailure(user.id, new Date());
    void deps.auditLog.record({
      clubId: user.clubId,
      actorId: null,
      actorLabel: UNKNOWN_ACTOR_LABEL,
      action: 'auth.mfaFailed',
      targetId: user.id,
      targetLabel: userLabel(user),
      metadata: { ...metadata, accountLocked: newlyLocked },
    });
    if (newlyLocked) {
      void deps.auditLog.record({
        clubId: user.clubId,
        actorId: null,
        actorLabel: UNKNOWN_ACTOR_LABEL,
        action: 'auth.mfaLocked',
        targetId: user.id,
        targetLabel: userLabel(user),
        metadata: { lockedUntil: lockedUntil?.toISOString() ?? null },
      });
      void notifySecurityChange(deps.mailer, user, 'mfaLocked', 'auth');
    }
    return newlyLocked;
  }

  // Pflicht, aber noch nicht eingerichtet? Den Verein lädt nur, wer als Admin
  // überhaupt betroffen sein kann — für alle anderen bleibt es bei keiner
  // zusätzlichen Abfrage.
  async function mfaSetupPending(user: UserRecord): Promise<boolean> {
    if (!deps.mfa?.enforce || user.totpEnabledAt) return false;
    if (!user.roles.includes('superadmin') && !user.roles.includes('admin')) return false;
    const club = user.clubId && !user.roles.includes('superadmin') ? await deps.clubs.findById(user.clubId) : null;
    return isMfaRequired(user, club, true);
  }

  // Nach korrektem Passwort (oder Reset-Link): zweiter Schritt, erzwungene
  // Einrichtung oder direkt die Sitzung.
  async function completeFirstFactor(user: UserRecord) {
    if (user.totpEnabledAt) return startMfaChallenge(user);
    if (await mfaSetupPending(user)) {
      if (!deps.mfa?.verifier.isAvailable()) throw new MfaNotConfiguredError();
      const response: MfaSetupRequiredResponse = { mfaSetupRequired: true, setupToken: await signMfaSetupToken(user.id, deps.keyPair) };
      return response;
    }
    return issueSession(user);
  }

  // Wiederverwendung eines bereits rotierten Refresh Tokens = möglicher
  // Token-Diebstahl (siehe refresh()). Alle Sitzungen sind zu diesem
  // Zeitpunkt bereits widerrufen; der Eintrag macht den Vorfall für
  // Admins nachvollziehbar.
  async function recordRefreshTokenReuse(userId: string): Promise<void> {
    const user = await deps.users.findById(userId);
    await deps.auditLog.record({
      clubId: user?.clubId ?? null,
      actorId: null,
      actorLabel: SYSTEM_ACTOR_LABEL,
      action: 'auth.refreshTokenReuse',
      targetId: userId,
      targetLabel: userLabelOr(user, userId),
    });
  }

  // Gemeinsame Basis von listClubMembers() und listAssignableTrainers(), die
  // sich nur in Filter, Sortierung und Projektion unterscheiden. `project` ist
  // parametrisiert, damit /api/users/trainers (ein reines Auswahl-Dropdown)
  // mit id/name/role auskommt, statt über toPublicUser() zusätzlich
  // E-Mail-Adresse und DSGVO-Nachweisdaten preiszugeben.
  async function listMembers<T>(
    clubId: string,
    opts: {
      filter?: (user: UserRecord) => boolean;
      compare: (a: UserRecord, b: UserRecord) => number;
      project: (user: UserRecord) => T;
    },
  ): Promise<T[]> {
    const users = await deps.users.listByClub(clubId);
    const scoped = opts.filter ? users.filter(opts.filter) : users;
    return [...scoped].sort(opts.compare).map(opts.project);
  }

  return {
    // Ersetzt das frühere offene register(): ein Konto entsteht nur durch
    // Einlösen einer gültigen Einladung. Name und Passwort kommen vom
    // Client, E-Mail/Rolle/Verein/athleteId stammen bewusst AUSSCHLIESSLICH
    // aus der serverseitig gespeicherten Einladung — ein manipulierter
    // Client könnte sich sonst z. B. selbst die Rolle "admin" zuweisen.
    async acceptInvitation(input: AcceptInvitationRequest) {
      let invitation: InvitationRecord;
      try {
        invitation = await deps.invitations.findValidByToken(input.token);
      } catch (err) {
        // Die vier Gültigkeitsfehler von findValidByToken() (siehe deren
        // Kommentar in invitations.service.ts) auf den schmaleren,
        // öffentlichen InvalidInvitationError dieses Moduls abgebildet —
        // auth.route.ts antwortet dadurch weiterhin einheitlich mit
        // HTTP 410, ohne die vier internen Fehlertypen selbst kennen zu
        // müssen (die gehören zur Domäne von invitations.service.ts).
        if (
          err instanceof InvitationNotFoundError ||
          err instanceof InvitationRevokedError ||
          err instanceof InvitationAlreadyUsedError ||
          err instanceof InvitationExpiredError
        ) {
          throw new InvalidInvitationError(err.message);
        }
        throw err;
      }

      const existingUser = await deps.users.findByEmail(invitation.email);
      if (existingUser) throw new EmailAlreadyRegisteredError();

      // Phase 2, Abschnitt 4.2: `invitation.athleteId` bedeutet bei
      // role === 'parent' etwas ANDERES als bei role === 'athlete' — dort
      // verknüpft es das neue Konto als das eigene Athletenprofil
      // (User.athleteId, @unique), hier benennt es das ERSTE Kind, mit
      // dem das neue Elternkonto verknüpft werden soll (ParentLink,
      // n:m — ein Elternkonto ist selbst kein Athletenprofil). Ohne diese
      // Unterscheidung würde `athleteId` unten fälschlich als
      // User.athleteId gespeichert (Identitätsverwechslung: das
      // Elternkonto würde als DAS Athletenprofil des Kindes gelten) und
      // schlüge zudem am @unique-Constraint fehl, sobald das Kind bereits
      // ein eigenes Konto hat.
      const isParentInvitation = invitation.role === 'parent';

      assertPasswordPolicy(input.password, [invitation.role]);
      const passwordHash = await hashPassword(input.password);
      let user: UserRecord;
      try {
        user = await deps.users.create({
          clubId: invitation.clubId,
          name: input.name,
          email: invitation.email,
          passwordHash,
          // Startmenge mit genau einer Rolle — weitere Rollen kommen
          // ausschließlich über PATCH /api/users/:userId/roles hinzu, nie
          // direkt bei der Registrierung (docs/Plans/kampfrichter-modul-plan.md,
          // Abschnitt 1.4).
          roles: [invitation.role],
          athleteId: isParentInvitation ? null : invitation.athleteId,
          // input.consent ist an dieser Stelle bereits durch
          // AcceptInvitationRequestSchema (consent: z.literal(true)) erzwungen —
          // wird hier dennoch nicht blind angenommen, sondern explizit als
          // Zeitpunkt/Version dokumentiert (DSGVO-Nachweispflicht).
          consentGivenAt: new Date(),
          consentVersion: CURRENT_CONSENT_VERSION,
        });
      } catch (err) {
        // Zwei unterschiedliche Unique-Constraints auf "users" können hier
        // greifen (siehe schema.prisma: email, athleteId) — Prismas
        // meta.target nennt zuverlässig das betroffene Feld (empirisch
        // geprüft), damit beide mit der jeweils richtigen, spezifischen
        // Fehlermeldung beantwortet werden, statt beide unter einem
        // pauschalen "E-Mail bereits registriert" zu vermischen.
        const target = err && typeof err === 'object' && 'meta' in err ? (err as { meta?: { target?: string[] } }).meta?.target : undefined;
        if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
          if (target?.includes('athleteId')) throw new AthleteAlreadyLinkedError();
          // findByEmail() oben liefert bewusst NUR aktive Konten (siehe
          // dessen Kommentar in auth.repository.ts) — für eine E-Mail, die
          // einem bereits SOFT-gelöschten Konto gehört (Recht auf Löschung,
          // Art. 17 DSGVO, noch vor dem endgültigen Hard-Purge), liefert
          // findByEmail() fälschlich `null`, obwohl `email` in der
          // Datenbank weiterhin `@unique` ist — genau dieser Fall tritt
          // ein, wenn eine gelöschte Person erneut eingeladen wird und die
          // Einladung annimmt. Ohne diesen Fang würde Prismas "P2002" hier
          // als ungefangener 500 durchschlagen, statt als derselbe, bereits
          // vorhandene 409, den findByEmail() für ein aktives Konto liefert.
          throw new EmailAlreadyRegisteredError();
        }
        throw err;
      }
      await deps.invitations.markUsed(invitation.id);

      // Phase 2, Abschnitt 4.2: automatische Erstverknüpfung mit dem
      // ersten Kind (siehe isParentInvitation-Kommentar oben). Weitere
      // Geschwister werden nachträglich über die Admin-
      // Verknüpfungsverwaltung ergänzt (parents.route.ts).
      if (isParentInvitation && invitation.athleteId) {
        await deps.parentLinks.create(user.id, invitation.athleteId);
      }

      const tokens = await issueTokens(user);
      const clubContext = await resolveClubContext(deps.clubs, user.clubId);
      return { ...tokens, user: toPublicUser(user), ...clubContext };
    },

    async login(input: LoginRequest) {
      const user = await deps.users.findByEmail(input.email); // findByEmail liefert nie gelöschte Konten
      if (!user) {
        // Ohne diesen Zweig kehrte login() bei unbekannter Adresse sofort
        // zurück, während eine bekannte erst nach dem absichtlich teuren
        // argon2id-Vergleich (64 MiB, siehe auth/password.ts) fehlschlägt.
        // Dieser messbare Unterschied hebelt den generischen
        // InvalidCredentialsError aus: registrierte Adressen ließen sich per
        // Timing-Messung von unregistrierten unterscheiden.
        // Der Vergleich läuft daher IMMER gegen einen fest einprogrammierten
        // Dummy-Hash (mit denselben Kostenparametern), das Ergebnis wird
        // verworfen — der Rechenaufwand bleibt für beide Fälle derselbe.
        await verifyPassword(input.password, DUMMY_PASSWORD_HASH_FOR_TIMING_SAFETY);
        throw new InvalidCredentialsError();
      }

      const passwordOk = await verifyPassword(input.password, user.passwordHash);
      if (!passwordOk) {
        // Ohne await: ein zusätzlicher DB-Schreibvorgang NUR für bestehende
        // Konten machte deren Fehlversuche messbar langsamer als die für
        // unbekannte Adressen (siehe Dummy-Hash oben) — ein Existenz-Orakel.
        // record() wirft nie (siehe auditLog.service.ts).
        void deps.auditLog.record({
          clubId: user.clubId,
          actorId: null,
          actorLabel: UNKNOWN_ACTOR_LABEL,
          action: 'auth.loginFailed',
          targetId: user.id,
          targetLabel: userLabel(user),
        });
        throw new InvalidCredentialsError();
      }

      // LoginRequestSchema hat input.consentVersion bereits gegen
      // CURRENT_CONSENT_VERSION geprüft — der Nachweis unten hält damit eine
      // tatsächlich bestätigte Fassung fest, keine unterstellte. Geschrieben
      // wird nur bei einer Änderung: sonst rückte consentGivenAt bei jedem
      // Routine-Login vor, ohne dass jemand neu zugestimmt hat.
      const updated =
        user.consentVersion === CURRENT_CONSENT_VERSION
          ? user
          : await deps.users.update(user.id, {
              consentGivenAt: new Date(),
              consentVersion: CURRENT_CONSENT_VERSION,
            });

      return completeFirstFactor(updated);
    },

    // Schritt 2 der Zwei-Faktor-Anmeldung (Issue #97): mfaToken aus Schritt 1
    // plus TOTP-Code oder Wiederherstellungscode.
    async loginWithSecondFactor(input: { mfaToken: string; code?: string; recoveryCode?: string }) {
      const challenge = await verifyMfaToken(input.mfaToken, deps.keyPair);
      if (!deps.mfa) throw new MfaNotConfiguredError();
      const { verifier, challenges } = deps.mfa;
      if (!challenges.beginAttempt(challenge.jti, challenge.expiresAt)) throw new InvalidMfaTokenError();

      const user = await deps.users.findById(challenge.userId);
      if (!user || !user.totpEnabledAt) throw new InvalidMfaTokenError();
      // Während der Sperre wird kein Code geprüft, auch kein richtiger.
      if (isMfaLocked(user, new Date())) throw new MfaLockedError();

      const method = await verifier.verifySecondFactor(user, { code: input.code, recoveryCode: input.recoveryCode });
      if (!method) {
        const exhausted = challenges.isExhausted(challenge.jti, challenge.expiresAt);
        const locked = await recordSecondFactorFailure(user, { exhausted });
        if (locked) throw new MfaLockedError();
        throw exhausted ? new InvalidMfaTokenError() : new InvalidMfaCodeError();
      }
      if (!challenges.consume(challenge.jti, challenge.expiresAt)) throw new InvalidMfaTokenError();
      await deps.users.clearMfaFailures(user.id);
      if (method === 'recovery') {
        await deps.auditLog.record({ clubId: user.clubId, actorId: user.id, actorLabel: userLabel(user), action: 'auth.recoveryCodeUsed', targetId: user.id, targetLabel: userLabel(user) });
        // Ohne await, wie die übrigen Sicherheitshinweise: ein Mailfehler darf
        // die Anmeldung nicht scheitern lassen.
        void notifySecurityChange(deps.mailer, user, 'recoveryCodeUsed', 'auth');
      }
      return issueSession(user);
    },

    // Frisches Token-Paar samt Vereinskontext für eine bereits bestätigte
    // Person — für mfa.service.ts nach Änderungen, die alle Sitzungen beenden.
    async issueSessionFor(userId: string) {
      const user = await deps.users.findById(userId);
      if (!user) throw new UserNotFoundError();
      return issueSession(user);
    },

    async refresh(plainRefreshToken: string) {
      const tokenHash = hashRefreshToken(plainRefreshToken);
      const existing = await deps.refreshTokens.findByHash(tokenHash);
      if (!existing) throw new InvalidRefreshTokenError();

      // Reuse-Detection: ein Token wird AUSSCHLIESSLICH durch Rotation
      // widerrufen (siehe
      // deps.refreshTokens.consume() unten) oder durch Logout — ein Aufruf
      // mit einem bereits rotierten Token ist damit das einzige verlässliche
      // Signal für einen Token-Diebstahl: löst ein Angreifer ein gestohlenes
      // Refresh Token vor dem rechtmäßigen Gerät ein, würde er über die
      // Rotationskette sonst dauerhaften Zugriff behalten, während der
      // eigentliche Fehlschlag später beim rechtmäßigen Gerät auftritt und
      // dort wie ein normaler Sitzungsablauf aussieht. Statt nur diesen
      // einen Versuch abzulehnen, werden deshalb ALLE Sitzungen dieses
      // Nutzerkontos sofort widerrufen (revokeAllForUser() existiert
      // bereits für Logout/Kontolöschung) — sowohl das gestohlene als auch
      // das eigentlich rechtmäßige Gerät müssen sich danach neu anmelden,
      // was für einen tatsächlichen Diebstahl der einzig sichere Ausgang
      // ist. `expiresAt` wird hier bewusst NICHT mitgeprüft: ein
      // wiederverwendetes Token bleibt auch nach seinem eigenen Ablaufdatum
      // ein Diebstahlsignal, solange der Datensatz noch existiert.
      //
      // WICHTIG: der Zweig reagiert scharf auf JEDE Zweit-Verwendung — auch
      // auf ein versehentlich doppelt geschicktes Token. apiClient.js bündelt
      // gleichzeitige refreshTokens()-Aufrufe deshalb auf genau einen
      // In-Flight-Versuch; ohne das schlüge dieser Schutz gegen das eigene,
      // harmlose Nebeneinanderherlaufen der App zu.
      if (existing.revokedAt) {
        await deps.refreshTokens.revokeAllForUser(existing.userId);
        await recordRefreshTokenReuse(existing.userId);
        throw new InvalidRefreshTokenError();
      }

      if (existing.expiresAt.getTime() < Date.now()) throw new InvalidRefreshTokenError();

      const user = await deps.users.findById(existing.userId);
      if (!user) throw new InvalidRefreshTokenError();

      // Pflicht zur Zwei-Faktor-Anmeldung (Issue #97): eine Sitzung aus der
      // Zeit vor der Pflicht (Deployment mit MFA_ENFORCE, Vereinspflicht neu
      // eingeschaltet, Zurücksetzen, neue Admin-Rolle) wird nicht verlängert.
      // Die Person meldet sich neu an und landet in der erzwungenen
      // Einrichtung. Das Token wird dabei eingelöst, damit es nicht als
      // "wiederverwendet" die Diebstahl-Erkennung auslöst.
      if (await mfaSetupPending(user)) {
        await deps.refreshTokens.consume(existing.id);
        throw new MfaSetupRequiredError();
      }

      // Rotation: das alte Token wird ungültig, sobald ein neues ausgestellt
      // wurde — ein wiederverwendetes (z. B. gestohlenes) altes Token
      // funktioniert danach nicht mehr (siehe Reuse-Detection oben, die
      // genau DIESEN Fall abfängt).
      //
      // consume() widerruft atomar und nur, falls das Token noch aktiv ist.
      // Die revokedAt-Prüfung oben allein reicht nicht: zwei gleichzeitige
      // Anfragen mit demselben Token sähen dort beide `null` und bekämen
      // beide ein neues Token-Paar — ein Angreifer könnte die Token-Familie
      // so unbemerkt abzweigen. Wer hier verliert, hat ein bereits
      // rotiertes Token benutzt: dieselbe Reaktion wie bei der
      // Reuse-Detection.
      //
      // Das neue Paar wird bewusst VOR consume() ausgestellt: so existiert
      // das neue Refresh Token des Gewinners bereits, wenn der Verlierer
      // revokeAllForUser() aufruft, und wird mit widerrufen. Andersherum
      // könnte der Widerruf vor dem Speichern des neuen Tokens laufen und
      // es überleben lassen.
      const tokens = await issueTokens(user);
      if (!(await deps.refreshTokens.consume(existing.id))) {
        await deps.refreshTokens.revokeAllForUser(existing.userId);
        await recordRefreshTokenReuse(existing.userId);
        throw new InvalidRefreshTokenError();
      }
      const clubContext = await resolveClubContext(deps.clubs, user.clubId);
      return { ...tokens, user: toPublicUser(user), ...clubContext };
    },

    async logout(plainRefreshToken: string) {
      const tokenHash = hashRefreshToken(plainRefreshToken);
      const existing = await deps.refreshTokens.findByHash(tokenHash);
      if (existing && !existing.revokedAt) {
        await deps.refreshTokens.revoke(existing.id);
      }
      // Logout ist idempotent: ein bereits ungültiges/unbekanntes Token
      // führt nicht zu einem Fehler — der Effekt ("nicht mehr eingeloggt")
      // ist ohnehin bereits erreicht.
    },

    // "Passwort vergessen". Liefert
    // IMMER denselben Effekt nach außen (kein Fehler, keine Information
    // darüber, ob die E-Mail-Adresse zu einem Konto gehört) — verhindert
    // User-Enumeration über diesen öffentlichen, nicht authentifizierten
    // Endpunkt, analog zum generischen InvalidCredentialsError bei login().
    // Anders als bei login() wird hier bewusst NICHT auf einen
    // Dummy-Arbeitsaufwand für den "nicht gefunden"-Fall gesetzt: die
    // eigentlich variable, potenziell verräterische Zeitkomponente ist
    // hier nicht ein Passwort-Hash-Vergleich (konstant teuer, einfach
    // anzugleichen), sondern der E-Mail-Versand (SMTP-Netzwerklatenz, von
    // Natur aus stark schwankend) — sendPasswordResetEmail() wird daher
    // bewusst NICHT awaited (siehe unten), sodass die Antwortzeit für
    // "gefunden" und "nicht gefunden" ähnlich schnell (dominiert von der
    // DB-Abfrage) bleibt, statt für den "gefunden"-Fall um einen vollen
    // SMTP-Roundtrip zu wachsen.
    //
    // Dasselbe gilt für die Arbeit ZWISCHEN Suche und Versand: Token-
    // Erzeugung und -Hash laufen auf BEIDEN Pfaden, sonst bliebe eine
    // stabile, messbare Differenz, über die sich die Adressliste eines
    // Vereins durchprobieren ließe. Der Schreibvorgang selbst lässt sich ohne
    // Konto nicht spiegeln und wird deshalb — wie der Mailversand — nicht
    // awaitet.
    async requestPasswordReset(email: string): Promise<void> {
      const user = await deps.users.findByEmail(email); // liefert nie gelöschte Konten
      const { plainToken, tokenHash, expiresAt } = generatePasswordResetToken(deps.passwordResetTtlMinutes);
      if (!user) return;

      // Bewusst ohne await (siehe Kommentar oben) — der Aufrufer wartet auf
      // keines von beidem, die generische Antwort geht sofort zurück.
      //
      // Der Mailversand hängt per `.then()` AM Schreiben des Tokens, statt
      // parallel dazu zu laufen: schlüge nur der Schreibvorgang fehl (DB
      // kurzzeitig nicht erreichbar), ginge sonst eine Mail mit einem Link
      // hinaus, dessen Token nie gespeichert wurde. Diese Person
      // bekäme beim Klick InvalidOrExpiredResetTokenError ("ungültig,
      // abgelaufen oder bereits verwendet") angezeigt, obwohl nichts davon
      // zutrifft — der einzige Hinweis auf die eigentliche Ursache wäre
      // die untenstehende, rein serverseitige Log-Zeile gewesen. Ein
      // Fehlschlag AN JEDER Stelle dieser Kette (Schreiben ODER Versand)
      // wird weiterhin nur geloggt, nie an den Client durchgereicht.
      // Ebenfalls ohne await, aus demselben Grund wie der Mailversand.
      void deps.auditLog.record({
        clubId: user.clubId,
        actorId: null,
        actorLabel: UNKNOWN_ACTOR_LABEL,
        action: 'auth.passwordResetRequested',
        targetId: user.id,
        targetLabel: userLabel(user),
      });
      deps.passwordResetTokens
        .create(user.id, tokenHash, expiresAt)
        .then(() =>
          deps.mailer.sendPasswordResetEmail({
            to: user.email,
            recipientName: user.name,
            resetUrl: buildPasswordResetUrl(deps.frontendBaseUrl, plainToken),
            expiresAt,
            locale: user.locale,
          }),
        )
        .catch((err) => {
          console.error('[auth] Fehler beim Zurücksetzen-Passwort-Ablauf (Token speichern/E-Mail versenden):', err);
        });
    },

    // Löst ein per E-Mail zugestelltes Reset-Token ein. Wie
    // acceptInvitation() meldet sich die Person danach direkt an (issueTokens()
    // unten) — sie hat mit dem Öffnen des Links bereits Zugriff auf das
    // E-Mail-Postfach nachgewiesen, ein zusätzlicher manueller Login-Schritt
    // böte keinen echten Sicherheitsgewinn, nur schlechtere UX.
    //
    // Sicherheitsmaßnahme: ALLE bestehenden Sitzungen (Refresh Tokens)
    // werden vor der Neuausstellung widerrufen — ein zurückgesetztes
    // Passwort deutet typischerweise auf einen (vermuteten) Kontokompromiss
    // hin; jedes andere angemeldete Gerät muss sich danach mit dem neuen
    // Passwort neu anmelden, analog zur Reuse-Detection in refresh().
    //
    // Mit aktivem TOTP ändert sich das Passwort erst nach einem gültigen
    // zweiten Faktor (Issue #110): der Link belegt nur den Zugriff auf das
    // Postfach. Ohne Code bleiben Passwort, Sitzungen und Link unangetastet
    // (MfaCodeRequiredError); falsche Codes zählen wie bei der Anmeldung
    // gegen die Kontosperre.
    async resetPassword(plainToken: string, newPassword: string, secondFactor: SecondFactorInput = {}) {
      const tokenHash = hashPasswordResetToken(plainToken);
      const existing = await deps.passwordResetTokens.findByHash(tokenHash);
      if (!existing) throw new InvalidOrExpiredResetTokenError();
      if (existing.usedAt) throw new InvalidOrExpiredResetTokenError();
      if (existing.expiresAt.getTime() < Date.now()) throw new InvalidOrExpiredResetTokenError();

      const user = await deps.users.findById(existing.userId);
      if (!user) throw new InvalidOrExpiredResetTokenError(); // Konto zwischenzeitlich gelöscht

      // Vor dem Einlösen: ein abgelehntes Passwort soll den Link nicht verbrauchen.
      assertPasswordPolicy(newPassword, user.roles);

      let secondFactorMethod: 'totp' | 'recovery' | null = null;
      if (user.totpEnabledAt) {
        if (!deps.mfa?.verifier.isAvailable()) throw new MfaNotConfiguredError();
        if (isMfaLocked(user, new Date())) throw new MfaLockedError();
        if (!secondFactor.code && !secondFactor.recoveryCode) throw new MfaCodeRequiredError();
        secondFactorMethod = await deps.mfa.verifier.verifySecondFactor(user, secondFactor);
        if (!secondFactorMethod) {
          const locked = await recordSecondFactorFailure(user, { context: 'passwordReset' });
          if (locked) throw new MfaLockedError();
          void notifySecurityChange(deps.mailer, user, 'passwordResetMfaFailed', 'auth');
          throw new InvalidMfaCodeError();
        }
        await deps.users.clearMfaFailures(user.id);
      }
      // Hashen VOR dem Einlösen: argon2id ist der langsame Schritt, und ein
      // bereits eingelöstes Token soll nicht an einem Fehler beim Hashen
      // verfallen.
      const passwordHash = await hashPassword(newPassword);
      // Atomar einlösen, BEVOR das Passwort geändert wird — die usedAt-Prüfung
      // oben allein ließe zwei gleichzeitige Anfragen mit demselben Link
      // beide durch (beide ändern das Passwort, beide erhalten eine Sitzung).
      if (!(await deps.passwordResetTokens.consume(existing.id))) {
        throw new InvalidOrExpiredResetTokenError();
      }
      const updated = await deps.users.update(user.id, { passwordHash });
      // Entwertet jeden ANDEREN offenen Reset-Link desselben Kontos. Sonst
      // bliebe bei mehreren angeforderten Reset-Mails jeder weitere Link
      // gültig und löste trotz des neuen Passworts erneut einen Wechsel samt
      // Auto-Login aus.
      await deps.passwordResetTokens.markAllUsedForUser(user.id);
      await deps.refreshTokens.revokeAllForUser(user.id);
      await deps.auditLog.record({
        clubId: updated.clubId,
        actorId: updated.id,
        actorLabel: userLabel(updated),
        action: 'auth.passwordReset',
        targetId: updated.id,
        targetLabel: userLabel(updated),
      });

      if (secondFactorMethod === 'recovery') {
        await deps.auditLog.record({ clubId: updated.clubId, actorId: updated.id, actorLabel: userLabel(updated), action: 'auth.recoveryCodeUsed', targetId: updated.id, targetLabel: userLabel(updated) });
        void notifySecurityChange(deps.mailer, updated, 'recoveryCodeUsed', 'auth');
      }
      // Beide Faktoren sind belegt: direkt anmelden. Ohne TOTP gilt dasselbe
      // wie nach dem Passwort: ist TOTP Pflicht, aber nicht eingerichtet,
      // folgt die erzwungene Einrichtung.
      if (secondFactorMethod) return issueSession(updated);
      return completeFirstFactor(updated);
    },

    // Passwortwechsel für die aktuell eingeloggte Person. Verlangt zusätzlich
    // das aktuelle Passwort, damit ein kurzzeitig entwendeter Access Token
    // allein nicht ausreicht, um die rechtmäßige Person dauerhaft auszusperren.
    //
    // Widerruft — wie resetPassword() oben — ALLE bestehenden Sitzungen und
    // stellt danach sofort ein frisches Token-Paar aus: die AKTUELLE
    // Sitzung bleibt dadurch nahtlos angemeldet, jede ANDERE (z. B. ein
    // verlorenes/gestohlenes Gerät) wird abgemeldet.
    async changePassword(userId: string, currentPassword: string, newPassword: string) {
      const user = await deps.users.findById(userId);
      if (!user) throw new UserNotFoundError();

      const currentPasswordOk = await verifyPassword(currentPassword, user.passwordHash);
      if (!currentPasswordOk) throw new InvalidCurrentPasswordError();

      assertPasswordPolicy(newPassword, user.roles);
      const passwordHash = await hashPassword(newPassword);
      const updated = await deps.users.update(userId, { passwordHash });
      // Ein regulärer Passwortwechsel entwertet auch einen zuvor
      // angeforderten, noch offenen "Passwort vergessen"-Link — sonst bliebe
      // der gültig, obwohl das Konto längst ein neues Passwort hat.
      await deps.passwordResetTokens.markAllUsedForUser(userId);
      await deps.refreshTokens.revokeAllForUser(userId);
      await deps.auditLog.record({
        clubId: updated.clubId,
        actorId: userId,
        actorLabel: userLabel(updated),
        action: 'user.passwordChanged',
        targetId: userId,
        targetLabel: userLabel(updated),
      });

      // Ohne diesen Hinweis erführe die rechtmäßige Person von einer
      // Übernahme erst beim nächsten eigenen Anmeldeversuch. Bewusst ohne
      // await (wie bei requestPasswordReset()): ein Fehlschlag darf den
      // erfolgreichen Passwortwechsel nicht verzögern oder scheitern lassen.
      void notifySecurityChange(deps.mailer, user, 'password', 'auth');

      const tokens = await issueTokens(updated);
      const clubContext = await resolveClubContext(deps.clubs, updated.clubId);
      return { ...tokens, user: toPublicUser(updated), ...clubContext };
    },

    // E-Mail-Wechsel für die aktuell eingeloggte Person — verlangt wie
    // changePassword() zusätzlich das aktuelle Passwort. `email` ist deshalb
    // bewusst KEIN Feld von updateMe()/UpdateMeRequestSchema (Begründung am
    // Schema in packages/shared-types/src/auth.ts): ohne diese Prüfung hätte
    // ein kurzzeitig entwendeter,
    // noch gültiger Access Token gereicht, um die hinterlegte Adresse auf
    // eine eigene umzubiegen und sich über POST /auth/forgot-password
    // selbst einen Reset-Link zuzustellen — eine dauerhafte
    // Kontoübernahme, bei der die rechtmäßige Person weder die neue
    // E-Mail-Adresse noch das anschließend gesetzte Passwort kennt.
    //
    // Widerruft — wie changePassword() — ALLE bestehenden Sitzungen und
    // stellt sofort ein frisches Token-Paar für die AKTUELLE Sitzung aus:
    // jede künftige "Passwort vergessen"-Anfrage geht ab sofort an die
    // NEUE Adresse, ein Wechsel ist damit ebenso sicherheitsrelevant wie
    // ein Passwortwechsel.
    async changeEmail(userId: string, currentPassword: string, newEmail: string) {
      const user = await deps.users.findById(userId);
      if (!user) throw new UserNotFoundError();

      const currentPasswordOk = await verifyPassword(currentPassword, user.passwordHash);
      if (!currentPasswordOk) throw new InvalidCurrentPasswordError();

      // Schneller, klarer Vorab-Check für den häufigen Fall (Adresse
      // gehört zu einem AKTIVEN Konto) — spart einen DB-Schreibversuch,
      // der ohnehin scheitern würde.
      //
      // Schließt das EIGENE Konto per `emailTaken.id !== userId` aus, statt
      // vorab `newEmail !== user.email` zu vergleichen: findByEmail() gleicht
      // case-insensitiv ab und fände damit auch die eigene, abweichend
      // geschriebene Adresse — ein Zeichenvergleich lehnte die reine
      // Normalisierung „Anna@verein.de" -> „anna@verein.de" fälschlich als
      // „bereits vergeben" ab.
      const emailTaken = await deps.users.findByEmail(newEmail);
      if (emailTaken && emailTaken.id !== userId) throw new EmailAlreadyRegisteredError();

      let updated: UserRecord;
      try {
        updated = await deps.users.update(userId, { email: newEmail });
      } catch (err) {
        // Analog zum P2002-Fang in acceptInvitation(): findByEmail() liefert
        // nur aktive Konten, meldet die Adresse eines soft-gelöschten also als
        // frei, obwohl `email` in der Datenbank `@unique` bleibt. Ohne diesen
        // Fang schlüge P2002 als 500 durch statt als der 409, den eine Adresse
        // eines aktiven Kontos liefert — ein Existenz-Orakel.
        if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
          throw new EmailAlreadyRegisteredError();
        }
        throw err;
      }

      await deps.refreshTokens.revokeAllForUser(userId);
      await deps.auditLog.record({
        clubId: updated.clubId,
        actorId: userId,
        actorLabel: userLabel(updated),
        action: 'user.emailChanged',
        targetId: userId,
        targetLabel: userLabel(updated),
        metadata: { oldEmail: user.email, newEmail: updated.email },
      });

      // Geht an user.email, die Adresse VOR dem Wechsel — nicht an
      // updated.email: im Übernahme-Fall gehört die neue Adresse bereits der
      // angreifenden Person, nur die bisherige erreicht noch die rechtmäßige.
      // Ohne await, aus demselben Grund wie bei changePassword().
      void notifySecurityChange(deps.mailer, user, 'email', 'auth');

      const tokens = await issueTokens(updated);
      const clubContext = await resolveClubContext(deps.clubs, updated.clubId);
      return { ...tokens, user: toPublicUser(updated), ...clubContext };
    },

    async getMe(userId: string) {
      const user = await deps.users.findById(userId);
      if (!user) throw new UserNotFoundError();
      const clubContext = await resolveClubContext(deps.clubs, user.clubId);
      return { ...toPublicUser(user), ...clubContext, operatorContactEmail: deps.operatorContactEmail ?? null };
    },

    // Für die 409-Antwort last_admin von DELETE /api/me (auth.route.ts).
    operatorContactEmail(): string | null {
      return deps.operatorContactEmail ?? null;
    },

    // `email` ist bewusst KEIN Feld dieses Patches — siehe changeEmail()
    // oben bzw. den Kommentar an UpdateMeRequestSchema.
    async updateMe(userId: string, patch: { name?: string; locale?: string }) {
      const current = await deps.users.findById(userId);
      if (!current) throw new UserNotFoundError();

      const updated = await deps.users.update(userId, patch);
      // enabledModules mitgegeben (wie getMe()): state.js ersetzt `current`
      // nach einem Profil-Update komplett durch diese Antwort (siehe
      // updateProfile()) — ohne dieses Feld ginge die zuvor bei
      // Login/Refresh geladene Modul-Information dabei verloren.
      const clubContext = await resolveClubContext(deps.clubs, updated.clubId);
      return { ...toPublicUser(updated), ...clubContext, operatorContactEmail: deps.operatorContactEmail ?? null };
    },

    // Art. 15 DSGVO (Recht auf Auskunft): bündelt den eigenen Nutzer-
    // Datensatz sowie — falls über athleteId verknüpft — das
    // Athletenprofil und dessen Ergebnisse/Startlisteneinträge/
    // Handlungsfelder/Anwesenheitseinträge.
    async exportMyData(userId: string) {
      return deps.profileGateway.exportUserData(userId);
    },

    // Art. 17 DSGVO (Recht auf Löschung): sofortiger Soft-Delete von
    // Konto + verknüpften fachlichen Daten, Widerruf aller Sitzungen
    // (Refresh Tokens), und Planung des endgültigen, unwiderruflichen
    // Hard-Purge nach der Aufbewahrungsfrist (siehe
    // jobs/purgeExpiredDeletions.ts).
    //
    // Vorher bestätigt die Person mit dem aktuellen Passwort und, falls sie
    // TOTP nutzt, mit einem zweiten Faktor — geprüft wie beim Abschalten der
    // Zwei-Faktor-Anmeldung (mfa.service.ts: disable()), Passwort vor Code.
    // Ein verwendeter Wiederherstellungscode ist danach verbraucht. Schlägt
    // eine Prüfung fehl, bleibt alles unverändert.
    async requestAccountDeletion(userId: string, currentPassword: string, secondFactor: SecondFactorInput = {}) {
      // Vor requestErasure() geladen (nicht danach) — Name/E-Mail werden
      // hier nur für den Audit-Log-Schnappschuss gebraucht (Abschnitt 2.3
      // des Plans: Akteur = Ziel bei einer Selbstlöschung), der Soft-Delete
      // selbst ändert weder Name noch E-Mail.
      const user = await deps.users.findById(userId);
      if (!user) throw new UserNotFoundError();
      if (!(await verifyPassword(currentPassword, user.passwordHash))) throw new InvalidCurrentPasswordError();
      if (user.totpEnabledAt) {
        if (!deps.mfa?.verifier.isAvailable()) throw new MfaNotConfiguredError();
        if (!secondFactor.code && !secondFactor.recoveryCode) throw new MfaCodeRequiredError();
        if (!(await deps.mfa.verifier.verifySecondFactor(user, secondFactor))) throw new InvalidMfaCodeError();
      }
      const request = await deps.profileGateway.requestErasure(userId, deps.dataErasureRetentionDays);
      await deps.refreshTokens.revokeAllForUser(userId);
      await deps.auditLog.record({
        clubId: user?.clubId ?? null,
        actorId: userId,
        actorLabel: userLabelOr(user, userId),
        action: 'user.deletionRequested',
        targetId: userId,
        targetLabel: userLabelOr(user, userId),
        metadata: { purgeAfter: request.purgeAfter.toISOString() },
      });
      return { purgeAfter: request.purgeAfter };
    },

    // GET /api/users — Nutzerverwaltung: bestehende Vereinsmitglieder
    // anzeigen. admin sieht immer den eigenen Verein (eine mitgeschickte
    // abweichende clubId wird ignoriert, analog zu createInvitation());
    // superadmin gehört zu keinem Verein und muss die clubId daher
    // explizit angeben.
    async listClubMembers(requester: { roles: string[]; clubId: string | null }, requestedClubId?: string) {
      const clubId = requester.roles.includes('superadmin') ? requestedClubId : requester.clubId;
      if (!clubId) throw new ClubIdRequiredError();

      // Sortiert nach der jeweils HÖCHSTEN Rolle einer Person (docs/
      // kampfrichter-modul-plan.md, Abschnitt 1.4) — reine Anzeige-/
      // Gruppierungslogik, keine Berechtigung. Ein Konto mit mehreren
      // Rollen (z. B. trainer + athlete) erscheint dadurch in derselben
      // Gruppe wie ein reiner Trainer.
      // docs/Plans/kampfrichter-modul-plan.md, Abschnitt 1.4: "referee" reiht
      // sich zwischen trainer und athlete ein (admin > trainer > referee >
      // athlete).
      const rolePriority: Record<string, number> = { admin: 0, trainer: 1, referee: 2, athlete: 3, superadmin: 4 };
      const bestPriority = (roles: string[]) => Math.min(...roles.map((r) => rolePriority[r] ?? 9), 9);
      return listMembers(clubId, {
        compare: (a, b) => {
          const roleDiff = bestPriority(a.roles) - bestPriority(b.roles);
          return roleDiff !== 0 ? roleDiff : a.name.localeCompare(b.name);
        },
        project: toPublicUser,
      });
    },

    // GET /api/users/trainers — mögliche Zuständige für ein Handlungsfeld
    // (siehe ActionItem.assignedTrainerId): Trainer:innen UND Admins des
    // eigenen Vereins, da ein Handlungsfeld auch von einem Admin erfasst
    // werden kann und der/die Erfasser:in dann standardmäßig selbst
    // zuständig ist (siehe apps/web/js/modules/actionItems.js). Anders als
    // listClubMembers() ohne clubId-Parameter — die Rolle "trainer" darf
    // (anders als admin/superadmin) keinen fremden Verein abfragen, und
    // beide anfragenden Rollen haben stets eine eigene clubId.
    async listAssignableTrainers(requester: { clubId: string | null }) {
      if (!requester.clubId) throw new ClubIdRequiredError();

      return listMembers(requester.clubId, {
        filter: (u) => u.roles.includes('trainer') || u.roles.includes('admin'),
        compare: (a, b) => a.name.localeCompare(b.name),
        // Schmale Projektion statt toPublicUser(), siehe listMembers() oben.
        project: (u) => ({ id: u.id, name: u.name, roles: u.roles }),
      });
    },

    // PATCH /api/users/:userId/roles — admin, eigener Verein (docs/
    // kampfrichter-modul-plan.md, Abschnitt 1.4). Ersetzt die vollständige
    // Rollenmenge einer Person (kein Add/Remove-Diff, siehe
    // UpdateUserRolesRequestSchema-Kommentar in shared-types) und widerruft
    // danach ALLE Sitzungen der Zielperson: ohne das bliebe eine entzogene
    // Rolle bis zu JWT_REFRESH_TTL_DAYS (Standard 30 Tage) lang wirksam,
    // weil das Access Token die Rollen zum Ausstellzeitpunkt einfriert und
    // ein Refresh sie unverändert erneuert (analog revokeAllForUser() bei
    // der DSGVO-Löschung/einem Passwortwechsel).
    async updateUserRoles(targetUserId: string, roles: string[], requester: { id: string; clubId: string | null }) {
      if (roles.includes('superadmin')) throw new CannotAssignSuperadminError();
      if (!requester.clubId) throw new ClubIdRequiredError();

      const target = await deps.users.findById(targetUserId);
      if (!target) throw new UserNotFoundError();
      if (target.clubId !== requester.clubId) throw new ForeignClubUserError();
      const oldRoles = target.roles;

      // Wirft LastAdminError, wenn danach kein aktiver Admin im Verein
      // bliebe — atomar im Repository, damit sich zwei Admins nicht
      // gleichzeitig gegenseitig die Rolle entziehen können.
      const updated = await deps.users.updateRolesKeepingAnAdmin(targetUserId, roles);
      await deps.refreshTokens.revokeAllForUser(targetUserId);
      const actor = await deps.users.findById(requester.id);
      await deps.auditLog.record({
        clubId: requester.clubId,
        actorId: requester.id,
        actorLabel: userLabelOr(actor, requester.id),
        action: 'user.rolesChanged',
        targetId: targetUserId,
        targetLabel: userLabel(updated),
        metadata: { oldRoles, newRoles: roles },
      });
      return toPublicUser(updated);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
