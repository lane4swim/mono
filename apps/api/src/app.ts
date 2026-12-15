// Trennung von "App bauen" (app.ts) und "App starten" (index.ts) ist
// bewusst — so kann ein Test die App per Fastify's `.inject()` gegen
// echte Route-Handler testen, ohne einen Netzwerk-Port zu belegen.
//
// Phase 1: `overrides.authService`/`overrides.invitationsService` erlauben
// es Tests, die Business-Logik mit In-Memory-Repositories statt Prisma zu
// verdrahten (siehe *.repository.memory.ts) — Produktion nutzt ohne
// Override automatisch die Prisma-Implementierung.
import Fastify, { type FastifyInstance } from 'fastify';
import type { Env } from './config/env.js';
import { registerSecurityPlugins } from './plugins/security.js';
import { registerHttpErrorHandler } from './plugins/httpErrorHandler.js';
import authenticatePlugin from './plugins/authenticate.js';
import { healthRoutes } from './modules/health/health.route.js';
import { jobsRoutes } from './modules/jobs/jobs.route.js';
import { createJobsStatusService } from './modules/jobs/jobs.service.js';
import { PrismaJobStateRepository, type JobStateRepository } from './jobs/scheduler/jobState.repository.js';
import { authRoutes } from './modules/auth/auth.route.js';
import { syncRoutes } from './modules/sync/sync.route.js';
import { createClubModulesResolver, type ClubModulesLookup } from './plugins/clubModules.js';
import { PrismaAnnouncementRecipientsGateway } from './modules/sync/announcementRecipients.repository.js';
import { parentsRoutes } from './modules/parents/parents.route.js';
import { createParentsService, type ParentsService } from './modules/parents/parents.service.js';
import { PrismaParentLinkRepository, PrismaParentsAthleteLookup } from './modules/parents/parents.repository.js';
import { PrismaParentOverviewGateway } from './modules/parents/parents.overview.repository.js';
import { PrismaParentCalendarGateway } from './modules/parents/parents.calendar.repository.js';
import { invitationsRoutes } from './modules/invitations/invitations.route.js';
import { createAuthService, type AuthService } from './modules/auth/auth.service.js';
import { PrismaUserRepository, PrismaRefreshTokenRepository, PrismaPasswordResetTokenRepository, PrismaMfaRecoveryCodeRepository } from './modules/auth/auth.repository.js';
import { createInvitationsService, type InvitationsService } from './modules/invitations/invitations.service.js';
import { PrismaClubRepository, PrismaInvitationRepository, PrismaAthleteRepository } from './modules/invitations/invitations.repository.js';
import { createSyncService, type SyncService } from './modules/sync/sync.service.js';
import { PrismaSyncGateway } from './modules/sync/sync.gateway.js';
import { PrismaProfileDataGateway } from './modules/profile/profile.repository.js';
import { qualificationsRoutes } from './modules/qualifications/qualifications.route.js';
import { createQualificationsService, type QualificationsService } from './modules/qualifications/qualifications.service.js';
import { PrismaUserQualificationRepository, PrismaQualificationReminderSettingRepository } from './modules/qualifications/qualifications.repository.js';
import { refereesRoutes } from './modules/referees/referees.route.js';
import { createRefereesService, type RefereesService } from './modules/referees/referees.service.js';
import { createRefereeNotifier } from './modules/referees/referees.notify.js';
import { PrismaRefereeAssignmentRepository, PrismaCompetitionRepository } from './modules/referees/referees.repository.js';
import { auditLogRoutes } from './modules/auditLog/auditLog.route.js';
import { createAuditLogService, type AuditLogService } from './modules/auditLog/auditLog.service.js';
import { PrismaAuditLogRepository } from './modules/auditLog/auditLog.repository.js';
import { clubLegalInfoRoutes } from './modules/clubLegalInfo/clubLegalInfo.route.js';
import { createClubLegalInfoService, type ClubLegalInfoService } from './modules/clubLegalInfo/clubLegalInfo.service.js';
import { PrismaClubLegalInfoRepository } from './modules/clubLegalInfo/clubLegalInfo.repository.js';
import { SmtpMailSender, ConsoleMailSender, type MailSender } from './mail/mailer.js';
import { pushRoutes } from './modules/push/push.route.js';
import { PrismaPushSubscriptionRepository, type PushSubscriptionRepository } from './modules/push/push.repository.js';
import { WebPushSender } from './push/pusher.webpush.js';
import { ConsolePushSender } from './push/pusher.console.js';
import type { PushSender } from './push/pusher.js';
import { resolveKeyPair } from './auth/keys.js';
import { getPrisma } from './db/prisma.js';
import { resolveTotpEncryptionKey } from './auth/mfaKey.js';
import { createMfaVerifier } from './modules/mfa/mfa.core.js';
import { MfaChallengeStore } from './modules/mfa/mfaChallenges.js';
import { createMfaService, type MfaService } from './modules/mfa/mfa.service.js';
import { mfaRoutes } from './modules/mfa/mfa.route.js';

export interface BuildAppOverrides {
  authService?: AuthService;
  invitationsService?: InvitationsService;
  syncService?: SyncService;
  // Datenquelle des Modul-Resolvers (plugins/clubModules.ts) für Sync,
  // Qualifikationen und Kampfrichter. Unabhängig von den Services
  // überschreibbar, damit Tests mit In-Memory-Services auch eine
  // In-Memory-Club-Lookup mitgeben können, ohne echte Datenbank.
  clubs?: ClubModulesLookup;
  qualificationsService?: QualificationsService;
  refereesService?: RefereesService;
  auditLogService?: AuditLogService;
  clubLegalInfoService?: ClubLegalInfoService;
  parentsService?: ParentsService;
  mailer?: MailSender;
  pusher?: PushSender;
  pushSubscriptions?: PushSubscriptionRepository;
  keyPair?: ReturnType<typeof resolveKeyPair>;
  mfaService?: MfaService;
  // Zustand der Hintergrundjobs (Statusanzeige + /health, siehe
  // modules/jobs) — In-Memory-Override für Tests ohne Datenbank.
  jobStates?: JobStateRepository;
}

// Standardmäßige Gültigkeitsdauer von Einladungen (kann später konfigurierbar
// gemacht werden, z. B. über env.ts, falls gewünscht).
const CLUB_INVITATION_TTL_DAYS = 14; // Admin-Einladungen: etwas großzügiger
const MEMBER_INVITATION_TTL_DAYS = 7; // Trainer:in-/Athlet:in-Einladungen
// "Passwort vergessen" (Sicherheitsreview 2026-08, Befund M5) — bewusst
// deutlich kürzer als jede Einladungs-TTL oben (siehe auth/tokens.ts:
// generatePasswordResetToken()-Kommentar für die Begründung).
const PASSWORD_RESET_TTL_MINUTES = 60;

// Sicherheitsreview 2026-08-27, Befund H1 — siehe ausführlichen
// Kommentar bei TRUSTED_PROXY_IPS in config/env.ts für die volle
// Vorgeschichte (H2 des Sicherheitsreviews 2026-08 -> `trustProxy: true`
// -> Befund H1). Leere Liste -> `false` (Fastifys sicherer Default, kein
// Hop wird vertraut) statt eines leeren Arrays — funktional identisch
// (@fastify/proxy-addr behandelt beides gleich), liest sich an der
// Aufrufstelle unten aber klarer als "kein Proxy konfiguriert".
function resolveTrustProxy(env: Env): boolean | string[] {
  const trustedProxies = env.TRUSTED_PROXY_IPS.split(',')
    .map((ip) => ip.trim())
    .filter(Boolean);
  return trustedProxies.length > 0 ? trustedProxies : false;
}

// Exportiert (statt modulintern), damit scripts/notifyExpiringQualifications.ts
// dieselbe SMTP-vs.-Konsole-Entscheidung trifft wie die eigentliche App
// (buildApp() unten), ohne sie zu duplizieren.
export function resolveMailer(env: Env): MailSender {
  if (!env.SMTP_HOST) return new ConsoleMailSender();
  return new SmtpMailSender({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    user: env.SMTP_USER,
    password: env.SMTP_PASSWORD,
    fromEmail: env.SMTP_FROM_EMAIL,
    fromName: env.SMTP_FROM_NAME,
  });
}

// Exportiert (statt modulintern), analog resolveMailer() oben, damit
// scripts/notifyExpiringQualifications.ts und
// scripts/notifyUpcomingSessions.ts dieselbe VAPID-vs.-Konsole-
// Entscheidung treffen wie die eigentliche App.
export function resolvePushSender(env: Env): PushSender {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return new ConsolePushSender();
  return new WebPushSender({
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT || `mailto:${env.SMTP_FROM_EMAIL}`,
  });
}

export async function buildApp(env: Env, overrides: BuildAppOverrides = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: env.NODE_ENV !== 'test',
    // Sicherheitskorrektur (Sicherheitsreview 2026-08, Befund H2): ohne
    // trustProxy ignoriert Fastify den von allen Deployment-Anleitungen
    // gesetzten "X-Forwarded-For"-Header — request.ip ist dann für JEDE
    // Anfrage die Adresse des vorgeschalteten Nginx (siehe docs/deployment*.md),
    // nicht die des tatsächlichen Clients. Alle IP-basierten Rate-Limits
    // kollabierten dadurch auf einen EINZIGEN, geteilten Zähler für die
    // gesamte Installation — ein einzelner Client konnte damit alle
    // anderen aussperren.
    //
    // Sicherheitskorrektur (Sicherheitsreview 2026-08-27, Befund H1): der
    // damalige Fix (`trustProxy: true`) behob das, öffnete dabei aber
    // eine neue Lücke: `true` vertraut JEDER Adresse in der Kette als
    // Proxy, Fastify übernimmt dadurch den am weitesten LINKS stehenden
    // "X-Forwarded-For"-Eintrag als request.ip — und genau den bestimmt
    // ein Client vollständig selbst, da Nginx nur ANHÄNGT
    // (`$proxy_add_x_forwarded_for`), statt den Header zu ersetzen. Jedes
    // IP-basierte Rate-Limit (Login, "Passwort vergessen", Refresh, …)
    // war dadurch mit einem frei wählbaren Header-Wert pro Anfrage
    // umgehbar. resolveTrustProxy() benennt stattdessen NUR die
    // tatsächlich vertrauenswürdigen Proxy-Adressen (siehe
    // TRUSTED_PROXY_IPS in config/env.ts) — Fastify/proxy-addr überspringt
    // dann ausschließlich diese Hops und liefert den ersten NICHT
    // vertrauenswürdigen Eintrag als request.ip, unabhängig davon, was ein
    // Client selbst in den Header schreibt (empirisch verifiziert: eine
    // Anfrage direkt an die API, nicht von einer vertrauenswürdigen
    // Adresse, liefert weiterhin die echte Peer-Adresse, auch bei
    // gesetztem Fälschungs-Header).
    trustProxy: resolveTrustProxy(env),
  });

  // Wichtig: dasselbe Schlüsselpaar wird sowohl für die Token-Ausstellung
  // (authService) als auch für die Verifikation (authenticate-Plugin und
  // Rate-Limits je Token in plugins/security.ts) verwendet. Ein Override
  // muss beides konsistent mitbringen — siehe test/auth/auth.route.test.ts,
  // das genau deshalb `{ authService, keyPair }` gemeinsam übergibt.
  const keyPair = overrides.keyPair ?? resolveKeyPair(env);
  await registerSecurityPlugins(app, env, keyPair);
  // Auf der Wurzelinstanz registriert (vor jedem app.register() für die
  // Routen-Module unten) — gilt dadurch automatisch für alle Routen, ohne
  // dass jedes Modul einzeln daran denken muss.
  registerHttpErrorHandler(app);

  await app.register(authenticatePlugin, { keyPair });

  const mailer = overrides.mailer ?? resolveMailer(env);

  // getPrisma() wird bewusst erst HIER (lazy) aufgerufen, und nur, wenn kein
  // Test-Override übergeben wurde — dadurch braucht keine Testumgebung
  // einen generierten Prisma Client oder eine echte Datenbank. Jede
  // `new PrismaClubRepository(getPrisma())`-Stelle unten steht bewusst
  // hinter ihrem EIGENEN `??` (keine gemeinsam vorab konstruierte
  // Instanz) — sonst würde bereits das bloße Bauen der App getPrisma()
  // aufrufen, selbst wenn ein Test alle drei Stellen überschreibt.
  // Vor invitationsService/authService konstruiert — beide bekommen diese
  // Instanz als schlanken AuditLogWriter injiziert (docs/Plans/
  // vereinsverwaltung-phase3-plan.md, Abschnitt 2.4), analog dazu, wie
  // `mailer` oben bereits in beide injiziert wird. Kein zirkulärer Import:
  // das auditLog-Modul hängt selbst von keinem der beiden ab.
  const auditLogService =
    overrides.auditLogService ??
    createAuditLogService({
      entries: new PrismaAuditLogRepository(getPrisma()),
      users: new PrismaUserRepository(getPrisma()),
    });

  const invitationsService =
    overrides.invitationsService ??
    createInvitationsService({
      clubs: new PrismaClubRepository(getPrisma()),
      invitations: new PrismaInvitationRepository(getPrisma()),
      athletes: new PrismaAthleteRepository(getPrisma()),
      users: new PrismaUserRepository(getPrisma()),
      mailer,
      auditLog: auditLogService,
      frontendBaseUrl: env.FRONTEND_BASE_URL,
      clubInvitationTtlDays: CLUB_INVITATION_TTL_DAYS,
      memberInvitationTtlDays: MEMBER_INVITATION_TTL_DAYS,
    });

  // Zwei-Faktor-Anmeldung (Issue #97): gemeinsame Prüfinstanz für den
  // zweiten Anmeldeschritt (authService) und die Verwaltung (mfaService).
  const mfaUsers = new PrismaUserRepository(getPrisma());
  const mfaRecoveryCodes = new PrismaMfaRecoveryCodeRepository(getPrisma());
  // Abgeschaltete Pflicht in Produktion ist erlaubt (z. B. eine
  // Testinstanz), soll aber im Log auffallen.
  if (env.NODE_ENV === 'production' && !env.MFA_ENFORCE) {
    console.warn('[mfa] MFA_ENFORCE=false: die Zwei-Faktor-Anmeldung ist für niemanden Pflicht, auch nicht für Superadmins.');
  }
  const mfaVerifier = createMfaVerifier({
    users: mfaUsers,
    recoveryCodes: mfaRecoveryCodes,
    encryptionKey: resolveTotpEncryptionKey(env),
  });

  const authService =
    overrides.authService ??
    createAuthService({
      mfa: { verifier: mfaVerifier, challenges: new MfaChallengeStore(), enforce: env.MFA_ENFORCE },
      users: new PrismaUserRepository(getPrisma()),
      refreshTokens: new PrismaRefreshTokenRepository(getPrisma()),
      // Dieselbe invitationsService-Instanz wie oben (nicht ein zweites,
      // unabhängiges PrismaInvitationRepository) — acceptInvitation() nutzt
      // dadurch exakt deren findValidByToken()/markUsed() statt einer
      // zweiten, potenziell abweichenden Implementierung (siehe
      // AuthServiceDeps.invitations-Kommentar in auth.service.ts).
      invitations: invitationsService,
      profileGateway: new PrismaProfileDataGateway(getPrisma()),
      clubs: new PrismaClubRepository(getPrisma()),
      dataErasureRetentionDays: env.DATA_ERASURE_RETENTION_DAYS,
      operatorContactEmail: env.OPERATOR_CONTACT_EMAIL ?? null,
      auditLog: auditLogService,
      keyPair,
      // "Passwort vergessen" (Sicherheitsreview 2026-08, Befund M5) —
      // dieselbe mailer-Instanz wie invitationsService oben (nicht ein
      // zweiter resolveMailer()-Aufruf, der z. B. bei SmtpMailSender einen
      // zweiten, unnötigen Verbindungspool aufbauen würde).
      passwordResetTokens: new PrismaPasswordResetTokenRepository(getPrisma()),
      mailer,
      frontendBaseUrl: env.FRONTEND_BASE_URL,
      passwordResetTtlMinutes: PASSWORD_RESET_TTL_MINUTES,
      accessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
      refreshTtlDays: env.JWT_REFRESH_TTL_DAYS,
      // Phase 2, Abschnitt 4.2: Eltern-Kind-Erstverknüpfung bei
      // Einladungsannahme (siehe acceptInvitation()).
      parentLinks: new PrismaParentLinkRepository(getPrisma()),
    });

  const mfaService =
    overrides.mfaService ??
    createMfaService({
      users: mfaUsers,
      recoveryCodes: mfaRecoveryCodes,
      refreshTokens: new PrismaRefreshTokenRepository(getPrisma()),
      clubs: new PrismaClubRepository(getPrisma()),
      verifier: mfaVerifier,
      auditLog: auditLogService,
      mailer,
      issueSession: (userId) => authService.issueSessionFor(userId),
      enforce: env.MFA_ENFORCE,
      issuer: env.SMTP_FROM_NAME,
      keyPair,
    });

  const syncService =
    overrides.syncService ??
    createSyncService({ gateway: new PrismaSyncGateway(getPrisma()) });

  // EIN Modul-Resolver samt Cache für alle Routen, die gebuchte Module
  // prüfen (Sync, Qualifikationen, Kampfrichter) — siehe
  // plugins/clubModules.ts. `overrides.clubs` ersetzt die Datenquelle für
  // alle drei auf einmal.
  const clubModules = createClubModulesResolver(app, overrides.clubs ?? new PrismaClubRepository(getPrisma()));

  const qualificationsService =
    overrides.qualificationsService ??
    createQualificationsService({
      qualifications: new PrismaUserQualificationRepository(getPrisma()),
      reminderSettings: new PrismaQualificationReminderSettingRepository(getPrisma()),
      users: new PrismaUserRepository(getPrisma()),
      auditLog: auditLogService,
    });


  const clubLegalInfoService =
    overrides.clubLegalInfoService ??
    createClubLegalInfoService({
      legalInfo: new PrismaClubLegalInfoRepository(getPrisma()),
      auditLog: auditLogService,
    });

  const pushSubscriptions = overrides.pushSubscriptions ?? new PrismaPushSubscriptionRepository(getPrisma());
  const pusher = overrides.pusher ?? resolvePushSender(env);

  const refereesService =
    overrides.refereesService ??
    createRefereesService({
      assignments: new PrismaRefereeAssignmentRepository(getPrisma()),
      users: new PrismaUserRepository(getPrisma()),
      competitions: new PrismaCompetitionRepository(getPrisma()),
      auditLog: auditLogService,
      notify: createRefereeNotifier({ pusher, pushSubscriptions }),
      onNotifyError: (error) => app.log.warn({ err: error }, 'Push-Benachrichtigung zu Kampfrichtereinsatz fehlgeschlagen'),
    });

  const parentsService =
    overrides.parentsService ??
    createParentsService({
      parentLinks: new PrismaParentLinkRepository(getPrisma()),
      overview: new PrismaParentOverviewGateway(getPrisma()),
      calendar: new PrismaParentCalendarGateway(getPrisma()),
      users: new PrismaUserRepository(getPrisma()),
      athletes: new PrismaParentsAthleteLookup(getPrisma()),
      auditLog: auditLogService,
    });

  const jobsStatusService = createJobsStatusService({
    state: overrides.jobStates ?? new PrismaJobStateRepository(getPrisma()),
    schedulerEnabled: env.JOB_SCHEDULER_ENABLED,
  });

  await app.register(healthRoutes, { jobsStatusService });
  await app.register(jobsRoutes, { jobsStatusService });
  await app.register(authRoutes, { authService });
  await app.register(syncRoutes, {
    syncService,
    clubModules,
    // Phase 2, Abschnitt 2.4: Push-Auslöser für ein neues Announcement.
    announcementNotify: { pusher, pushSubscriptions, recipients: new PrismaAnnouncementRecipientsGateway(getPrisma()) },
  });
  await app.register(invitationsRoutes, { invitationsService });
  await app.register(qualificationsRoutes, { qualificationsService, clubModules });
  await app.register(refereesRoutes, { refereesService, clubModules });
  await app.register(auditLogRoutes, { auditLogService, clubModules });
  await app.register(clubLegalInfoRoutes, { clubLegalInfoService });
  await app.register(pushRoutes, { subscriptions: pushSubscriptions, vapidPublicKey: env.VAPID_PUBLIC_KEY ?? null });
  await app.register(parentsRoutes, { parentsService });
  await app.register(mfaRoutes, { mfaService });

  return app;
}
