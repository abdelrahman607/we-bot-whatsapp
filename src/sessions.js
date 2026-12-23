const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const { Client, LocalAuth } = require('whatsapp-web.js');
const store = require('./store');

const AUTH_PATH = process.env.AUTH_PATH || path.join(__dirname, '..', 'wwebjs_auth');

const PUPPETEER_ARGS = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-software-rasterizer',
    '--disable-features=IsolateOrigins,site-per-process',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class SessionManager {
    constructor() {
        this.sessions = new Map(); // id -> { client, info }
    }

    sessionId(userId, name) {
        return `u${userId}-${store.slug(name)}`;
    }

    create(userId, name) {
        const id = this.sessionId(userId, name);
        if (id.endsWith('-')) throw new Error('invalid session name');
        if (this.sessions.has(id)) return this.sessions.get(id).info;

        const info = {
            id,
            userId,
            name: String(name).trim(),
            status: 'starting', // starting | qr | authenticated | ready | auth_failure | disconnected | error
            qr: null,
            pairingCode: null,
            phone: null,
            error: null,
            createdAt: Date.now(),
        };

        const puppeteer = {
            headless: true,
            args: PUPPETEER_ARGS,
        };
        if (process.env.PUPPETEER_EXECUTABLE_PATH) {
            puppeteer.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
        }

        const client = new Client({
            authStrategy: new LocalAuth({ clientId: id, dataPath: AUTH_PATH }),
            puppeteer,
        });

        const session = { client, info };
        this.sessions.set(id, session);
        store.addSessionMeta(userId, info.name);

        client.on('qr', async (qr) => {
            try {
                info.qr = await QRCode.toDataURL(qr);
            } catch {}
            info.status = 'qr';
        });
        client.on('code', (code) => {
            info.pairingCode = code;
        });
        client.on('authenticated', () => {
            info.status = 'authenticated';
        });
        client.on('ready', () => {
            info.status = 'ready';
            info.phone = client.info?.wid?.user || null;
            info.qr = null;
            info.pairingCode = null;
        });
        client.on('auth_failure', (msg) => {
            info.status = 'auth_failure';
            info.error = String(msg);
        });
        client.on('disconnected', (reason) => {
            info.status = 'disconnected';
            info.error = String(reason);
        });

        client.initialize().catch((err) => {
            info.status = 'error';
            info.error = String(err);
        });

        return info;
    }

    // Re-create clients for sessions saved before a restart
    restoreAll() {
        for (const meta of store.allSessionMeta()) {
            try {
                this.create(meta.userId, meta.name);
            } catch (err) {
                console.error(`restore failed for ${meta.key}:`, err.message);
            }
        }
    }

    get(id) {
        return this.sessions.get(id);
    }

    list(userId) {
        return [...this.sessions.values()]
            .filter((s) => s.info.userId === userId)
            .map((s) => ({ ...s.info }));
    }

    listAll() {
        return [...this.sessions.values()].map((s) => ({ ...s.info }));
    }

    async remove(userId, id) {
        const s = this.sessions.get(id);
        if (!s || s.info.userId !== userId) return false;
        try {
            await s.client.destroy();
        } catch {}
        this.sessions.delete(id);
        store.removeSessionMeta(id);
        fs.rm(path.join(AUTH_PATH, id), { recursive: true, force: true }, () => {});
        return true;
    }

    // userId === null means admin access (any session)
    requireReady(userId, id) {
        const s = this.sessions.get(id);
        if (!s || (userId !== null && s.info.userId !== userId)) {
            throw new Error(`session "${id}" not found`);
        }
        if (s.info.status !== 'ready') {
            throw new Error(`session "${id}" is not ready (status: ${s.info.status})`);
        }
        return s.client;
    }

    isReady(id) {
        const s = this.sessions.get(id);
        return !!s && s.info.status === 'ready';
    }

    static toChatId(to) {
        const digits = String(to).replace(/\D/g, '');
        if (!digits) throw new Error('invalid phone number');
        return `${digits}@c.us`;
    }

    async send(userId, id, to, message) {
        const client = this.requireReady(userId, id);
        return client.sendMessage(SessionManager.toChatId(to), message);
    }

    async sendToChat(userId, id, chatId, message) {
        const client = this.requireReady(userId, id);
        return client.sendMessage(chatId, message);
    }

    async broadcast(userId, id, targets, message) {
        const client = this.requireReady(userId, id);
        const results = [];
        for (const target of targets) {
            const chatId = String(target).includes('@')
                ? String(target)
                : SessionManager.toChatId(target);
            try {
                await client.sendMessage(chatId, message);
                results.push({ target: chatId, ok: true });
            } catch (err) {
                results.push({ target: chatId, ok: false, error: String(err.message || err) });
            }
            await sleep(800); // small delay between sends
        }
        return results;
    }

    async chats(userId, id) {
        const client = this.requireReady(userId, id);
        const chats = await client.getChats();
        return chats
            .map((c) => ({
                id: c.id._serialized,
                name: c.name || c.id.user || c.id._serialized,
                isGroup: c.isGroup,
                unreadCount: c.unreadCount,
                timestamp: c.timestamp,
                lastMessage: c.lastMessage
                    ? {
                          body: c.lastMessage.body,
                          fromMe: c.lastMessage.fromMe,
                          type: c.lastMessage.type,
                          timestamp: c.lastMessage.timestamp,
                      }
                    : null,
            }))
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    }

    async messages(userId, id, chatId, limit = 80) {
        const client = this.requireReady(userId, id);
        const chat = await client.getChatById(chatId);
        const msgs = await chat.fetchMessages({ limit });
        return msgs
            .map((m) => ({
                id: m.id._serialized,
                fromMe: m.fromMe,
                body: m.body,
                type: m.type,
                timestamp: m.timestamp,
                hasMedia: m.hasMedia,
                author: m.author || null,
            }))
            .reverse();
    }
}

module.exports = { SessionManager };
