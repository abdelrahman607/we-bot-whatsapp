require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { SessionManager } = require('./src/sessions');
const store = require('./src/store');
const QRCode = require('qrcode');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

const manager = new SessionManager();
manager.restoreAll(); // re-connect sessions saved before restart

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '*')
    .split(',')
    .map((o) => o.trim());

// CORS for all /api routes (dashboard can be hosted on another domain)
app.use('/api', (req, res, next) => {
    const origin = req.get('Origin');
    if (origin && (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin))) {
        res.set('Access-Control-Allow-Origin', origin);
        res.set('Vary', 'Origin');
    }
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
    res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
});

function safeEqual(a, b) {
    const ba = Buffer.from(String(a ?? ''));
    const bb = Buffer.from(String(b ?? ''));
    return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

function setUserCookie(res, userId) {
    res.cookie(COOKIE_NAME, makeUserCookie(userId), {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: COOKIE_TTL,
    });
}

// ---------- User auth (signed cookie - survives restarts) ----------
const COOKIE_NAME = 'wa_user';
const COOKIE_TTL = 30 * 24 * 60 * 60 * 1000;

// Persistent secret so logins survive restarts
const SECRET_FILE = path.join(__dirname, 'data', 'secret.key');
let AUTH_SECRET = process.env.AUTH_SECRET;
if (!AUTH_SECRET) {
    try {
        AUTH_SECRET = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    } catch {}
    if (!AUTH_SECRET) {
        AUTH_SECRET = crypto.randomBytes(32).toString('hex');
        fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
        fs.writeFileSync(SECRET_FILE, AUTH_SECRET);
    }
}

function sign(value) {
    return crypto.createHmac('sha256', AUTH_SECRET).update(value).digest('hex');
}

function makeUserCookie(userId) {
    const exp = Date.now() + COOKIE_TTL;
    return `${userId}.${exp}.${sign(`${userId}.${exp}`)}`;
}

function readUserToken(raw) {
    if (!raw) return null;
    const [uid, exp, sig] = String(raw).split('.');
    if (!uid || !exp || !sig) return null;
    if (Date.now() > Number(exp)) return null;
    const expected = sign(`${uid}.${exp}`);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return Number(uid);
}

function readUserCookie(req) {
    return readUserToken(req.cookies?.[COOKIE_NAME]);
}

app.post('/api/register', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
        return res.status(400).json({ error: 'username: 3-20 letters/numbers/underscore' });
    }
    if (password.length < 6) {
        return res.status(400).json({ error: 'password must be at least 6 characters' });
    }
    if (store.findUserByUsername(username)) {
        return res.status(409).json({ error: 'username already taken' });
    }
    const user = store.createUser(username, password);
    setUserCookie(res, user.id);
    res.json({ ok: true, user: store.publicUser(user), token: makeUserCookie(user.id) });
});

app.post('/api/login', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const user = store.findUserByUsername(username);
    if (!user || !store.verifyPassword(user, password)) {
        return res.status(401).json({ error: 'wrong username or password' });
    }
    setUserCookie(res, user.id);
    res.json({ ok: true, user: store.publicUser(user), token: makeUserCookie(user.id) });
});

app.post('/api/logout', (req, res) => {
    res.clearCookie(COOKIE_NAME);
    res.json({ ok: true });
});

app.use('/api', (req, res, next) => {
    if (['/login', '/register', '/logout'].includes(req.path) || req.path.startsWith('/v1')) {
        return next();
    }
    // Bearer token first (for dashboard hosted on another domain), then cookie
    const auth = req.get('Authorization') || '';
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    const userId = (bearer && readUserToken(bearer)) || readUserCookie(req);
    const user = userId && store.findUserById(userId);
    if (!user) return res.status(401).json({ error: 'unauthorized' });
    req.user = user;
    next();
});

app.get('/api/me', (req, res) => {
    res.json({ user: store.publicUser(req.user) });
});

// wa.me "Click to Chat" QR generator
app.get('/api/wa-qr', async (req, res) => {
    try {
        const phone = String(req.query.phone || '').replace(/\D/g, '');
        const text = String(req.query.text || '');
        if (!phone || phone.length < 8) {
            return res.status(400).json({ error: 'valid phone number required (with country code)' });
        }
        let url = `https://wa.me/${phone}`;
        if (text) url += `?text=${encodeURIComponent(text)}`;
        const qr = await QRCode.toDataURL(url, { width: 400, margin: 2 });
        res.json({ url, qr });
    } catch (err) {
        res.status(500).json({ error: String(err.message || err) });
    }
});

// ---------- Website API (per-user API key) ----------
app.use('/api/v1', (req, res, next) => {
    const key = req.get('X-API-Key') || req.query.key;
    const user = key && store.findUserByApiKey(key);
    if (!user) return res.status(401).json({ error: 'invalid api key' });
    req.user = user;
    next();
});

// Accept session name ("main") or id ("u1-main") from API users
function resolveSessionId(user, ref) {
    const s = String(ref || '');
    return s.startsWith(`u${user.id}-`) ? s : `u${user.id}-${store.slug(s)}`;
}

app.post('/api/v1/send', async (req, res) => {
    try {
        const { session, to, message } = req.body || {};
        if (!session || !to || !message) {
            return res.status(400).json({ error: 'session, to and message are required' });
        }
        const result = await manager.send(req.user.id, resolveSessionId(req.user, session), to, message);
        res.json({ ok: true, id: result?.id?._serialized });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.post('/api/v1/broadcast', async (req, res) => {
    try {
        const { session, targets, message } = req.body || {};
        if (!session || !Array.isArray(targets) || !targets.length || !message) {
            return res.status(400).json({ error: 'session, targets[] and message are required' });
        }
        if (targets.length > 200) {
            return res.status(400).json({ error: 'max 200 targets per broadcast' });
        }
        const results = await manager.broadcast(req.user.id, resolveSessionId(req.user, session), targets, message);
        res.json({ ok: true, results });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.get('/api/v1/sessions', (req, res) => {
    res.json(
        manager
            .list(req.user.id)
            .map(({ id, name, status, phone }) => ({ id, name, status, phone }))
    );
});

// ---------- Dashboard endpoints (per-user) ----------
app.get('/api/sessions', (req, res) => {
    res.json(manager.list(req.user.id));
});

app.post('/api/sessions', (req, res) => {
    try {
        const { name } = req.body || {};
        res.json(manager.create(req.user.id, name || `number-${Date.now()}`));
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.delete('/api/sessions/:id', async (req, res) => {
    const ok = await manager.remove(req.user.id, req.params.id);
    res.status(ok ? 200 : 404).json({ ok });
});

app.get('/api/sessions/:id/qr', (req, res) => {
    const s = manager.get(req.params.id);
    if (!s || s.info.userId !== req.user.id) return res.status(404).json({ error: 'not found' });
    res.json({ status: s.info.status, qr: s.info.qr, pairingCode: s.info.pairingCode });
});

app.get('/api/sessions/:id/chats', async (req, res) => {
    try {
        res.json(await manager.chats(req.user.id, req.params.id));
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.get('/api/sessions/:id/messages', async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit) || 80, 200);
        res.json(await manager.messages(req.user.id, req.params.id, req.query.chat, limit));
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.post('/api/sessions/:id/send', async (req, res) => {
    try {
        const { to, message } = req.body || {};
        if (!to || !message) {
            return res.status(400).json({ error: 'to and message are required' });
        }
        const result = await manager.sendToChat(req.user.id, req.params.id, to, message);
        res.json({ ok: true, id: result?.id?._serialized });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.post('/api/sessions/:id/broadcast', async (req, res) => {
    try {
        const { targets, message } = req.body || {};
        if (!Array.isArray(targets) || !targets.length || !message) {
            return res.status(400).json({ error: 'targets[] and message are required' });
        }
        if (targets.length > 200) {
            return res.status(400).json({ error: 'max 200 targets per broadcast' });
        }
        const results = await manager.broadcast(req.user.id, req.params.id, targets, message);
        res.json({ ok: true, results });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.listen(PORT, '0.0.0.0', () => {
    console.log(`wa-bot listening on :${PORT} — ${store.allSessionMeta().length} saved sessions`);
});
