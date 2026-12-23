const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');

function loadJSON(file, fallback) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
        return fallback;
    }
}

function saveJSON(file, data) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
}

let users = loadJSON(USERS_FILE, []);
let sessionMeta = loadJSON(SESSIONS_FILE, []);

const saveUsers = () => saveJSON(USERS_FILE, users);
const saveSessionMeta = () => saveJSON(SESSIONS_FILE, sessionMeta);

function slug(s) {
    return String(s)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function hashPassword(password, salt) {
    return crypto.scryptSync(password, salt, 64).toString('hex');
}

function createUser(username, password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
        id: users.length ? Math.max(...users.map((u) => u.id)) + 1 : 1,
        username,
        salt,
        passHash: hashPassword(password, salt),
        apiKey: crypto.randomBytes(24).toString('hex'),
        createdAt: Date.now(),
    };
    users.push(user);
    saveUsers();
    return user;
}

function findUserByUsername(username) {
    return users.find((u) => u.username === username);
}

function findUserById(id) {
    return users.find((u) => u.id === id);
}

function findUserByApiKey(key) {
    return users.find((u) => u.apiKey === key);
}

function verifyPassword(user, password) {
    try {
        const a = Buffer.from(user.passHash, 'hex');
        const b = Buffer.from(hashPassword(password, user.salt), 'hex');
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
        return false;
    }
}

function publicUser(u) {
    return { id: u.id, username: u.username, apiKey: u.apiKey, createdAt: u.createdAt };
}

function addSessionMeta(userId, name) {
    const key = `u${userId}-${slug(name)}`;
    if (!sessionMeta.find((s) => s.key === key)) {
        sessionMeta.push({ key, userId, name, createdAt: Date.now() });
        saveSessionMeta();
    }
    return key;
}

function removeSessionMeta(key) {
    sessionMeta = sessionMeta.filter((s) => s.key !== key);
    saveSessionMeta();
}

function metaForUser(userId) {
    return sessionMeta.filter((s) => s.userId === userId);
}

function allSessionMeta() {
    return sessionMeta;
}

module.exports = {
    slug,
    createUser,
    findUserByUsername,
    findUserById,
    findUserByApiKey,
    verifyPassword,
    publicUser,
    addSessionMeta,
    removeSessionMeta,
    metaForUser,
    allSessionMeta,
};
