'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');

let DatabaseSync;

try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (error) {
  console.error('Kweha precisa de Node.js 24 ou superior (módulo node:sqlite).');
  console.error(`Versão atual: ${process.version}`);
  console.error('Instala a versão indicada em .nvmrc ou em https://nodejs.org');
  process.exit(1);
}

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const DB_PATH = process.env.DB_PATH
  ? path.resolve(ROOT, process.env.DB_PATH)
  : path.join(DATA_DIR, 'stop.db');
const PORT = Number(process.env.PORT || 8000);
const HOST = process.env.HOST || '127.0.0.1';
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';
const SESSION_COOKIE = 'stop_session';
const OAUTH_STATE_COOKIE = 'stop_oauth_state';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 1024 * 1024;

const scryptAsync = promisify(crypto.scrypt);

const config = {
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || ''
  },
  mail: {
    webhookUrl: process.env.MAIL_WEBHOOK_URL || '',
    from: process.env.MAIL_FROM || 'Kweha <no-reply@kweha.local>'
  },
  // Nunca em produção: com os tokens de debug ligados, o servidor devolve
  // na resposta os tokens de verificação/recuperação de email — qualquer
  // pessoa poderia adivinhar/ativar contas. Só funciona fora do Render e
  // sem NODE_ENV=production.
  debugTokens:
    process.env.AUTH_DEBUG_TOKENS === '1' &&
    !process.env.RENDER &&
    process.env.NODE_ENV !== 'production'
};

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 50;

// Relay WebSocket alojado no próprio processo. Funciona atrás de proxies
// (Render, Cloudflare, Caddy, etc.) e não depende de WebRTC/TURN, pelo que a
// entrada nas salas deixa de falhar em redes restritivas.
const RELAY_PATH = '/ws/relay';
const RELAY_MAX_GUESTS = 9;
const RELAY_MAX_MESSAGE_BYTES = 64 * 1024;
const RELAY_HEARTBEAT_MS = 30000;
const RELAY_RECONNECT_GRACE_MS = 180000;
const RELAY_JOIN_WINDOW_MS = 60 * 1000;
const RELAY_JOIN_MAX_ATTEMPTS = 10;
const relayRooms = new Map();
const relayJoinAttempts = new Map();
let relayServer = null;

const GOOGLE_TOKEN_URL =
  process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL =
  process.env.GOOGLE_USERINFO_URL || 'https://www.googleapis.com/oauth2/v3/userinfo';

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = DELETE;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT,
    password_hash TEXT,
    provider TEXT NOT NULL DEFAULT 'local',
    provider_id TEXT,
    picture TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_provider_identity
    ON users(provider, provider_id)
    WHERE provider_id IS NOT NULL;

  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_local_email
    ON users(email)
    WHERE provider = 'local' AND email IS NOT NULL;

  CREATE INDEX IF NOT EXISTS idx_sessions_expires
    ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS game_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    client_id TEXT,
    mode TEXT NOT NULL DEFAULT 'computer',
    score INTEGER NOT NULL DEFAULT 0,
    won INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_game_history_user
    ON game_history(user_id, created_at DESC);
`);

db.exec(
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_game_history_client ON game_history(user_id, client_id) WHERE client_id IS NOT NULL'
);

/* --------------------------------------------------------
   Base segura para a loja (preparada para quando a loja chegar).
   Regras obrigatórias do servidor — nunca do navegador:
   - compras com quantidade inteira >= 1 (nunca 0 nem negativa);
   - pagamento pix só é confirmado pelo webhook do provedor;
   - cada cupom usa-se UMA vez por conta e até ao limite global;
   - premium só depois de um pagamento confirmado;
   - role nunca vem do pedido do cliente (admin só via ADMIN_EMAILS
     ou alteração direta na base de dados).
   -------------------------------------------------------- */
db.exec(`
  CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shop_items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price_coins INTEGER NOT NULL CHECK (price_coins >= 0),
    stock INTEGER,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS wallet (
    user_id INTEGER PRIMARY KEY,
    coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    item_id TEXT NOT NULL,
    qty INTEGER NOT NULL CHECK (qty >= 1),
    unit_price INTEGER NOT NULL,
    total INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('coins', 'premium')),
    amount INTEGER NOT NULL CHECK (amount >= 0),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled')),
    provider_ref TEXT,
    created_at INTEGER NOT NULL,
    confirmed_at INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS coupons (
    code TEXT PRIMARY KEY,
    bonus_coins INTEGER NOT NULL DEFAULT 0 CHECK (bonus_coins >= 0),
    max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
    used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    expires_at INTEGER,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS coupon_redemptions (
    code TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    used_at INTEGER NOT NULL,
    PRIMARY KEY (code, user_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

const userColumns = new Set(
  db.prepare('PRAGMA table_info(users)').all().map((column) => column.name)
);

[
  ['games_played', 'INTEGER NOT NULL DEFAULT 0'],
  ['games_won', 'INTEGER NOT NULL DEFAULT 0'],
  ['best_score', 'INTEGER NOT NULL DEFAULT 0'],
  ['email_verified', 'INTEGER NOT NULL DEFAULT 0'],
  ['reset_token_hash', 'TEXT'],
  ['reset_expires_at', 'INTEGER'],
  ['verify_token_hash', 'TEXT'],
  ['verify_expires_at', 'INTEGER'],
  // role tem de vir aqui por omissão: o registo nunca envia role, pelo que
  // ninguém se consegue promover a admin ao criar a conta.
  ['role', "TEXT NOT NULL DEFAULT 'user'"],
  ['premium_until', 'INTEGER NOT NULL DEFAULT 0']
].forEach(([column, definition]) => {
  if (!userColumns.has(column)) {
    db.exec(`ALTER TABLE users ADD COLUMN ${column} ${definition}`);
  }
});

db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

const BLOCKED_STATIC_PATHS = ['/data', '/server', '/.env', '/.git', '/node_modules', '/deploy'];
const BLOCKED_STATIC_FILES = [
  '/package.json',
  '/package-lock.json',
  '/render.yaml',
  '/README.md',
  '/DEPLOY.md',
  '/publicar.ps1',
  '/parar-publicar.ps1',
  '/publicar.bat',
  '/parar-publicar.bat',
  '/cloudflared.exe',
  '/.gitignore',
  '/.gitattributes',
  '/.nvmrc',
  '/.hintrc'
];
const PAGE_ROUTES = new Map([
  ['/', 'html/index.html'],
  ['/login', 'html/login.html'],
  ['/menu', 'html/main-menu.html'],
  ['/options', 'html/game-options.html'],
  ['/setup', 'html/player-setup.html'],
  ['/categories', 'html/category-select.html'],
  ['/game', 'html/game-screen.html'],
  ['/winner', 'html/winner-screen.html']
]);
const loginAttempts = new Map();

const PLACEHOLDER_VALUE = /^(?:\.{3,}|x{3,}|abc123|changeme|change-me|placeholder|example|exemplo|your[-_ ].*)$/i;

function hasCredential(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return false;
  if (trimmed.endsWith('...')) return false;
  return !PLACEHOLDER_VALUE.test(trimmed);
}

function googleSecretLooksLikeClientId() {
  const clientId = config.google.clientId.trim();
  const clientSecret = config.google.clientSecret.trim();
  return Boolean(
    clientId &&
      clientSecret &&
      (clientId === clientSecret || clientSecret.endsWith('.apps.googleusercontent.com'))
  );
}

function providerAvailable(provider) {
  return (
    provider === 'google' &&
    hasCredential(config.google.clientId) &&
    hasCredential(config.google.clientSecret) &&
    !googleSecretLooksLikeClientId()
  );
}

function firstHeaderValue(value) {
  return String(value || '').split(',')[0].trim();
}

function isSecureRequest(req) {
  const forwardedProto = firstHeaderValue(req.headers['x-forwarded-proto']).toLowerCase();
  if (forwardedProto === 'https') return true;
  if (forwardedProto === 'http') return false;
  return Boolean(req.socket && req.socket.encrypted);
}

function cookieSecure(req) {
  return isSecureRequest(req) || COOKIE_SECURE;
}

function getRequestOrigin(req) {
  const forwardedHost = firstHeaderValue(req.headers['x-forwarded-host']);
  const host = forwardedHost || req.headers.host || `localhost:${PORT}`;
  const forwardedProto = firstHeaderValue(req.headers['x-forwarded-proto']);
  const protocol = forwardedProto || (req.socket.encrypted ? 'https' : 'http');
  return `${protocol}://${host}`;
}

function isLoopbackHost(hostname) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost');
}

function configuredRedirectUri() {
  const configured = config.google.redirectUri;
  if (!configured) return null;
  try {
    return new URL(configured).toString();
  } catch (error) {
    return null;
  }
}

function getRedirectUri(req) {
  const configured = configuredRedirectUri();
  if (configured) return configured;

  // Render define RENDER_EXTERNAL_URL automaticamente. PUBLIC_URL permite
  // fixar o domínio em qualquer hosting (VPS, Railway, Fly.io, etc.).
  const publicUrl = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '';
  if (publicUrl) {
    try {
      return `${new URL(publicUrl).origin}/api/auth/google/callback`;
    } catch (error) {
      /* valor inválido: usa a origem do pedido abaixo */
    }
  }

  const origin = getRequestOrigin(req);
  let hostname;

  try {
    hostname = new URL(origin).hostname;
  } catch (error) {
    return '';
  }

  if (!isLoopbackHost(hostname)) return '';
  return `${origin}/api/auth/google/callback`;
}

// Em desenvolvimento, o utilizador pode abrir o jogo em localhost ou em
// 127.0.0.1. O cookie de state pertence ao host onde o login começou, por isso
// redirecionamos para a origem canónica registada no Google (loopback).
function canonicalRedirectOrigin(req) {
  const configured = configuredRedirectUri();
  if (!configured) return '';

  try {
    const expected = new URL(configured);
    const current = new URL(getRequestOrigin(req));

    if (expected.origin === current.origin) return '';
    if (!isLoopbackHost(expected.hostname) || !isLoopbackHost(current.hostname)) return '';
    return expected.origin;
  } catch (error) {
    return '';
  }
}

function sendJson(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  res.end(body);
}

function sendError(res, status, message, headers = {}) {
  sendJson(res, status, { error: message }, headers);
}

function redirect(res, location, headers = {}) {
  res.writeHead(302, {
    Location: location,
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end();
}

function serializeCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path || '/'}`);
  parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge == null ? SESSION_TTL_MS / 1000 : options.maxAge))}`);
  if (options.expires != null) {
    parts.push(`Expires=${new Date(options.expires).toUTCString()}`);
  }
  if (options.httpOnly !== false) parts.push('HttpOnly');
  parts.push(`SameSite=${options.sameSite || 'Lax'}`);
  if (options.secure == null ? COOKIE_SECURE : options.secure) parts.push('Secure');
  return parts.join('; ');
}

function clearCookie(name, cookiePath = '/', req) {
  return serializeCookie(name, '', {
    path: cookiePath,
    maxAge: 0,
    expires: 0,
    secure: req ? cookieSecure(req) : COOKIE_SECURE
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};

  header.split(';').forEach((part) => {
    const index = part.indexOf('=');
    if (index === -1) return;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) return;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch (error) {
      cookies[key] = value;
    }
  });

  return cookies;
}

/* --------------------------------------------------------
   Cadeia de navegação (anti-digitação-direta-de-URL)
   Cada ecrã exige que tenhas passado pelo anterior. O estado
   fica num cookie assinado com HMAC (segredo guardado na
   base de dados): sem a cadeia certa, digitar /game na barra
   de endereço redireciona para o início do fluxo.
   -------------------------------------------------------- */

const FLOW_COOKIE = 'stop_flow';
const FLOW_PAGE_STAGE = new Map([
  ['/', 1],
  ['/login', 2],
  ['/menu', 3],
  ['/options', 3],
  ['/setup', 4],
  ['/categories', 5],
  ['/game', 6],
  ['/winner', 7]
]);
const FLOW_MIN_STAGE = new Map([
  // /login fica de fora: os links de verificação e recuperação de
  // email abrem esta página diretamente e têm de funcionar sempre.
  // /menu entrega o estágio 3: o caminho Com PC vai do menu
  // direto para /categories e o convidado do multiplayer vai do
  // setup direto para /game — por isso /categories pede 3 e
  // /game pede 4 (o estágio dado por /setup), senão ambos eram
  // reenviados para /menu num loop.
  ['/menu', 1],
  ['/options', 3],
  ['/setup', 3],
  ['/categories', 3],
  ['/game', 4],
  ['/winner', 6]
]);

function getAppSecret(key) {
  const existing = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key);
  if (existing) return existing.value;

  const value = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?)').run(key, value);
  return value;
}

function signFlowStage(stage) {
  return crypto
    .createHmac('sha256', getAppSecret('flow_secret'))
    .update(String(stage))
    .digest('base64url');
}

function readFlowStage(req) {
  const raw = parseCookies(req)[FLOW_COOKIE];
  if (!raw) return 0;

  const separator = raw.indexOf('.');
  if (separator === -1) return 0;

  const stage = Number(raw.slice(0, separator));
  const signature = raw.slice(separator + 1);
  if (!Number.isInteger(stage) || stage < 0 || stage > 99) return 0;

  const expected = signFlowStage(stage);
  if (
    signature.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  ) {
    return 0;
  }

  return stage;
}

function flowCookieHeader(stage, req) {
  return serializeCookie(FLOW_COOKIE, `${stage}.${signFlowStage(stage)}`, {
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
    secure: cookieSecure(req)
  });
}

/* Navegação interna: o Referer é uma página deste jogo e o host é
   o mesmo deste pedido. Editar o endereço na barra não envia
   Referer — a proteção contra digitação direta mantém-se — mas as
   navegações normais do jogo passam sempre, mesmo quando o
   service worker serve a página da cache e o estágio do cookie não
   acompanhou: barrar aqui criava loops de "volta ao menu". */
function isInternalNavigation(req) {
  const raw = firstHeaderValue(req.headers.referer);
  if (!raw) return false;

  let referrer;
  try {
    referrer = new URL(raw);
  } catch (error) {
    return false;
  }

  const host = firstHeaderValue(req.headers.host);
  if (!host || referrer.host !== host) return false;

  return FLOW_PAGE_STAGE.has(referrer.pathname);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizeName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function publicUser(row) {
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email || '',
    picture: row.picture || '',
    provider: row.provider,
    emailVerified: Boolean(Number(row.email_verified)),
    gamesPlayed: Number(row.games_played) || 0,
    gamesWon: Number(row.games_won) || 0,
    bestScore: Number(row.best_score) || 0
  };
}

function randomToken() {
  return crypto.randomBytes(32).toString('hex');
}

function issueAccountToken(userId, kind) {
  const token = randomToken();
  const now = Date.now();
  const column = kind === 'reset' ? 'reset' : 'verify';
  const ttl = kind === 'reset' ? RESET_TOKEN_TTL_MS : VERIFY_TOKEN_TTL_MS;
  db.prepare(
    `UPDATE users SET ${column}_token_hash = ?, ${column}_expires_at = ? WHERE id = ?`
  ).run(hashToken(token), now + ttl, Number(userId));
  return token;
}

function clearAccountToken(userId, kind) {
  const column = kind === 'reset' ? 'reset' : 'verify';
  db.prepare(
    `UPDATE users SET ${column}_token_hash = NULL, ${column}_expires_at = NULL WHERE id = ?`
  ).run(Number(userId));
}

function findUserByToken(kind, token) {
  if (!token) return null;
  const column = kind === 'reset' ? 'reset' : 'verify';
  const row = db
    .prepare(
      `SELECT * FROM users WHERE ${column}_token_hash = ? AND ${column}_expires_at > ?`
    )
    .get(hashToken(token), Date.now());
  return row || null;
}

async function deliverMail(message) {
  const payload = {
    to: message.to,
    from: config.mail.from,
    subject: message.subject,
    text: message.text
  };

  if (config.mail.webhookUrl) {
    try {
      const response = await fetch(config.mail.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000)
      });
      if (response.ok) return true;
      console.error('Mail webhook respondeu', response.status);
    } catch (error) {
      console.error('Mail webhook falhou:', error && error.message ? error.message : error);
    }
  }

  console.log(`[Kweha mail] Para: ${message.to} | ${message.subject}\n${message.text}`);
  return false;
}

function baseUrlFor(req) {
  const publicUrl = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '';
  if (publicUrl) {
    try {
      return new URL(publicUrl).origin;
    } catch (error) {
      /* usa a origem do pedido */
    }
  }
  return getRequestOrigin(req);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('O pedido é demasiado grande.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      if (!body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(new Error('Os dados enviados não são válidos.'));
      }
    });

    req.on('error', reject);
  });
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64);
  return `scrypt$${salt}$${Buffer.from(derived).toString('hex')}`;
}

async function verifyPassword(password, stored) {
  try {
    const [algorithm, salt, hashHex] = String(stored || '').split('$');
    if (algorithm !== 'scrypt' || !salt || !hashHex) return false;
    const derived = await scryptAsync(password, salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    const actual = Buffer.from(derived);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch (error) {
    return false;
  }
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(hashToken(token), Number(userId), now, now + SESSION_TTL_MS);
  return token;
}

function sessionCookie(token, req) {
  return serializeCookie(SESSION_COOKIE, token, {
    maxAge: SESSION_TTL_MS / 1000,
    secure: req ? cookieSecure(req) : COOKIE_SECURE
  });
}

function getSessionUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      'SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'
    )
    .get(tokenHash);

  if (!row) return null;

  if (row.expires_at <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return row;
}

function destroySession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }
}

function clientAddress(req) {
  const forwarded = firstHeaderValue(req.headers['x-forwarded-for']);
  return forwarded || req.socket.remoteAddress || 'desconhecido';
}

function allowLoginAttempt(req) {
  const ip = clientAddress(req);
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const entry = loginAttempts.get(ip) || { count: 0, resetAt: now + windowMs };

  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }

  entry.count += 1;
  loginAttempts.set(ip, entry);
  return entry.count <= 30;
}

// Trinco por conta: mesmo mudando de IP, ninguém pode martelar a mesma
// conta para adivinhar a palavra-passe (força bruta / credential stuffing).
const accountLoginAttempts = new Map();
const ACCOUNT_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const ACCOUNT_LOGIN_MAX_ATTEMPTS = 5;

function allowAccountLogin(email) {
  const now = Date.now();
  const entry = accountLoginAttempts.get(email) || {
    count: 0,
    resetAt: now + ACCOUNT_LOGIN_WINDOW_MS
  };

  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + ACCOUNT_LOGIN_WINDOW_MS;
  }

  if (entry.count >= ACCOUNT_LOGIN_MAX_ATTEMPTS) return false;

  entry.count += 1;
  accountLoginAttempts.set(email, entry);
  return true;
}

function clearAccountLogin(email) {
  accountLoginAttempts.delete(email);
}

function upsertOAuthUser(provider, profile) {
  const providerId = String(profile.id || '');
  if (!providerId) throw new Error('O perfil não tem identificador.');

  const name = normalizeName(profile.name || profile.email || 'Jogador').slice(0, 40);
  const email = normalizeEmail(profile.email) || null;
  const picture = String(profile.picture || '').slice(0, 500);
  const existing = db
    .prepare('SELECT * FROM users WHERE provider = ? AND provider_id = ?')
    .get(provider, providerId);

  if (existing) {
    db.prepare('UPDATE users SET name = ?, email = ?, picture = ? WHERE id = ?').run(
      name,
      email,
      picture,
      Number(existing.id)
    );
    return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(existing.id));
  }

  const result = db
    .prepare(
      'INSERT INTO users (name, email, password_hash, provider, provider_id, picture, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?)'
    )
    .run(name, email, provider, providerId, picture, Date.now());

  return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
}

async function register(req, res) {
  if (!allowLoginAttempt(req)) {
    sendError(res, 429, 'Demasiadas tentativas. Tenta novamente mais tarde.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const name = normalizeName(body.name);
  const email = normalizeEmail(body.email);
  const password = String(body.password || '');

  if (name.length < 2 || name.length > 40) {
    sendError(res, 400, 'O nome deve ter entre 2 e 40 caracteres.');
    return;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    sendError(res, 400, 'Introduz um email válido.');
    return;
  }

  if (password.length < 6 || password.length > 200) {
    sendError(res, 400, 'A palavra-passe deve ter entre 6 e 200 caracteres.');
    return;
  }

  const existing = db
    .prepare("SELECT id FROM users WHERE provider = 'local' AND email = ?")
    .get(email);

  if (existing) {
    sendError(res, 409, 'Já existe uma conta com este email. Entra em vez de criar outra.');
    return;
  }

  const passwordHash = await hashPassword(password);
  let result;

  try {
    // O role NUNCA vem do pedido do cliente: a coluna usa por omissão
    // 'user'. Ninguém se torna admin no registo — admin só via
    // ADMIN_EMAILS ou alteração direta na base de dados.
    result = db
      .prepare(
        "INSERT INTO users (name, email, password_hash, provider, provider_id, picture, created_at) VALUES (?, ?, ?, 'local', NULL, NULL, ?)"
      )
      .run(name, email, passwordHash, Date.now());
  } catch (error) {
    sendError(res, 409, 'Não foi possível criar a conta. Tenta novamente.');
    return;
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
  const token = createSession(user.id);
  const verifyToken = issueAccountToken(user.id, 'verify');
  const verifyUrl = `${baseUrlFor(req)}/login?verify=${encodeURIComponent(verifyToken)}`;
  await deliverMail({
    to: email,
    subject: 'Confirma o teu email no Kweha',
    text: `Bem-vindo ao Kweha!\n\nConfirma o teu email aqui: ${verifyUrl}\n\nSe não criaste esta conta, ignora esta mensagem.`
  });

  const payload = { user: publicUser(user) };
  if (config.debugTokens) payload.verifyToken = verifyToken;

  sendJson(res, 201, payload, { 'Set-Cookie': sessionCookie(token, req) });
}

async function login(req, res) {
  if (!allowLoginAttempt(req)) {
    sendError(res, 429, 'Demasiadas tentativas. Tenta novamente mais tarde.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const email = normalizeEmail(body.email);
  const password = String(body.password || '');

  if (!email || !password) {
    sendError(res, 400, 'Preenche o email e a palavra-passe.');
    return;
  }

  if (!allowAccountLogin(email)) {
    sendError(
      res,
      429,
      'Demasiadas tentativas para esta conta. Espera 15 minutos antes de tentar de novo.'
    );
    return;
  }

  const user = db
    .prepare("SELECT * FROM users WHERE provider = 'local' AND email = ?")
    .get(email);

  if (!user || !(await verifyPassword(password, user.password_hash))) {
    sendError(res, 401, 'Email ou palavra-passe inválidos.');
    return;
  }

  clearAccountLogin(email);
  const token = createSession(user.id);
  sendJson(res, 200, { user: publicUser(user) }, { 'Set-Cookie': sessionCookie(token, req) });
}

async function updateProfile(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const name = normalizeName(body.name);
  if (name.length < 2 || name.length > 40) {
    sendError(res, 400, 'O nome deve ter entre 2 e 40 caracteres.');
    return;
  }

  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, Number(sessionUser.id));
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(sessionUser.id));
  sendJson(res, 200, { user: publicUser(user) });
}

async function recordGame(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const score = Math.round(Number(body.score));
  if (!Number.isFinite(score) || score < -100 || score > 10000) {
    sendError(res, 400, 'Pontuação inválida.');
    return;
  }

  // Nunca confiar cegamente no cliente: uma vitória tem de ter pontuação
  // não negativa e o modo tem de ser um dos suportados.
  const won = body.won === true && score >= 0 ? 1 : 0;
  const mode = ['computer', 'online'].includes(body.mode) ? body.mode : 'computer';
  const clientId = String(body.clientId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
  const bestScore = Math.max(0, score);

  if (clientId) {
    const duplicate = db
      .prepare('SELECT id FROM game_history WHERE user_id = ? AND client_id = ?')
      .get(Number(sessionUser.id), clientId);
    if (duplicate) {
      const current = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(Number(sessionUser.id));
      sendJson(res, 200, { user: publicUser(current), duplicate: true });
      return;
    }
  }

  db.prepare(
    'INSERT INTO game_history (user_id, client_id, mode, score, won, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(Number(sessionUser.id), clientId || null, mode, score, won, Date.now());

  db.prepare(
    'UPDATE users SET games_played = games_played + 1, games_won = games_won + ?, best_score = MAX(best_score, ?) WHERE id = ?'
  ).run(won, bestScore, Number(sessionUser.id));

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(sessionUser.id));
  sendJson(res, 200, { user: publicUser(user) });
}

function getHistory(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  const rows = db
    .prepare(
      'SELECT id, mode, score, won, created_at FROM game_history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?'
    )
    .all(Number(sessionUser.id), HISTORY_LIMIT);

  sendJson(res, 200, {
    history: rows.map((row) => ({
      id: Number(row.id),
      mode: row.mode,
      score: Number(row.score),
      won: Boolean(Number(row.won)),
      createdAt: Number(row.created_at)
    }))
  });
}

async function forgotPassword(req, res) {
  if (!allowLoginAttempt(req)) {
    sendError(res, 429, 'Demasiadas tentativas. Tenta novamente mais tarde.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const email = normalizeEmail(body.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    sendError(res, 400, 'Introduz um email válido.');
    return;
  }

  // Responde sempre da mesma forma para não revelar se o email existe.
  const user = db
    .prepare("SELECT * FROM users WHERE provider = 'local' AND email = ?")
    .get(email);

  let devToken = '';

  if (user) {
    const token = issueAccountToken(user.id, 'reset');
    const resetUrl = `${baseUrlFor(req)}/login?reset=${encodeURIComponent(token)}`;
    await deliverMail({
      to: email,
      subject: 'Recupera a tua palavra-passe do Kweha',
      text: `Recebemos um pedido para redefinir a palavra-passe.\n\nAbre este link (válido durante 1 hora): ${resetUrl}\n\nSe não foste tu, ignora esta mensagem.`
    });
    if (config.debugTokens) devToken = token;
  }

  sendJson(res, 200, { ok: true, devToken: devToken || undefined });
}

async function resetPassword(req, res) {
  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const token = String(body.token || '').trim();
  const password = String(body.password || '');

  if (password.length < 6 || password.length > 200) {
    sendError(res, 400, 'A palavra-passe deve ter entre 6 e 200 caracteres.');
    return;
  }

  const user = findUserByToken('reset', token);
  if (!user) {
    sendError(res, 400, 'O link de recuperação é inválido ou expirou.');
    return;
  }

  const passwordHash = await hashPassword(password);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
    passwordHash,
    Number(user.id)
  );
  clearAccountToken(user.id, 'reset');
  // Depois de mudar a palavra-passe, todas as sessões antigas caem.
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(Number(user.id));

  sendJson(res, 200, { ok: true });
}

async function verifyEmail(req, res) {
  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const user = findUserByToken('verify', String(body.token || '').trim());
  if (!user) {
    sendError(res, 400, 'O link de confirmação é inválido ou expirou.');
    return;
  }

  db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(Number(user.id));
  clearAccountToken(user.id, 'verify');
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(user.id));
  sendJson(res, 200, { user: publicUser(updated) });
}

async function resendVerification(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  if (Number(sessionUser.email_verified)) {
    sendJson(res, 200, { ok: true, alreadyVerified: true });
    return;
  }

  if (!sessionUser.email) {
    sendError(res, 400, 'A conta não tem email associado.');
    return;
  }

  const token = issueAccountToken(sessionUser.id, 'verify');
  const verifyUrl = `${baseUrlFor(req)}/login?verify=${encodeURIComponent(token)}`;
  await deliverMail({
    to: sessionUser.email,
    subject: 'Confirma o teu email no Kweha',
    text: `Confirma o teu email aqui: ${verifyUrl}`
  });

  const body = { ok: true };
  if (config.debugTokens) body.verifyToken = token;
  sendJson(res, 200, body);
}

async function changePassword(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  if (sessionUser.provider !== 'local') {
    sendError(res, 400, 'As contas Google não usam palavra-passe do Kweha.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const currentPassword = String(body.currentPassword || '');
  const newPassword = String(body.newPassword || '');

  if (!(await verifyPassword(currentPassword, sessionUser.password_hash))) {
    sendError(res, 401, 'A palavra-passe atual não está correta.');
    return;
  }

  if (newPassword.length < 6 || newPassword.length > 200) {
    sendError(res, 400, 'A nova palavra-passe deve ter entre 6 e 200 caracteres.');
    return;
  }

  const passwordHash = await hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
    passwordHash,
    Number(sessionUser.id)
  );

  // Mantém a sessão atual e termina as restantes.
  const currentToken = parseCookies(req)[SESSION_COOKIE];
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(
    Number(sessionUser.id),
    currentToken ? hashToken(currentToken) : ''
  );

  sendJson(res, 200, { ok: true });
}

async function changeEmail(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const email = normalizeEmail(body.email);
  const password = String(body.password || '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    sendError(res, 400, 'Introduz um email válido.');
    return;
  }

  if (sessionUser.provider === 'local') {
    if (!(await verifyPassword(password, sessionUser.password_hash))) {
      sendError(res, 401, 'A palavra-passe não está correta.');
      return;
    }
  }

  const existing = db
    .prepare("SELECT id FROM users WHERE provider = 'local' AND email = ? AND id != ?")
    .get(email, Number(sessionUser.id));
  if (existing) {
    sendError(res, 409, 'Já existe uma conta com este email.');
    return;
  }

  db.prepare('UPDATE users SET email = ?, email_verified = 0 WHERE id = ?').run(
    email,
    Number(sessionUser.id)
  );

  const verifyToken = issueAccountToken(sessionUser.id, 'verify');
  const verifyUrl = `${baseUrlFor(req)}/login?verify=${encodeURIComponent(verifyToken)}`;
  await deliverMail({
    to: email,
    subject: 'Confirma o teu novo email no Kweha',
    text: `Confirma o teu novo email aqui: ${verifyUrl}`
  });

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(sessionUser.id));
  const bodyOut = { user: publicUser(user) };
  if (config.debugTokens) bodyOut.verifyToken = verifyToken;
  sendJson(res, 200, bodyOut);
}

async function deleteAccount(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  if (sessionUser.provider === 'local') {
    if (!(await verifyPassword(String(body.password || ''), sessionUser.password_hash))) {
      sendError(res, 401, 'A palavra-passe não está correta.');
      return;
    }
  } else if (String(body.confirm || '').trim().toUpperCase() !== 'APAGAR') {
    sendError(res, 400, 'Escreve APAGAR para confirmar.');
    return;
  }

  db.prepare('DELETE FROM users WHERE id = ?').run(Number(sessionUser.id));
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie(SESSION_COOKIE, '/', req) });
}

function logoutAll(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(Number(sessionUser.id));
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie(SESSION_COOKIE, '/', req) });
}

function oauthStateCookie(state, req) {
  return serializeCookie(OAUTH_STATE_COOKIE, state, {
    path: '/api/auth',
    maxAge: OAUTH_STATE_TTL_MS / 1000,
    sameSite: 'Lax',
    secure: req ? cookieSecure(req) : COOKIE_SECURE
  });
}

function createOAuthState(provider) {
  return `${provider}.${crypto.randomBytes(24).toString('hex')}`;
}

function isExpectedState(state, expectedState, provider) {
  return Boolean(
    state &&
      expectedState &&
      state === expectedState &&
      state.startsWith(`${provider}.`)
  );
}

function startGoogleOAuth(req, res) {
  if (!providerAvailable('google')) {
    redirect(res, '/login?error=google_not_configured');
    return;
  }

  const canonical = canonicalRedirectOrigin(req);
  if (canonical) {
    redirect(res, `${canonical}/api/auth/google`);
    return;
  }

  const redirectUri = getRedirectUri(req);
  if (!redirectUri) {
    redirect(res, '/login?error=redirect_not_configured');
    return;
  }

  const state = createOAuthState('google');
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    access_type: 'online',
    prompt: 'select_account'
  });

  redirect(res, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, {
    'Set-Cookie': oauthStateCookie(state, req)
  });
}

async function handleGoogleCallback(req, res, url) {
  const clearState = clearCookie(OAUTH_STATE_COOKIE, '/api/auth', req);
  const oauthError = url.searchParams.get('error');

  if (oauthError) {
    const errorCode = oauthError === 'access_denied' ? 'google_denied' : 'oauth_failed';
    if (errorCode === 'oauth_failed') {
      console.error(
        'Google OAuth:',
        oauthError,
        url.searchParams.get('error_description') || ''
      );
    }
    redirect(res, `/login?error=${errorCode}`, { 'Set-Cookie': clearState });
    return;
  }

  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const expectedState = parseCookies(req)[OAUTH_STATE_COOKIE] || '';

  if (!isExpectedState(state, expectedState, 'google') || !code) {
    redirect(res, '/login?error=oauth_state', { 'Set-Cookie': clearState });
    return;
  }

  const redirectUri = getRedirectUri(req);
  if (!redirectUri) {
    redirect(res, '/login?error=redirect_not_configured', {
      'Set-Cookie': clearState
    });
    return;
  }

  try {
    const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json'
      },
      body: new URLSearchParams({
        code,
        client_id: config.google.clientId,
        client_secret: config.google.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      }),
      signal: AbortSignal.timeout(15000)
    });

    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.access_token) {
      console.error(
        'Google OAuth token:',
        tokenResponse.status,
        tokenData.error || '',
        tokenData.error_description || ''
      );
      throw new Error('Token Google inválido.');
    }

    const profileResponse = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(15000)
    });

    const profile = await profileResponse.json().catch(() => ({}));
    if (!profileResponse.ok || !profile.sub) {
      console.error('Google OAuth profile:', profileResponse.status, profile.error || '');
      throw new Error('Perfil Google indisponível.');
    }

    const user = upsertOAuthUser('google', {
      id: profile.sub,
      name: profile.name || profile.email || 'Jogador',
      email: profile.email || '',
      picture: profile.picture || ''
    });
    destroySession(req);
    const token = createSession(user.id);

    redirect(res, '/menu', {
      'Set-Cookie': [clearState, sessionCookie(token, req)]
    });
  } catch (error) {
    console.error('Google OAuth:', error);
    redirect(res, '/login?error=oauth_failed', { 'Set-Cookie': clearState });
  }
}

/* ============================================================
   Base segura da loja, pagamentos pix, cupons e premium
   Regras do servidor (o navegador nunca manda):
   - quantidade de compra: inteira, 1..10 (nunca 0 ou negativa);
   - pix: o cliente só cria um pagamento PENDING; só o webhook do
     provedor (com PAYMENT_WEBHOOK_SECRET) o confirma e credit a;
   - cupom: UMA vez por conta (PK code+user) e dentro do limite
     global, tudo numa transação atómica;
   - premium: só é ativado por um pagamento 'premium' confirmado;
   - admin: role por omissão 'user'; admin só via ADMIN_EMAILS.
   ============================================================ */

function ensureWallet(userId) {
  db.prepare('INSERT OR IGNORE INTO wallet (user_id, coins) VALUES (?, 0)').run(Number(userId));
}

function walletCoins(userId) {
  ensureWallet(userId);
  const row = db.prepare('SELECT coins FROM wallet WHERE user_id = ?').get(Number(userId));
  return Number(row ? row.coins : 0);
}

function isAdminUser(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;

  const emails = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  return emails.includes(String(user.email || '').toLowerCase());
}

async function listShopItems(req, res) {
  const items = db
    .prepare('SELECT id, name, price_coins, stock FROM shop_items WHERE active = 1 ORDER BY price_coins, id')
    .all();
  sendJson(res, 200, { items });
}

async function buyShopItem(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const itemId = String(body.itemId || '').slice(0, 64);
  const qty = Number(body.qty);

  // Regra "nunca menos de 1": quantidade tem de ser inteira e >= 1.
  if (!itemId || !Number.isInteger(qty) || qty < 1 || qty > 10) {
    sendError(res, 400, 'Quantidade inválida (mínimo 1, máximo 10).');
    return;
  }

  const item = db.prepare('SELECT * FROM shop_items WHERE id = ? AND active = 1').get(itemId);
  if (!item) {
    sendError(res, 404, 'Artigo não encontrado.');
    return;
  }

  const total = Number(item.price_coins) * qty;
  const now = Date.now();

  try {
    db.transaction(() => {
      if (item.stock !== null && item.stock !== undefined) {
        const stockUpdate = db
          .prepare('UPDATE shop_items SET stock = stock - ? WHERE id = ? AND active = 1 AND stock >= ?')
          .run(qty, itemId, qty);
        if (stockUpdate.changes !== 1) throw new Error('STOCK');
      }

      ensureWallet(sessionUser.id);
      const debit = db
        .prepare('UPDATE wallet SET coins = coins - ? WHERE user_id = ? AND coins >= ?')
        .run(total, Number(sessionUser.id), total);
      if (debit.changes !== 1) throw new Error('COINS');

      db.prepare(
        'INSERT INTO purchases (user_id, item_id, qty, unit_price, total, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(Number(sessionUser.id), itemId, qty, Number(item.price_coins), total, now);
    })();
  } catch (error) {
    if (error && error.message === 'STOCK') {
      sendError(res, 409, 'Sem stock suficiente.');
      return;
    }
    if (error && error.message === 'COINS') {
      sendError(res, 409, 'Moedas insuficientes.');
      return;
    }
    console.error(error);
    sendError(res, 500, 'Não foi possível concluir a compra.');
    return;
  }

  sendJson(res, 200, { ok: true, total, coins: walletCoins(sessionUser.id) });
}

async function createPixPayment(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const kind = body.kind === 'premium' ? 'premium' : 'coins';
  const amount = Math.round(Number(body.amount));

  // O valor é só registado aqui: quem o valida é o provedor, no webhook.
  if (!Number.isInteger(amount) || amount < 100 || amount > 1000000) {
    sendError(res, 400, 'Valor de pagamento inválido.');
    return;
  }

  const id = `pay_${crypto.randomBytes(8).toString('hex')}`;
  db.prepare(
    'INSERT INTO payments (id, user_id, kind, amount, status, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, Number(sessionUser.id), kind, amount, 'pending', Date.now());

  // O cliente recebe apenas o estado: nunca um botão de "confirmar".
  // Quando a loja tiver o provedor pix, o payload real do pagamento
  // é gerado aqui a partir do id (fluxo do provedor, servidor a servidor).
  sendJson(res, 201, { payment: { id, kind, amount, status: 'pending' } });
}

function safeEqualStrings(a, b) {
  const bufferA = Buffer.from(String(a || ''));
  const bufferB = Buffer.from(String(b || ''));
  if (bufferA.length !== bufferB.length || bufferA.length === 0) return false;
  return crypto.timingSafeEqual(bufferA, bufferB);
}

async function paymentWebhook(req, res) {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) {
    sendError(res, 503, 'Webhook de pagamentos não configurado.');
    return;
  }

  if (!safeEqualStrings(req.headers['x-payment-secret'], secret)) {
    sendError(res, 401, 'Assinatura inválida.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const paymentId = String(body.paymentId || '').slice(0, 64);
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  if (!payment) {
    sendError(res, 404, 'Pagamento não encontrado.');
    return;
  }

  if (payment.status === 'confirmed') {
    // Idempotente: repetir o webhook não volta a creditar.
    sendJson(res, 200, { ok: true, alreadyConfirmed: true });
    return;
  }

  const now = Date.now();

  try {
    db.transaction(() => {
      const update = db
        .prepare("UPDATE payments SET status = 'confirmed', confirmed_at = ? WHERE id = ? AND status = 'pending'")
        .run(now, paymentId);
      if (update.changes !== 1) throw new Error('CONFLICT');

      if (payment.kind === 'coins') {
        ensureWallet(payment.user_id);
        db.prepare('UPDATE wallet SET coins = coins + ? WHERE user_id = ?').run(
          Number(payment.amount),
          Number(payment.user_id)
        );
        return;
      }

      // Premium: soma 30 dias a partir do fim atual (nunca regredir).
      const PREMIUM_MS = 30 * 24 * 60 * 60 * 1000;
      db.prepare(
        'UPDATE users SET premium_until = MAX(COALESCE(premium_until, 0), ?) + ? WHERE id = ?'
      ).run(now, PREMIUM_MS, Number(payment.user_id));
    })();
  } catch (error) {
    if (error && error.message === 'CONFLICT') {
      sendJson(res, 200, { ok: true, alreadyConfirmed: true });
      return;
    }
    console.error(error);
    sendError(res, 500, 'Erro ao confirmar pagamento.');
    return;
  }

  sendJson(res, 200, { ok: true });
}

async function redeemCoupon(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const code = String(body.code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 32);

  if (!code) {
    sendError(res, 400, 'Cupom inválido.');
    return;
  }

  const coupon = db.prepare('SELECT * FROM coupons WHERE code = ?').get(code);
  if (!coupon || !Number(coupon.active)) {
    sendError(res, 404, 'Cupom inválido.');
    return;
  }

  const now = Date.now();
  if (coupon.expires_at && Number(coupon.expires_at) < now) {
    sendError(res, 410, 'Este cupom expirou.');
    return;
  }

  try {
    db.transaction(() => {
      // UMA vez por conta: a PK (code, user_id) garante que repetir dá erro.
      db.prepare('INSERT INTO coupon_redemptions (code, user_id, used_at) VALUES (?, ?, ?)').run(
        code,
        Number(sessionUser.id),
        now
      );

      // Limite global atómico: só incrementa se ainda há usos.
      const update = db
        .prepare('UPDATE coupons SET used_count = used_count + 1 WHERE code = ? AND used_count < max_uses AND active = 1')
        .run(code);
      if (update.changes !== 1) throw new Error('EXHAUSTED');

      ensureWallet(sessionUser.id);
      db.prepare('UPDATE wallet SET coins = coins + ? WHERE user_id = ?').run(
        Number(coupon.bonus_coins) || 0,
        Number(sessionUser.id)
      );
    })();
  } catch (error) {
    const message = error && error.message ? error.message : '';
    if (message.includes('UNIQUE')) {
      sendError(res, 409, 'Este cupom já foi usado nesta conta.');
      return;
    }
    if (message === 'EXHAUSTED') {
      sendError(res, 409, 'Este cupom já foi usado.');
      return;
    }
    console.error(error);
    sendError(res, 500, 'Não foi possível resgatar o cupom.');
    return;
  }

  sendJson(res, 200, { ok: true, coins: walletCoins(sessionUser.id) });
}

async function adminCreateShopItem(req, res) {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    sendError(res, 401, 'Não autenticado.');
    return;
  }

  if (!isAdminUser(sessionUser)) {
    sendError(res, 403, 'Acesso negado.');
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    sendError(res, 400, error.message);
    return;
  }

  const id = String(body.id || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 64);
  const name = String(body.name || '').trim().slice(0, 60);
  const priceCoins = Math.round(Number(body.priceCoins));
  const stock = body.stock === null || body.stock === undefined ? null : Math.round(Number(body.stock));

  if (!id || !name || !Number.isInteger(priceCoins) || priceCoins < 0) {
    sendError(res, 400, 'Dados do artigo inválidos.');
    return;
  }
  if (stock !== null && (!Number.isInteger(stock) || stock < 0)) {
    sendError(res, 400, 'Stock inválido.');
    return;
  }

  db.prepare(
    'INSERT INTO shop_items (id, name, price_coins, stock, active) VALUES (?, ?, ?, ?, 1) ON CONFLICT(id) DO UPDATE SET name = excluded.name, price_coins = excluded.price_coins, stock = excluded.stock, active = 1'
  ).run(id, name, priceCoins, stock);

  sendJson(res, 201, { ok: true, item: { id, name, price_coins: priceCoins, stock } });
}

async function handleAuth(req, res, url, pathname) {
  if (pathname === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      uptime: Math.round(process.uptime()),
      relay: Boolean(relayServer)
    });
    return;
  }

  if (pathname === '/api/auth/providers' && req.method === 'GET') {
    sendJson(res, 200, {
      google: providerAvailable('google')
    });
    return;
  }

  if (pathname === '/api/auth/me' && req.method === 'GET') {
    const user = getSessionUser(req);
    if (!user) {
      sendError(res, 401, 'Não autenticado.');
      return;
    }
    sendJson(res, 200, { user: publicUser(user) });
    return;
  }

  if (pathname === '/api/auth/register' && req.method === 'POST') {
    await register(req, res);
    return;
  }

  if (pathname === '/api/auth/login' && req.method === 'POST') {
    await login(req, res);
    return;
  }

  if (pathname === '/api/auth/profile' && req.method === 'POST') {
    await updateProfile(req, res);
    return;
  }

  if (pathname === '/api/auth/game' && req.method === 'POST') {
    await recordGame(req, res);
    return;
  }

  if (pathname === '/api/auth/history' && req.method === 'GET') {
    getHistory(req, res);
    return;
  }

  if (pathname === '/api/auth/forgot-password' && req.method === 'POST') {
    await forgotPassword(req, res);
    return;
  }

  if (pathname === '/api/auth/reset-password' && req.method === 'POST') {
    await resetPassword(req, res);
    return;
  }

  if (pathname === '/api/auth/verify-email' && req.method === 'POST') {
    await verifyEmail(req, res);
    return;
  }

  if (pathname === '/api/auth/resend-verification' && req.method === 'POST') {
    await resendVerification(req, res);
    return;
  }

  if (pathname === '/api/auth/password' && req.method === 'POST') {
    await changePassword(req, res);
    return;
  }

  if (pathname === '/api/auth/email' && req.method === 'POST') {
    await changeEmail(req, res);
    return;
  }

  if (pathname === '/api/auth/delete' && req.method === 'POST') {
    await deleteAccount(req, res);
    return;
  }

  if (pathname === '/api/auth/logout-all' && req.method === 'POST') {
    logoutAll(req, res);
    return;
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    destroySession(req);
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie(SESSION_COOKIE, '/', req) });
    return;
  }

  if (pathname === '/api/auth/google' && req.method === 'GET') {
    startGoogleOAuth(req, res);
    return;
  }

  if (pathname === '/api/auth/google/callback' && req.method === 'GET') {
    await handleGoogleCallback(req, res, url);
    return;
  }

  /* ---------- Loja / pagamentos / cupons (base segura) ---------- */

  if (pathname === '/api/shop/items' && req.method === 'GET') {
    await listShopItems(req, res);
    return;
  }

  if (pathname === '/api/shop/buy' && req.method === 'POST') {
    await buyShopItem(req, res);
    return;
  }

  if (pathname === '/api/payments/pix' && req.method === 'POST') {
    await createPixPayment(req, res);
    return;
  }

  if (pathname === '/api/payments/webhook' && req.method === 'POST') {
    await paymentWebhook(req, res);
    return;
  }

  if (pathname === '/api/coupons/redeem' && req.method === 'POST') {
    await redeemCoupon(req, res);
    return;
  }

  if (pathname === '/api/admin/shop-items' && req.method === 'POST') {
    await adminCreateShopItem(req, res);
    return;
  }

  sendError(res, 404, 'Endpoint não encontrado.');
}

function isBlockedStatic(pathname) {
  const normalized = pathname.toLowerCase();
  if (normalized === '/.env' || normalized.startsWith('/.env.')) return true;
  if (BLOCKED_STATIC_FILES.includes(normalized)) return true;
  return BLOCKED_STATIC_PATHS.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

function notFound(res) {
  res.writeHead(404, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end('Ficheiro não encontrado.');
}

async function serveStatic(req, res, pathname) {
  let relative;

  try {
    relative = decodeURIComponent(pathname);
  } catch (error) {
    notFound(res);
    return;
  }

  if (relative.includes('\0') || isBlockedStatic(relative)) {
    notFound(res);
    return;
  }

  if (relative === '/') relative = '/index.html';
  if (relative.endsWith('/')) relative += 'index.html';

  let filePath = path.resolve(ROOT, `.${relative}`);

  if (!filePath.startsWith(`${ROOT}${path.sep}`) && filePath !== ROOT) {
    notFound(res);
    return;
  }

  if (/(^|[\\/])\.env(\..*)?$/i.test(filePath) || /\.(db|sqlite|sqlite3)(-|$)/i.test(filePath)) {
    notFound(res);
    return;
  }

  let stat;

  try {
    stat = await fsp.stat(filePath);
  } catch (error) {
    notFound(res);
    return;
  }

  if (stat.isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    stat = await fsp.stat(filePath).catch(() => null);
    if (!stat) {
      notFound(res);
      return;
    }
  }

  const extension = path.extname(filePath).toLowerCase();
  const cacheControl = ['.html', '.js', '.mjs', '.css', '.webmanifest'].includes(extension)
    ? 'no-cache'
    : 'public, max-age=3600';
  const headers = {
    'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
    'Content-Length': stat.size,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), geolocation=()',
    'Cache-Control': cacheControl
  };

  res.writeHead(200, headers);

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      notFound(res);
      return;
    }
    res.end();
  });
  stream.pipe(res);
}

function relaySend(socket, payload) {
  if (!socket || socket.readyState !== 1) return;
  try {
    socket.send(JSON.stringify(payload));
  } catch (error) {
    /* a ligação foi fechada entretanto */
  }
}

function relayError(socket, code) {
  relaySend(socket, { t: 'error', code });
}

function normalizeRelayRoom(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5);
}

function sanitizeRelayName(value) {
  const name = String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
  return name || 'Jogador';
}

function sanitizeRelayToken(value) {
  return String(value || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
}

function relayGuestList(roomState) {
  return Array.from(roomState.guests.entries()).map(function ([id, guest]) {
    return {
      id: id,
      name: guest.name,
      online: Boolean(guest.socket && guest.socket.readyState === 1)
    };
  });
}

function clearRelayHostGrace(roomState) {
  if (!roomState || !roomState.hostGraceTimer) return;
  clearTimeout(roomState.hostGraceTimer);
  roomState.hostGraceTimer = null;
}

function scheduleRelayHostGrace(roomState) {
  clearRelayHostGrace(roomState);
  roomState.hostGraceTimer = setTimeout(function () {
    const current = relayRooms.get(roomState.code);
    if (!current || current.host) return;
    promoteRelayHost(current);
  }, RELAY_RECONNECT_GRACE_MS);
  if (typeof roomState.hostGraceTimer.unref === 'function') {
    roomState.hostGraceTimer.unref();
  }
}

function promoteRelayHost(roomState) {
  clearRelayHostGrace(roomState);

  const onlineGuests = [];

  roomState.guests.forEach(function (guest, id) {
    if (guest.socket && guest.socket.readyState === 1) {
      onlineGuests.push({ id: id, guest: guest });
    }
  });

  if (!onlineGuests.length) {
    relayRooms.delete(roomState.code);
    return;
  }

  const chosen = onlineGuests[Math.floor(Math.random() * onlineGuests.length)];
  const candidateId = chosen.id;
  const candidate = chosen.guest;

  roomState.guests.delete(candidateId);
  roomState.host = candidate.socket;
  roomState.hostName = candidate.name;
  roomState.hostToken = candidate.token || '';
  candidate.socket.meta = { role: 'host', room: roomState.code, id: 'host' };

  relaySend(candidate.socket, {
    t: 'promoted',
    room: roomState.code,
    hostName: candidate.name,
    guests: relayGuestList(roomState)
  });

  roomState.guests.forEach(function (guest) {
    if (guest.socket) {
      relaySend(guest.socket, { t: 'hostChanged', name: candidate.name });
    }
  });
}

function cleanupRelaySocket(socket) {
  const meta = socket.meta || {};
  if (!meta.role || !meta.room) return;

  socket.meta = { role: null, room: null, id: null };
  const roomState = relayRooms.get(meta.room);
  if (!roomState) return;

  if (meta.role === 'host' && roomState.host === socket) {
    roomState.host = null;
    roomState.guests.forEach(function (guest) {
      if (guest.socket) {
        relaySend(guest.socket, {
          t: 'hostOffline',
          grace: RELAY_RECONNECT_GRACE_MS
        });
      }
    });
    scheduleRelayHostGrace(roomState);
    return;
  }

  if (meta.role === 'guest' && roomState.guests.has(meta.id)) {
    const guest = roomState.guests.get(meta.id);
    if (guest.socket !== socket) return;
    guest.socket = null;
    if (roomState.host) {
      relaySend(roomState.host, {
        t: 'peerOffline',
        id: meta.id,
        name: guest.name,
        grace: RELAY_RECONNECT_GRACE_MS
      });
    }
  }
}

/* Limite por IP das tentativas de entrada nas salas: o código tem
   apenas 5 caracteres, sem isto alguém poderia forçar a entrada em
   salas alheias. Falhas contam; um acesso válido zera o contador.
   Ultrapassado o limite, o IP fica bloqueado para TODAS as salas
   (inclusive reais) durante a janela — senão o bloqueio não evitava
   varrer códigos um a um. As respostas são sempre 'not-found',
   sem revelar se a sala existe. */
function relayJoinGate(socket, found) {
  const ip = socket.relayIp || 'desconhecido';
  const now = Date.now();
  let entry = relayJoinAttempts.get(ip);

  if (entry && now > entry.resetAt) {
    relayJoinAttempts.delete(ip);
    entry = null;
  }

  if (!entry) {
    if (found) return true;
    entry = { count: 0, resetAt: now + RELAY_JOIN_WINDOW_MS };
    relayJoinAttempts.set(ip, entry);
  }

  if (entry.count > RELAY_JOIN_MAX_ATTEMPTS) return false;

  if (found) {
    relayJoinAttempts.delete(ip);
    return true;
  }

  entry.count += 1;
  return true;
}

function handleRelayMessage(socket, raw) {
  if (!raw || raw.length > RELAY_MAX_MESSAGE_BYTES) {
    relayError(socket, 'invalid');
    return;
  }

  let message;
  try {
    message = JSON.parse(raw.toString());
  } catch (error) {
    relayError(socket, 'invalid');
    return;
  }

  if (!message || typeof message.t !== 'string') {
    relayError(socket, 'invalid');
    return;
  }

  if (message.t === 'ping') {
    relaySend(socket, { t: 'pong' });
    return;
  }

  const meta = socket.meta || {};

  if (message.t === 'host') {
    if (meta.role) {
      relayError(socket, 'already-joined');
      return;
    }

    const room = normalizeRelayRoom(message.room);
    if (room.length !== 5) {
      relayError(socket, 'invalid');
      return;
    }

    const token = sanitizeRelayToken(message.token);
    const name = sanitizeRelayName(message.name);
    const existing = relayRooms.get(room);

    if (existing) {
      // Só quem criou a sala (e guarda o token) pode retomá-la. Sem token
      // válido, mesmo conhecendo o código, não se assume o papel de anfitrião.
      const tokenMatches = !existing.hostToken || existing.hostToken === token;

      if (!tokenMatches) {
        relayError(socket, 'room-exists');
        return;
      }

      // O mesmo anfitrião (mesmo token) pode retomar a sala mesmo que o
      // servidor ainda tenha o socket antigo pendurado. Isto acontece muito
      // no telemóvel quando a app passa para segundo plano e o sistema
      // operativo ainda não sinalizou o fecho da ligação antiga.
      if (existing.host && existing.host !== socket) {
        try {
          existing.host.close(4001, 'replaced');
        } catch (error) {
          /* ignorar */
        }
      }

      clearRelayHostGrace(existing);
      existing.host = socket;
      existing.hostName = name || existing.hostName;
      if (token) existing.hostToken = token;
      socket.meta = { role: 'host', room: room, id: 'host' };
      relaySend(socket, {
        t: 'hosted',
        room: room,
        resumed: true,
        guests: relayGuestList(existing)
      });
      existing.guests.forEach(function (guest) {
        if (guest.socket) relaySend(guest.socket, { t: 'hostOnline' });
      });
      return;
    }

    relayRooms.set(room, {
      code: room,
      host: socket,
      hostName: name,
      hostToken: token,
      guests: new Map(),
      hostGraceTimer: null
    });
    socket.meta = { role: 'host', room: room, id: 'host' };
    relaySend(socket, { t: 'hosted', room: room });
    return;
  }

  if (message.t === 'join') {
    if (meta.role) {
      relayError(socket, 'already-joined');
      return;
    }

    const room = normalizeRelayRoom(message.room);
    if (room.length !== 5) {
      relayError(socket, 'invalid');
      return;
    }

    const roomState = relayRooms.get(room);

    // Adivinhar o código: 10 falhas por minuto bloqueia o IP para
    // todas as salas até a janela reiniciar — e a resposta é sempre
    // 'not-found', sem revelar se a sala existe.
    if (!relayJoinGate(socket, Boolean(roomState)) || !roomState) {
      relayError(socket, 'not-found');
      return;
    }

    const token = sanitizeRelayToken(message.token);
    const name = sanitizeRelayName(message.name);
    let existingId = null;

    roomState.guests.forEach(function (guest, id) {
      if (existingId) return;
      if (token && guest.token && guest.token === token) existingId = id;
    });

    if (!existingId) {
      let nameMatchId = null;
      let nameMatches = 0;
      roomState.guests.forEach(function (guest, id) {
        if (guest.socket) return;
        if (guest.name.toLowerCase() === name.toLowerCase()) {
          nameMatchId = id;
          nameMatches += 1;
        }
      });
      if (nameMatches === 1) existingId = nameMatchId;
    }

    if (existingId) {
      const guest = roomState.guests.get(existingId);
      if (guest.socket && guest.socket !== socket) {
        try {
          guest.socket.close(4001, 'replaced');
        } catch (error) {
          /* ignorar */
        }
      }
      guest.socket = socket;
      guest.name = name || guest.name;
      if (token) guest.token = token;
      socket.meta = { role: 'guest', room: room, id: existingId };
      relaySend(socket, {
        t: 'joined',
        id: existingId,
        hostName: roomState.hostName,
        resumed: true,
        hostOnline: Boolean(roomState.host)
      });
      if (roomState.host) {
        relaySend(roomState.host, {
          t: 'peerOnline',
          id: existingId,
          name: guest.name
        });
      }
      return;
    }

    if (roomState.guests.size >= RELAY_MAX_GUESTS) {
      let evictId = null;
      roomState.guests.forEach(function (guest, id) {
        if (!evictId && !guest.socket) evictId = id;
      });

      if (!evictId) {
        relayError(socket, 'full');
        return;
      }

      roomState.guests.delete(evictId);
      if (roomState.host) {
        relaySend(roomState.host, {
          t: 'peerLeave',
          id: evictId,
          reason: 'replaced'
        });
      }
    }

    const id = `g-${crypto.randomBytes(6).toString('hex')}`;
    roomState.guests.set(id, {
      socket: socket,
      name: name,
      token: token
    });
    socket.meta = { role: 'guest', room: room, id: id };
    relaySend(socket, {
      t: 'joined',
      id: id,
      hostName: roomState.hostName,
      hostOnline: Boolean(roomState.host)
    });
    if (roomState.host) {
      relaySend(roomState.host, { t: 'peerJoin', id: id, name: name });
    }
    return;
  }

  if (message.t === 'msg') {
    const data = message.data;
    if (!data || typeof data !== 'object') {
      relayError(socket, 'invalid');
      return;
    }

    const roomState = relayRooms.get(meta.room);
    if (!roomState) {
      relayError(socket, 'not-found');
      return;
    }

    if (meta.role === 'host') {
      if (message.to) {
        const guest = roomState.guests.get(String(message.to));
        if (guest) relaySend(guest.socket, { t: 'msg', from: 'host', data: data });
        return;
      }

      roomState.guests.forEach(function (guest) {
        relaySend(guest.socket, { t: 'msg', from: 'host', data: data });
      });
      return;
    }

    if (meta.role === 'guest') {
      if (roomState.host) {
        relaySend(roomState.host, { t: 'msg', from: meta.id, data: data });
      }
      return;
    }
  }

  if (message.t === 'leave') {
    const roomState = relayRooms.get(meta.room);
    const wasHost = meta.role === 'host' && roomState && roomState.host === socket;
    cleanupRelaySocket(socket);

    if (wasHost && roomState) {
      promoteRelayHost(roomState);
    }

    try {
      socket.close(1000, 'leave');
    } catch (error) {
      /* ignorar */
    }
    return;
  }

  relayError(socket, 'invalid');
}

function setupRelayServer() {
  let WebSocketServer;

  try {
    ({ WebSocketServer } = require('ws'));
  } catch (error) {
    console.warn(
      'Relay online: módulo ws indisponível; o multiplayer usará PeerJS.',
      error && error.message ? error.message : error
    );
    return;
  }

  relayServer = new WebSocketServer({
    noServer: true,
    maxPayload: RELAY_MAX_MESSAGE_BYTES
  });

  relayServer.on('connection', function (socket, req) {
    // IP da ligação: usado para limitar tentativas de adivinhar o
    // código de entrada nas salas.
    socket.relayIp = req ? clientAddress(req) : 'desconhecido';
    socket.meta = { role: null, room: null, id: null };
    socket.isAlive = true;
    socket.on('pong', function () {
      socket.isAlive = true;
    });
    socket.on('message', function (raw) {
      handleRelayMessage(socket, raw);
    });
    socket.on('close', function () {
      cleanupRelaySocket(socket);
    });
    socket.on('error', function () {
      cleanupRelaySocket(socket);
    });
  });

  const heartbeat = setInterval(function () {
    relayServer.clients.forEach(function (socket) {
      if (socket.isAlive === false) {
        socket.terminate();
        return;
      }
      socket.isAlive = false;
      try {
        socket.ping();
      } catch (error) {
        /* ignorar */
      }
    });
  }, RELAY_HEARTBEAT_MS);

  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  relayServer.on('close', function () {
    clearInterval(heartbeat);
  });

  server.on('upgrade', function (req, socket, head) {
    let pathname;

    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch (error) {
      socket.destroy();
      return;
    }

    if (pathname !== RELAY_PATH || !relayServer) {
      socket.destroy();
      return;
    }

    // Impede que outras páginas abram ligações ao relay em nome do jogador.
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) {
          socket.destroy();
          return;
        }
      } catch (error) {
        socket.destroy();
        return;
      }
    }

    relayServer.handleUpgrade(req, socket, head, function (ws) {
      relayServer.emit('connection', ws, req);
    });
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (
      COOKIE_SECURE &&
      (req.method === 'GET' || req.method === 'HEAD') &&
      !pathname.startsWith('/api/') &&
      !isSecureRequest(req)
    ) {
      const host = firstHeaderValue(req.headers['x-forwarded-host']) || req.headers.host || '';
      if (host && !isLoopbackHost(host.split(':')[0])) {
        redirect(res, `https://${host}${req.url}`);
        return;
      }
    }

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      await handleAuth(req, res, url, pathname);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendError(res, 405, 'Método não permitido.');
      return;
    }

    const page = PAGE_ROUTES.get(pathname);
    if (page) {
      // Cadeia de navegação: a página só é servida se o jogador já
      // passou pelos ecrãs anteriores. Quen digitar /game (ou outro
      // URL) diretamente é reencaminhado para o fluxo normal.
      const stage = readFlowStage(req);
      const required = FLOW_MIN_STAGE.get(pathname);

      if (required !== undefined && stage < required && !isInternalNavigation(req)) {
        redirect(res, stage >= 1 ? '/menu' : '/');
        return;
      }

      const pageStage = FLOW_PAGE_STAGE.get(pathname);
      if (pageStage && pageStage > stage) {
        res.setHeader('Set-Cookie', flowCookieHeader(pageStage, req));
      }

      await serveStatic(req, res, `/${page}`);
      return;
    }

    if (pathname === '/index.html') {
      redirect(res, '/');
      return;
    }

    const lowerPath = pathname.toLowerCase();
    if (lowerPath === '/html' || lowerPath.startsWith('/html/')) {
      notFound(res);
      return;
    }

    await serveStatic(req, res, pathname);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) {
      if (req.url && req.url.startsWith('/api/')) {
        sendError(res, 500, 'Erro interno do servidor.');
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Erro interno do servidor.');
      }
    } else {
      res.end();
    }
  }
});

server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    console.error(
      `A porta ${PORT} já está em uso. Fecha a aplicação que a está a usar ou define outro PORT no .env.`
    );
    process.exit(1);
  }

  console.error(error);
  process.exit(1);
});

setupRelayServer();

server.listen(PORT, HOST, () => {
  const displayHost = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST;
  console.log(`Kweha disponível em http://${displayHost}:${PORT}`);
  console.log(`Base de dados: ${DB_PATH}`);
  console.log(
    `Relay online: ${relayServer ? 'WebSocket em /ws/relay' : 'indisponível (fallback PeerJS)'}`
  );
  console.log(
    `OAuth Google: ${providerAvailable('google') ? 'configurado' : 'desativado (falta GOOGLE_CLIENT_ID/SECRET válidos)'}`
  );
  if (googleSecretLooksLikeClientId()) {
    console.warn(
      'Google OAuth: GOOGLE_CLIENT_SECRET parece ser o Client ID. Cola o Client Secret (normalmente começa por GOCSPX-).'
    );
  }
  if (
    !providerAvailable('google') &&
    !fs.existsSync(path.join(ROOT, '.env'))
  ) {
    console.log('Login com Google inativo. Define as credenciais no .env para o ativar.');
  }
});

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch (error) {
      /* ignorar */
    }
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
