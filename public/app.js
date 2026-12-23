const state = {
    user: null,
    role: 'user',
    adminMode: false,
    allUsers: [],
    sessions: [],
    selectedSession: null,
    selectedChat: null,
    selectedChats: new Set(),
    chats: [],
    campaigns: [],
    timers: {},
};

const $ = (id) => document.getElementById(id);
const API = localStorage.getItem('wa_api_base') || window.WA_API_BASE || '';
const TOKEN_KEY = 'wa_token';

function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
}

// admin mode swaps /api -> /api/admin (same subpaths)
const sessBase = () => (state.adminMode ? '/api/admin' : '/api');

async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(API + path, {
        headers,
        credentials: 'same-origin',
        ...opts,
    });
    if (res.status === 401 && !path.includes('/login') && !path.includes('/register')) {
        localStorage.removeItem(TOKEN_KEY);
        showAuth();
        throw new Error('unauthorized');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
}

function toast(msg, isErr = false) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (isErr ? ' err' : '');
    setTimeout(() => t.classList.add('hidden'), 3500);
}

/* ---------- Auth ---------- */
function showAuth() {
    stopTimers();
    $('app-view').classList.add('hidden');
    $('auth-view').classList.remove('hidden');
}

function showApp() {
    $('auth-view').classList.add('hidden');
    $('app-view').classList.remove('hidden');
    $('btn-admin').classList.toggle('hidden', state.role !== 'admin');
    if (state.user) {
        $('user-name').textContent = state.user.username;
        $('api-key').textContent = state.user.apiKey || '';
        const av = $('user-avatar');
        if (av) av.textContent = (state.user.username || '?')[0].toUpperCase();
    }
    refreshSessions();
}

function switchTab(which) {
    $('tab-login').classList.toggle('active', which === 'login');
    $('tab-register').classList.toggle('active', which === 'register');
    $('login-form').classList.toggle('hidden', which !== 'login');
    $('register-form').classList.toggle('hidden', which !== 'register');
    $('auth-error').textContent = '';
}

$('tab-login').addEventListener('click', () => switchTab('login'));
$('tab-register').addEventListener('click', () => switchTab('register'));

async function promptFirstNumber() {
    const name = prompt('Name your first WhatsApp number (e.g. main):');
    if (!name) return;
    try {
        const s = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ name }) });
        state.selectedSession = s.id;
        refreshSessions();
        showSessionScreen();
    } catch {}
}

$('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('auth-error').textContent = '';
    try {
        const data = await api('/api/login', {
            method: 'POST',
            body: JSON.stringify({
                username: $('login-username').value,
                password: $('login-password').value,
            }),
        });
        state.user = data.user;
        state.role = data.user.role;
        if (data.token) localStorage.setItem(TOKEN_KEY, data.token);
        showApp();
    } catch (err) {
        $('auth-error').textContent = err.message;
    }
});

$('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('auth-error').textContent = '';
    try {
        const data = await api('/api/register', {
            method: 'POST',
            body: JSON.stringify({
                username: $('reg-username').value,
                password: $('reg-password').value,
            }),
        });
        state.user = data.user;
        state.role = data.user.role;
        if (data.token) localStorage.setItem(TOKEN_KEY, data.token);
        showApp();
        setTimeout(promptFirstNumber, 400); // link first number right after signup
    } catch (err) {
        $('auth-error').textContent = err.message;
    }
});

$('btn-logout').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' });
    localStorage.removeItem(TOKEN_KEY);
    state.user = null;
    state.adminMode = false;
    showAuth();
});

$('btn-copy-key').addEventListener('click', () => {
    navigator.clipboard.writeText(state.user?.apiKey || '');
    toast('API key copied');
});

/* ---------- Admin mode ---------- */
$('btn-admin').addEventListener('click', () => {
    state.adminMode = !state.adminMode;
    $('btn-admin').classList.toggle('active', state.adminMode);
    $('btn-admin').textContent = state.adminMode ? 'My numbers' : 'All employees';
    state.selectedSession = null;
    state.selectedChat = null;
    state.selectedChats.clear();
    refreshSessions();
});

function ownerName(userId) {
    const u = state.allUsers.find((x) => x.id === userId);
    return u ? u.username : `user${userId}`;
}

/* ---------- Sessions ---------- */
async function refreshSessions() {
    try {
        state.sessions = await api(`${sessBase()}/sessions`);
        if (state.adminMode) {
            state.allUsers = await api('/api/admin/users');
        }
        renderSessions();
        pollSessionScreens();
        if (state.selectedSession) {
            const s = state.sessions.find((x) => x.id === state.selectedSession);
            if (!s || s.status !== 'ready') showSessionScreen();
        }
    } catch {}
}

function renderSessions() {
    const list = $('sessions-list');
    list.innerHTML = '';
    $('btn-add').classList.toggle('hidden', state.adminMode);
    for (const s of state.sessions) {
        const div = document.createElement('div');
        div.className = 'session-item' + (s.id === state.selectedSession ? ' active' : '');
        const owner = state.adminMode ? `<div class="phone">@${escapeHtml(ownerName(s.userId))}</div>` : '';
        div.innerHTML = `
            <div class="name">
                <span>${escapeHtml(s.name)}</span>
                <span class="badge ${s.status}">${s.status}</span>
            </div>
            ${owner}
            <div class="phone">${s.phone ? '+' + s.phone : 'not linked'}</div>
            <span class="del" title="Remove">✕ remove</span>
        `;
        const del = div.querySelector('.del');
        if (state.adminMode) {
            del.style.display = 'none';
        } else {
            del.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (!confirm(`Remove "${s.name}"? This deletes its login session.`)) return;
                try {
                    await api(`${sessBase()}/sessions/${s.id}`, { method: 'DELETE' });
                    if (state.selectedSession === s.id) {
                        state.selectedSession = null;
                        state.selectedChat = null;
                    }
                    refreshSessions();
                } catch (err) {
                    toast(err.message, true);
                }
            });
        }
        div.addEventListener('click', () => selectSession(s.id));
        list.appendChild(div);
    }
}

function selectSession(id) {
    state.selectedSession = id;
    state.selectedChat = null;
    state.selectedChats.clear();
    renderSessions();
    const s = state.sessions.find((x) => x.id === id);
    if (s && s.status === 'ready') {
        showChatsView();
        refreshChats();
        startChatPolling();
    } else {
        showSessionScreen();
        pollSessionScreens();
    }
}

$('btn-add').addEventListener('click', async () => {
    if (state.adminMode) return;
    const name = prompt('Name this number (e.g. main, store1):');
    if (!name) return;
    try {
        const s = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ name }) });
        state.selectedSession = s.id;
        refreshSessions();
        showSessionScreen();
    } catch (err) {
        toast(err.message, true);
    }
});

/* ---------- Session screen (QR / status) ---------- */
function showSessionScreen() {
    $('chats-view').classList.add('hidden');
    $('session-screen').classList.remove('hidden');
    pollSessionScreens();
}

function showChatsView() {
    $('session-screen').classList.add('hidden');
    $('chats-view').classList.remove('hidden');
}

async function pollSessionScreens() {
    clearTimeout(state.timers.qr);
    const s = state.sessions.find((x) => x.id === state.selectedSession);
    if (!s) {
        $('session-screen').classList.add('hidden');
        return;
    }
    $('session-title').textContent = s.name;
    $('status-text').textContent = `Status: ${s.status}`;
    $('error-text').textContent = s.error || '';

    if (s.status === 'qr') {
        try {
            const data = await api(`${sessBase()}/sessions/${s.id}/qr`);
            if (data.qr) {
                $('qr-img').src = data.qr;
                $('qr-box').classList.remove('hidden');
            }
            $('pairing-box').classList.add('hidden');
        } catch {}
    } else {
        $('qr-box').classList.add('hidden');
        $('pairing-box').classList.add('hidden');
    }

    if (s.status === 'ready') {
        showChatsView();
        refreshSessions();
        return;
    }
    state.timers.qr = setTimeout(pollSessionScreens, 3000);
}

/* ---------- Chats ---------- */
function startChatPolling() {
    clearInterval(state.timers.chats);
    state.timers.chats = setInterval(() => {
        if (state.selectedSession && state.selectedChat) refreshMessages();
        else refreshChats();
    }, 4000);
}

function stopTimers() {
    Object.values(state.timers).forEach((t) => {
        clearInterval(t);
        clearTimeout(t);
    });
    state.timers = {};
}

async function refreshChats() {
    if (!state.selectedSession) return;
    try {
        state.chats = await api(`${sessBase()}/sessions/${state.selectedSession}/chats`);
        renderChats();
    } catch {}
}

function renderChats() {
    const list = $('chat-list');
    list.innerHTML = '';
    for (const c of state.chats.slice(0, 100)) {
        const div = document.createElement('div');
        div.className = 'chat-item' + (c.id === state.selectedChat ? ' active' : '');
        const preview = c.lastMessage
            ? (c.lastMessage.fromMe ? 'You: ' : '') +
              (c.lastMessage.type !== 'chat' ? `[${c.lastMessage.type}] ` : '') +
              (c.lastMessage.body || '')
            : '';
        const checked = state.selectedChats.has(c.id) ? 'checked' : '';
        div.innerHTML = `
            <div class="row">
                <input type="checkbox" class="chat-check" ${checked} />
                <span class="cname">${escapeHtml(c.name)}</span>
                <span class="ctime">${fmtTime(c.timestamp)}</span>
            </div>
            <div class="row">
                <span class="preview">${escapeHtml(preview)}</span>
                ${c.unreadCount ? `<span class="unread">${c.unreadCount}</span>` : ''}
            </div>
        `;
        div.querySelector('.chat-check').addEventListener('click', (e) => {
            e.stopPropagation();
            if (state.selectedChats.has(c.id)) state.selectedChats.delete(c.id);
            else state.selectedChats.add(c.id);
            updateBroadcastBtn();
        });
        div.addEventListener('click', () => selectChat(c));
        list.appendChild(div);
    }
    updateBroadcastBtn();
}

function updateBroadcastBtn() {
    const n = state.selectedChats.size;
    const btn = $('btn-broadcast');
    btn.classList.toggle('hidden', n === 0);
    btn.textContent = `Send to selected (${n})`;
}

async function selectChat(c) {
    state.selectedChat = c.id;
    $('chat-header').textContent = c.name;
    $('send-form').classList.remove('hidden');
    renderChats();
    await refreshMessages();
}

async function refreshMessages() {
    if (!state.selectedSession || !state.selectedChat) return;
    try {
        const msgs = await api(
            `${sessBase()}/sessions/${state.selectedSession}/messages?chat=${encodeURIComponent(state.selectedChat)}`
        );
        renderMessages(msgs);
    } catch {}
}

function renderMessages(msgs) {
    const box = $('messages');
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    box.innerHTML = '';
    for (const m of msgs) {
        const div = document.createElement('div');
        div.className = 'msg ' + (m.fromMe ? 'out' : 'in');
        let body = escapeHtml(m.body || '');
        if (m.type !== 'chat' && m.hasMedia) {
            body = `<span class="media-tag">[${m.type}]</span> ${body}`;
        } else if (m.type !== 'chat' && !m.body) {
            body = `<span class="media-tag">[${m.type}]</span>`;
        }
        div.innerHTML = `${body}<span class="meta">${fmtTime(m.timestamp)}${m.fromMe ? ' ✓✓' : ''}</span>`;
        box.appendChild(div);
    }
    if (nearBottom) box.scrollTop = box.scrollHeight;
}

$('send-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('send-input');
    const message = input.value.trim();
    if (!message || !state.selectedSession || !state.selectedChat) return;
    try {
        await api(`${sessBase()}/sessions/${state.selectedSession}/send`, {
            method: 'POST',
            body: JSON.stringify({ to: state.selectedChat, message }),
        });
        input.value = '';
        setTimeout(refreshMessages, 800);
    } catch (err) {
        toast(err.message, true);
    }
});

/* ---------- Broadcast ---------- */
$('btn-broadcast').addEventListener('click', () => {
    if (!state.selectedChats.size) return;
    $('broadcast-count').textContent = `Sending to ${state.selectedChats.size} chat(s)`;
    $('broadcast-result').textContent = '';
    $('broadcast-msg').value = '';
    $('broadcast-modal').classList.remove('hidden');
});

$('btn-broadcast-cancel').addEventListener('click', () => {
    $('broadcast-modal').classList.add('hidden');
});

$('btn-broadcast-send').addEventListener('click', async () => {
    const message = $('broadcast-msg').value.trim();
    if (!message) return;
    const targets = [...state.selectedChats];
    const btn = $('btn-broadcast-send');
    btn.disabled = true;
    $('broadcast-result').textContent = 'Sending...';
    try {
        const data = await api(`${sessBase()}/sessions/${state.selectedSession}/broadcast`, {
            method: 'POST',
            body: JSON.stringify({ targets, message }),
        });
        const ok = data.results.filter((r) => r.ok).length;
        const fail = data.results.length - ok;
        $('broadcast-result').textContent = `Done: ${ok} sent, ${fail} failed`;
        if (fail === 0) {
            state.selectedChats.clear();
            setTimeout(() => $('broadcast-modal').classList.add('hidden'), 1200);
        }
        refreshChats();
    } catch (err) {
        $('broadcast-result').textContent = err.message;
    } finally {
        btn.disabled = false;
    }
});

/* ---------- Campaigns (drip broadcast) ---------- */
$('btn-campaigns').addEventListener('click', openCampaigns);

async function openCampaigns() {
    $('campaign-modal').classList.remove('hidden');
    await loadCampaigns();
    // populate session select with ready sessions
    const sel = $('camp-session');
    sel.innerHTML = '';
    for (const s of state.sessions.filter((x) => x.status === 'ready')) {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.name;
        sel.appendChild(opt);
    }
    if (!sel.options.length) {
        sel.innerHTML = '<option value="">(no ready numbers)</option>';
    }
}

$('btn-campaign-cancel').addEventListener('click', () => $('campaign-modal').classList.add('hidden'));

$('btn-camp-use-chats').addEventListener('click', () => {
    $('camp-targets').value = [...state.selectedChats].join('\n');
    toast(`${state.selectedChats.size} chats loaded`);
});

$('btn-campaign-create').addEventListener('click', async () => {
    const session = $('camp-session').value;
    const message = $('camp-message').value.trim();
    const intervalSec = parseInt($('camp-interval').value) || 90;
    const targets = $('camp-targets').value
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    if (!session || !message || !targets.length) {
        return toast('session, targets and message required', true);
    }
    try {
        await api('/api/campaigns', {
            method: 'POST',
            body: JSON.stringify({ session, targets, message, intervalSec }),
        });
        toast('Campaign started');
        $('camp-targets').value = '';
        $('camp-message').value = '';
        await loadCampaigns();
    } catch (err) {
        toast(err.message, true);
    }
});

async function loadCampaigns() {
    try {
        const url = state.adminMode ? '/api/admin/campaigns' : '/api/campaigns';
        state.campaigns = await api(url);
        renderCampaigns();
    } catch {}
}

function renderCampaigns() {
    const box = $('campaign-list');
    box.innerHTML = '';
    if (!state.campaigns.length) {
        box.innerHTML = '<p class="hint">No campaigns yet</p>';
        return;
    }
    for (const c of state.campaigns) {
        const pct = c.total ? Math.round(((c.sent + c.failed) / c.total) * 100) : 0;
        const div = document.createElement('div');
        div.className = 'campaign-item';
        const owner = state.adminMode && c.userId !== state.user?.id ? ` @${ownerName(c.userId)}` : '';
        div.innerHTML = `
            <div class="camp-head">
                <b>#${c.id}</b> ${escapeHtml(c.sessionId)}${owner}
                <span class="badge ${c.status === 'running' ? 'ready' : c.status === 'paused' ? 'qr' : 'disconnected'}">${c.status}</span>
            </div>
            <div class="camp-msg">${escapeHtml(c.message.slice(0, 80))}${c.message.length > 80 ? '…' : ''}</div>
            <div class="camp-bar"><div class="camp-fill" style="width:${pct}%"></div></div>
            <div class="camp-meta">${c.sent} sent · ${c.failed} failed · ${c.total - c.sent - c.failed} left · every ${c.intervalSec}s</div>
            <div class="camp-actions">
                ${c.status === 'running' ? `<button data-act="pause">Pause</button>` : ''}
                ${c.status === 'paused' ? `<button data-act="resume">Resume</button>` : ''}
                <button data-act="delete" class="del">Delete</button>
            </div>
        `;
        div.querySelectorAll('button').forEach((b) => {
            b.addEventListener('click', () => campaignAction(c.id, b.dataset.act));
        });
        box.appendChild(div);
    }
}

async function campaignAction(id, action) {
    try {
        if (action === 'delete') {
            await api(`/api/campaigns/${id}`, { method: 'DELETE' });
        } else {
            await api(`/api/campaigns/${id}/${action}`, { method: 'POST' });
        }
        await loadCampaigns();
    } catch (err) {
        toast(err.message, true);
    }
}

/* ---------- wa.me QR ---------- */
$('btn-qr').addEventListener('click', () => {
    $('qr-modal').classList.remove('hidden');
    $('qr-preview').classList.add('hidden');
});
$('btn-qr-cancel').addEventListener('click', () => $('qr-modal').classList.add('hidden'));

$('btn-qr-gen').addEventListener('click', async () => {
    const phone = $('qr-phone').value.trim();
    const text = $('qr-text').value.trim();
    if (!phone) return toast('Enter phone number with country code', true);
    try {
        const data = await api(`/api/wa-qr?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}`);
        $('qr-img2').src = data.qr;
        $('qr-link').textContent = data.url;
        $('qr-download').href = data.qr;
        $('qr-preview').classList.remove('hidden');
    } catch (err) {
        toast(err.message, true);
    }
});

$('btn-copy-link').addEventListener('click', () => {
    navigator.clipboard.writeText($('qr-link').textContent);
    toast('Link copied');
});

/* ---------- Utils ---------- */
function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
}

function fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/* ---------- Boot ---------- */
(async () => {
    try {
        const data = await api('/api/me');
        state.user = data.user;
        state.role = data.user.role;
        $('user-name').textContent = data.user.username;
        $('api-key').textContent = data.user.apiKey;
        const av = $('user-avatar');
        if (av) av.textContent = (data.user.username || '?')[0].toUpperCase();
        showApp();
    } catch {
        showAuth();
    }
})();
