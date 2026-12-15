// Bündelt die sicherheitsrelevanten Fastify-Plugins aus Abschnitt 9 des
// Backend-Entwicklungsplans (CORS, Security-Header, Rate-Limiting).
import type { FastifyInstance, FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { Env } from '../config/env.js';
import type { KeyPair } from '../auth/keys.js';
import { verifyAccessToken, InvalidAccessTokenError } from '../auth/tokens.js';

// Rate-Limits für angemeldeten Verkehr (NFR-SEC-006): je Person statt je IP,
// damit viele Konten hinter einer gemeinsamen Adresse (Vereinsheim-WLAN,
// Mobilfunk-NAT) sich kein Budget teilen und einen Erstabgleich ohne 429
// abschließen. Sync-Pull und -Push haben eigene Grenzen (sync.route.ts),
// alle übrigen Routen teilen sich DEFAULT_MAX_PER_MINUTE.
export const DEFAULT_MAX_PER_MINUTE = 100;
export const SYNC_PULL_MAX_PER_MINUTE = 600;
export const SYNC_PUSH_MAX_PER_MINUTE = 120;
// Obergrenze je IP für Anfragen mit gültigem Token, über alle Personen
// hinter dieser Adresse zusammen.
export const AUTHENTICATED_PER_IP_MAX_PER_MINUTE = 3000;
// Anfragen mit ungültigem oder abgelaufenem Token zählen je IP, mit derselben
// Grenze wie Anfragen ohne Anmeldung.
export const INVALID_TOKEN_PER_IP_MAX_PER_MINUTE = DEFAULT_MAX_PER_MINUTE;

// Schlüssel des Rate-Limit-Plugins: die Person, sobald die Route sie
// angemeldet hat, sonst die IP. request.user setzt app.authenticate; das
// Plugin hängt seinen preHandler hinter die route-eigenen preHandler, der
// Schlüssel entsteht also nach der Anmeldung. Routen ohne Anmeldung
// (/auth/*, Einladungsvorschau, /health) behalten damit ihr Limit je IP,
// auch wenn ein Client ein Token mitschickt.
export function userOrIpRateLimitKey(request: FastifyRequest): string {
  return request.user ? `user:${request.user.sub}` : request.ip;
}

// @fastify/cors behandelt einen einzelnen String als exakten
// Vergleichswert, nicht als Liste — CORS_ORIGIN muss daher bei mehreren,
// kommagetrennt eingetragenen Origins (z. B. Produktions- und
// Staging-Frontend desselben Vereins) in ein Array aufgeteilt werden.
// "*" ist ein Sonderfall und wird vor dem Aufteilen abgefangen: als rohe
// Zeichenkette an @fastify/cors weitergereicht aktiviert sie dessen
// eingebaute Wildcard-Behandlung (Access-Control-Allow-Origin: *); ein
// Array, das nur den String "*" enthält, würde @fastify/cors dagegen als
// (nie zutreffenden) exakten Origin-Vergleichswert behandeln, nicht als
// Wildcard.
export function parseCorsOrigin(raw: string): string | string[] {
  const trimmed = raw.trim();
  if (trimmed === '*') return '*';
  return trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

export async function registerSecurityPlugins(app: FastifyInstance, env: Env, keyPair: KeyPair) {
  await app.register(helmet, {
    // Explizite CSP statt Helmets Default-Policy: Diese API liefert
    // ausschließlich JSON aus — es gibt keinen legitimen Grund für
    // Skripte, Styles oder eingebettete Frames von irgendeiner Quelle,
    // auch nicht "self". Die Policy ist bewusst maximal restriktiv
    // (Default-Deny), nicht auf das Frontend zugeschnitten: apps/web wird
    // separat ausgeliefert (eigener Webserver/Hosting, siehe
    // docs/Plans/backend-plan.md) und bekommt seine eigene, für sein Markup
    // passende CSP von dort — nicht von dieser API. Diese Policy schützt
    // lediglich diese API-Antworten selbst (z. B. falls durch einen
    // Fehlerfall doch einmal HTML statt JSON ausgeliefert würde) als
    // zusätzliche Verteidigungsschicht.
    contentSecurityPolicy: {
      // useDefaults: false ist entscheidend — sonst mischt Helmet seine
      // eigenen Standard-Direktiven (u. a. "script-src-attr" und
      // "upgrade-insecure-requests") IMMER dazu, unabhängig davon, was
      // hier angegeben wird. Nur mit useDefaults: false gilt exakt die
      // unten definierte, vollständig explizite Policy.
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        scriptSrc: ["'none'"],
        styleSrc: ["'none'"],
        imgSrc: ["'none'"],
        connectSrc: ["'none'"],
        fontSrc: ["'none'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'none'"],
        baseUri: ["'none'"],
        // Erzwingt HTTPS für alle Subressourcen — nur in Produktion
        // gesetzt; die Direktive nimmt keine Werte (leeres Array =
        // "aktiviert"), in development/test wird der Schlüssel schlicht
        // weggelassen statt sie mit einem ungültigen Wert zu belegen.
        ...(env.NODE_ENV === 'production' ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    // Nur relevant, falls die API jemals in ein <iframe> eingebettet würde
    // — nicht vorgesehen, daher zusätzlich zu frame-ancestors auch per
    // X-Frame-Options abgesichert (Helmets Default "sameorigin" ist hier
    // sogar noch zu großzügig).
    frameguard: { action: 'deny' },
  });
  await app.register(cors, {
    origin: parseCorsOrigin(env.CORS_ORIGIN),
    credentials: true,
  });
  await app.register(rateLimit, {
    max: DEFAULT_MAX_PER_MINUTE,
    timeWindow: '1 minute',
    keyGenerator: userOrIpRateLimitKey,
    // Bewusst 'preHandler' statt des Standards 'onRequest': @fastify/
    // rate-limit hängt seinen Zähl-Hook an die HIER angegebene
    // Lifecycle-Stufe — global für alle Routen, pro Route nicht
    // überschreibbar (siehe @fastify/rate-limit-Doku, Abschnitt "hook").
    // Zum Zeitpunkt von 'onRequest' ist der Request-Body noch nicht
    // geparst; auth.route.ts' Login-`keyGenerator` (IP + E-Mail) braucht
    // ihn aber, um nach IP+E-Mail statt nur nach IP zu limitieren — sonst
    // sperrt sich ein Verein hinter NAT (Vereinsheim-WLAN o. Ä.) nach 5
    // Anmeldungen/Minute selbst aus, unabhängig davon, wie viele
    // unterschiedliche Konten dahinter stehen. 'preHandler' läuft nach der
    // Body-Parsing-Stufe; das Plugin hängt seinen Hook HINTER die
    // route-eigenen preHandler (z. B. app.authenticate) — Body und
    // request.user stehen dem keyGenerator damit zur Verfügung.
    hook: 'preHandler',
  });
  registerTokenIpLimits(app, keyPair);
}

// Zählt jede Anfrage mit Bearer-Token je IP, bevor Arbeit anfällt
// (onRequest, vor dem Body-Parsing):
// - gültiges Token: gemeinsame Obergrenze aller Personen hinter der IP;
// - ungültiges Token: eigenes Budget je IP. Ohne diese Zählung bliebe eine
//   solche Anfrage ganz ungezählt, weil app.authenticate sie mit 401
//   beendet, bevor der Hook des Rate-Limit-Plugins läuft.
// Anfragen ohne Token zählt weiterhin allein das Plugin je IP.
function registerTokenIpLimits(app: FastifyInstance, keyPair: KeyPair): void {
  const authenticatedCeiling = app.createRateLimit({
    max: AUTHENTICATED_PER_IP_MAX_PER_MINUTE,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.ip,
  });
  const invalidTokenLimit = app.createRateLimit({
    max: INVALID_TOKEN_PER_IP_MAX_PER_MINUTE,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.ip,
  });
  app.addHook('onRequest', async (request, reply) => {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) return;
    let valid = true;
    try {
      await verifyAccessToken(header.slice('Bearer '.length), keyPair);
    } catch (err) {
      if (!(err instanceof InvalidAccessTokenError)) throw err;
      valid = false;
    }
    const result = await (valid ? authenticatedCeiling : invalidTokenLimit)(request);
    if (result.isAllowed || !result.isExceeded) return;
    // Gleiche Form wie die 429-Antworten des Plugins selbst (ein Fehler mit
    // statusCode, von plugins/httpErrorHandler.ts in JSON übersetzt).
    reply.header('retry-after', result.ttlInSeconds);
    throw Object.assign(new Error(`Rate limit exceeded, retry in ${result.ttlInSeconds} seconds`), { statusCode: 429 });
  });
}
