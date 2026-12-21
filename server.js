require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const path = require('path');
const { SessionManager } = require('./src/sessions');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

const manager = new SessionManager();

// ---------- Dashboard auth ----------
const DASH_PASSWORD =
    process.env.DASHBOARD_PASSWORD || crypto.randomBytes(8).toString('hex');
if (!process.env.DASHBOARD_PASSWORD) {
    console.warn(`[auth] DASHBOARD_PASSWORD not set — generated: ${DASH_PASSWORD}`);
}

const COOKIE_NAME = 'wa_dash';
const tokens = new Set();

function safeEqual(a, b) {
    const ba = Buffer.from(String(a));
    const bb = Buffer.from(String(b));
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

app.post('/api/login', (req, res) => {
    const { password } = req.body || {};
    if (!safeEqual(password, DASH_PASSWORD)) {
        return res.status(401).json({ error: 'wrong password' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    tokens.add(token);
    res.cookie(COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
    tokens.delete(req.cookies?.[COOKIE_NAME]);
    res.clearCookie(COOKIE_NAME);
    res.json({ ok: true });
});

app.use('/api', (req, res, next) => {
    if (req.path === '/login' || req.path === '/logout' || req.path.startsWith('/v1')) {
        return next();
    }
    const token = req.cookies?.[COOKIE_NAME];
    if (!token || !tokens.has(token)) {
        return res.status(401).json({ error: 'unauthorized' });
    }
    next();
});

// ---------- Public API for your website ----------
const API_KEY = process.env.API_KEY || '';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '*')
    .split(',')
    .map((o) => o.trim());

app.use('/api/v1', (req, res, next) => {
    const origin = req.get('Origin');
    if (origin && (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin))) {
        res.set('Access-Control-Allow-Origin', origin);
        res.set('Vary', 'Origin');
    }
    res.set('Access-Control-Allow-Headers', 'Content-Type, X-API-Key');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
});
if (!API_KEY) {
    console.warn('[api] API_KEY not set — /api/v1 endpoints are DISABLED');
}

app.use('/api/v1', (req, res, next) => {
    if (!API_KEY) return res.status(503).json({ error: 'api disabled' });
    const key = req.get('X-API-Key') || req.query.key;
    if (!safeEqual(key, API_KEY)) {
        return res.status(401).json({ error: 'invalid api key' });
    }
    next();
});

app.post('/api/v1/send', async (req, res) => {
    try {
        const { session, to, message } = req.body || {};
        if (!session || !to || !message) {
            return res.status(400).json({ error: 'session, to and message are required' });
        }
        const result = await manager.send(session, to, message);
        res.json({ ok: true, id: result?.id?._serialized });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.get('/api/v1/sessions', (req, res) => {
    res.json(
        manager
            .list()
            .map(({ id, name, status, phone }) => ({ id, name, status, phone }))
    );
});

// ---------- Dashboard endpoints ----------
app.get('/api/sessions', (req, res) => {
    res.json(manager.list());
});

app.post('/api/sessions', (req, res) => {
    try {
        const { name } = req.body || {};
        res.json(manager.create(name || `number-${Date.now()}`));
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.delete('/api/sessions/:id', async (req, res) => {
    const ok = await manager.remove(req.params.id);
    res.status(ok ? 200 : 404).json({ ok });
});

app.get('/api/sessions/:id/qr', (req, res) => {
    const s = manager.get(req.params.id);
    if (!s) return res.status(404).json({ error: 'not found' });
    res.json({ status: s.info.status, qr: s.info.qr, pairingCode: s.info.pairingCode });
});

app.get('/api/sessions/:id/chats', async (req, res) => {
    try {
        res.json(await manager.chats(req.params.id));
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.get('/api/sessions/:id/messages', async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit) || 80, 200);
        res.json(await manager.messages(req.params.id, req.query.chat, limit));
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
        const result = await manager.sendToChat(req.params.id, to, message);
        res.json({ ok: true, id: result?.id?._serialized });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.listen(PORT, '0.0.0.0', () => {
    console.log(`wa-bot listening on :${PORT}`);
});
