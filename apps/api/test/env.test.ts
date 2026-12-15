import { describe, it, expect } from 'vitest';
import { resolveTotpEncryptionKey } from '../src/auth/mfaKey.js';
import { loadEnv } from '../src/config/env.js';

const validEnv = {
  NODE_ENV: 'test',
  PORT: '4000',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/lane1',
  CORS_ORIGIN: 'https://training.example.org',
};

describe('loadEnv', () => {
  it('lädt eine vollständige, gültige Konfiguration', () => {
    const env = loadEnv(validEnv);
    expect(env.PORT).toBe(4000);
    expect(env.DATABASE_URL).toBe(validEnv.DATABASE_URL);
  });

  it('wirft einen Fehler, wenn DATABASE_URL fehlt', () => {
    const { DATABASE_URL: _unused, ...rest } = validEnv;
    expect(() => loadEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it('wandelt PORT als String korrekt in eine Zahl um', () => {
    const env = loadEnv({ ...validEnv, PORT: '8080' });
    expect(env.PORT).toBe(8080);
    expect(typeof env.PORT).toBe('number');
  });

  it('nutzt Standardwerte für optionale Felder (PORT, JWT-TTLs)', () => {
    const { PORT: _unused, ...rest } = validEnv;
    const env = loadEnv(rest);
    expect(env.PORT).toBe(3000);
    expect(env.JWT_ACCESS_TTL_SECONDS).toBe(900);
    expect(env.JWT_REFRESH_TTL_DAYS).toBe(30);
  });

  it('nutzt Standardwerte für die Sync-Bookkeeping-Aufbewahrungsfristen', () => {
    const env = loadEnv(validEnv);
    expect(env.SYNC_EVENT_RETENTION_DAYS).toBe(90);
    expect(env.SYNC_TOMBSTONE_RETENTION_DAYS).toBe(180);
  });

  // TC-111, AC-IU-118-4 (OQ-014): höchstens 180 Tage, kürzer konfigurierbar.
  it('nutzt 180 Tage als Aufbewahrungsgrenze, akzeptiert kürzere Werte und lehnt längere ab', () => {
    expect(loadEnv(validEnv).DATA_RETENTION_DAYS).toBe(180);
    expect(loadEnv({ ...validEnv, DATA_RETENTION_DAYS: '90' }).DATA_RETENTION_DAYS).toBe(90);
    expect(() => loadEnv({ ...validEnv, DATA_RETENTION_DAYS: '181' })).toThrow(/DATA_RETENTION_DAYS/);
  });

  it('lehnt einen ungültigen NODE_ENV-Wert ab', () => {
    expect(() => loadEnv({ ...validEnv, NODE_ENV: 'sandbox' })).toThrow();
  });

  it('lehnt CORS_ORIGIN="*" in Produktion ab (Sicherheitshärtung, Patch #5)', () => {
    expect(() =>
      loadEnv({
        ...validEnv,
        NODE_ENV: 'production',
        CORS_ORIGIN: '*',
        JWT_PRIVATE_KEY: 'dummy-private-key',
        JWT_PUBLIC_KEY: 'dummy-public-key',
      }),
    ).toThrow(/CORS_ORIGIN/);
  });

  it('akzeptiert CORS_ORIGIN="*" AUSSERHALB von Produktion (z. B. lokale Entwicklung)', () => {
    const env = loadEnv({ ...validEnv, NODE_ENV: 'development', CORS_ORIGIN: '*' });
    expect(env.CORS_ORIGIN).toBe('*');
  });

  it('akzeptiert eine konkrete Origin in Produktion', () => {
    const env = loadEnv({
      ...validEnv,
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://app.lane1.example.org',
      JWT_PRIVATE_KEY: 'dummy-private-key',
      JWT_PUBLIC_KEY: 'dummy-public-key',
      TRUSTED_PROXY_IPS: '127.0.0.1',
      // Pflicht in Produktion, solange MFA_ENFORCE aktiv ist.
      TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    });
    expect(env.CORS_ORIGIN).toBe('https://app.lane1.example.org');
  });

  // Regressionstests für Sicherheitsreview 2026-08-28, Befund H2,
  // Empfehlung 3: JWT_PRIVATE_KEY_FILE/JWT_PUBLIC_KEY_FILE als zweite,
  // gleichwertige Form neben dem bisherigen Inline-PEM.
  describe('JWT_PRIVATE_KEY / JWT_PUBLIC_KEY (Inline- vs. Datei-Form)', () => {
    it('lehnt ein fehlendes Schlüsselpaar (keine Form gesetzt) in Produktion ab', () => {
      expect(() =>
        loadEnv({
          ...validEnv,
          NODE_ENV: 'production',
          TRUSTED_PROXY_IPS: '127.0.0.1',
          // Pflicht in Produktion, solange MFA_ENFORCE aktiv ist.
          TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
        }),
      ).toThrow(/JWT_PRIVATE_KEY/);
    });

    it('akzeptiert die Datei-Form (JWT_PRIVATE_KEY_FILE/JWT_PUBLIC_KEY_FILE) in Produktion', () => {
      const env = loadEnv({
        ...validEnv,
        NODE_ENV: 'production',
        TRUSTED_PROXY_IPS: '127.0.0.1',
        // Pflicht in Produktion, solange MFA_ENFORCE aktiv ist.
        TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
        JWT_PRIVATE_KEY_FILE: '/etc/lane1/jwt_private.pem',
        JWT_PUBLIC_KEY_FILE: '/etc/lane1/jwt_public.pem',
      });
      expect(env.JWT_PRIVATE_KEY_FILE).toBe('/etc/lane1/jwt_private.pem');
      expect(env.JWT_PUBLIC_KEY_FILE).toBe('/etc/lane1/jwt_public.pem');
    });

    it('akzeptiert gemischte Formen — privat per Datei, öffentlich inline (unabhängige Prüfung je Schlüssel)', () => {
      const env = loadEnv({
        ...validEnv,
        NODE_ENV: 'production',
        TRUSTED_PROXY_IPS: '127.0.0.1',
        // Pflicht in Produktion, solange MFA_ENFORCE aktiv ist.
        TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
        JWT_PRIVATE_KEY_FILE: '/etc/lane1/jwt_private.pem',
        JWT_PUBLIC_KEY: 'dummy-public-key',
      });
      expect(env.JWT_PRIVATE_KEY_FILE).toBe('/etc/lane1/jwt_private.pem');
      expect(env.JWT_PUBLIC_KEY).toBe('dummy-public-key');
    });

    it('lehnt JWT_PRIVATE_KEY und JWT_PRIVATE_KEY_FILE gleichzeitig gesetzt ab (uneindeutig)', () => {
      expect(() =>
        loadEnv({
          ...validEnv,
          NODE_ENV: 'production',
          TRUSTED_PROXY_IPS: '127.0.0.1',
          // Pflicht in Produktion, solange MFA_ENFORCE aktiv ist.
          TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
          JWT_PRIVATE_KEY: 'dummy-private-key',
          JWT_PRIVATE_KEY_FILE: '/etc/lane1/jwt_private.pem',
          JWT_PUBLIC_KEY: 'dummy-public-key',
        }),
      ).toThrow(/JWT_PRIVATE_KEY_FILE/);
    });

    it('lehnt JWT_PUBLIC_KEY und JWT_PUBLIC_KEY_FILE gleichzeitig gesetzt ab (uneindeutig) — auch außerhalb von Produktion', () => {
      expect(() =>
        loadEnv({
          ...validEnv,
          JWT_PUBLIC_KEY: 'dummy-public-key',
          JWT_PUBLIC_KEY_FILE: '/etc/lane1/jwt_public.pem',
        }),
      ).toThrow(/JWT_PUBLIC_KEY_FILE/);
    });
  });

  // Regressionstests für Sicherheitsreview 2026-08-27, Befund H1: ein
  // fehlender TRUSTED_PROXY_IPS-Wert in Produktion reproduzierte zuvor
  // stillschweigend entweder Befund H1 (fiele man auf "trustProxy: true"
  // zurück) oder den ursprünglichen Befund H2 (Rate-Limits kollabieren
  // wieder) — beide Defaults sind sicherheitsrelevant falsch, daher ein
  // Abbruch analog zum JWT-Schlüsselpaar oben.
  describe('TRUSTED_PROXY_IPS', () => {
    it('ist standardmäßig leer (kein Proxy vertrauenswürdig) — korrekt außerhalb von Produktion', () => {
      const env = loadEnv(validEnv);
      expect(env.TRUSTED_PROXY_IPS).toBe('');
    });

    it('lehnt einen fehlenden Wert in Produktion ab', () => {
      expect(() =>
        loadEnv({
          ...validEnv,
          NODE_ENV: 'production',
          JWT_PRIVATE_KEY: 'dummy-private-key',
          JWT_PUBLIC_KEY: 'dummy-public-key',
        }),
      ).toThrow(/TRUSTED_PROXY_IPS/);
    });

    it('akzeptiert einen gesetzten Wert in Produktion', () => {
      const env = loadEnv({
        ...validEnv,
        NODE_ENV: 'production',
        JWT_PRIVATE_KEY: 'dummy-private-key',
        JWT_PUBLIC_KEY: 'dummy-public-key',
        TRUSTED_PROXY_IPS: '127.0.0.1',
        // Pflicht in Produktion, solange MFA_ENFORCE aktiv ist.
        TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      });
      expect(env.TRUSTED_PROXY_IPS).toBe('127.0.0.1');
    });
  });

  // Regressionstest für Sicherheitsreview 2026-08-27, Befund N7: HOST war
  // zuvor fest auf "0.0.0.0" verdrahtet in src/index.ts, unabhängig vom
  // tatsächlichen Deployment.
  describe('HOST', () => {
    it('ist standardmäßig "127.0.0.1" (kein Bind auf allen Interfaces)', () => {
      const env = loadEnv(validEnv);
      expect(env.HOST).toBe('127.0.0.1');
    });

    it('ist überschreibbar (z. B. "0.0.0.0" im Container-Betrieb)', () => {
      const env = loadEnv({ ...validEnv, HOST: '0.0.0.0' });
      expect(env.HOST).toBe('0.0.0.0');
    });
  });

  // Regressionstest für die Code-Review-Korrektur: z.coerce.boolean()
  // wandelte JEDEN nichtleeren String in `true` um — auch den Text
  // "false" (Boolean("false") === true in JS). Betraf konkret genau den
  // in .env.example dokumentierten Fall: SMTP_SECURE explizit auf "false"
  // gesetzt (korrekt für Port 587/STARTTLS) wurde fälschlich als `true`
  // interpretiert.
  describe('SMTP_SECURE', () => {
    it('ist standardmäßig false, wenn die Variable komplett fehlt', () => {
      const env = loadEnv(validEnv);
      expect(env.SMTP_SECURE).toBe(false);
    });

    it('interpretiert den String "false" korrekt als false (vormals fälschlich true)', () => {
      const env = loadEnv({ ...validEnv, SMTP_SECURE: 'false' });
      expect(env.SMTP_SECURE).toBe(false);
    });

    it('interpretiert den String "true" korrekt als true', () => {
      const env = loadEnv({ ...validEnv, SMTP_SECURE: 'true' });
      expect(env.SMTP_SECURE).toBe(true);
    });

    it('lehnt einen nicht erkannten Wert ab, statt ihn stillschweigend als true zu interpretieren', () => {
      expect(() => loadEnv({ ...validEnv, SMTP_SECURE: 'yes' })).toThrow(/SMTP_SECURE/);
    });
  });
});

// Issue #97: Zwei-Faktor-Anmeldung.
describe('loadEnv — MFA_ENFORCE / TOTP_ENCRYPTION_KEY', () => {
  it('schreibt TOTP standardmäßig vor und akzeptiert nur true/false', () => {
    expect(loadEnv({ ...validEnv }).MFA_ENFORCE).toBe(true);
    expect(loadEnv({ ...validEnv, MFA_ENFORCE: 'false' }).MFA_ENFORCE).toBe(false);
    expect(() => loadEnv({ ...validEnv, MFA_ENFORCE: 'nein' })).toThrow();
  });

  it('lehnt einen TOTP_ENCRYPTION_KEY ab, der nicht 32 Byte lang ist', () => {
    expect(() => loadEnv({ ...validEnv, TOTP_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') })).toThrow(/TOTP_ENCRYPTION_KEY/);
    expect(loadEnv({ ...validEnv, TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') }).TOTP_ENCRYPTION_KEY).toBeTruthy();
  });
});

describe('resolveTotpEncryptionKey()', () => {
  it('liefert in Produktion ohne Schlüssel null, sonst einen 32-Byte-Schlüssel', () => {
    expect(resolveTotpEncryptionKey({ NODE_ENV: 'production', TOTP_ENCRYPTION_KEY: undefined })).toBeNull();
    expect(resolveTotpEncryptionKey({ NODE_ENV: 'test', TOTP_ENCRYPTION_KEY: undefined })).toHaveLength(32);
    const key = Buffer.alloc(32, 7);
    expect(resolveTotpEncryptionKey({ NODE_ENV: 'production', TOTP_ENCRYPTION_KEY: key.toString('base64') })).toEqual(key);
  });
});

// Plan PR 3: mit Pflicht, aber ohne Schlüssel wären alle Superadmins
// ausgesperrt — der Start scheitert stattdessen.
describe('loadEnv — MFA_ENFORCE ohne TOTP_ENCRYPTION_KEY in Produktion', () => {
  const prodEnv = {
    ...validEnv,
    NODE_ENV: 'production',
    JWT_PRIVATE_KEY: 'dummy-private-key',
    JWT_PUBLIC_KEY: 'dummy-public-key',
    TRUSTED_PROXY_IPS: '127.0.0.1',
  };

  it('bricht ab, solange die Pflicht aktiv ist', () => {
    expect(() => loadEnv(prodEnv)).toThrow(/TOTP_ENCRYPTION_KEY fehlt/);
  });

  it('startet mit MFA_ENFORCE=false auch ohne Schlüssel', () => {
    expect(loadEnv({ ...prodEnv, MFA_ENFORCE: 'false' }).MFA_ENFORCE).toBe(false);
  });

  it('verlangt den Schlüssel außerhalb von Produktion nicht', () => {
    expect(loadEnv({ ...validEnv, NODE_ENV: 'development' }).MFA_ENFORCE).toBe(true);
  });
});

describe('JOB_SCHEDULER_*', () => {
  it('Scheduler ist standardmäßig eingeschaltet, Takt 300 Sekunden', () => {
    const env = loadEnv(validEnv);
    expect(env.JOB_SCHEDULER_ENABLED).toBe(true);
    expect(env.JOB_SCHEDULER_TICK_SECONDS).toBe(300);
  });

  it('lässt sich mit "false" abschalten', () => {
    expect(loadEnv({ ...validEnv, JOB_SCHEDULER_ENABLED: 'false' }).JOB_SCHEDULER_ENABLED).toBe(false);
  });

  it('lehnt Tippfehler und zu kurze Takte beim Start ab', () => {
    expect(() => loadEnv({ ...validEnv, JOB_SCHEDULER_ENABLED: 'nein' })).toThrow(/JOB_SCHEDULER_ENABLED/);
    expect(() => loadEnv({ ...validEnv, JOB_SCHEDULER_TICK_SECONDS: '1' })).toThrow(/JOB_SCHEDULER_TICK_SECONDS/);
  });
});
