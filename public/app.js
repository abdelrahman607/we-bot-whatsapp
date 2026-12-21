const state = {
    sessions: [],
    selectedSession: null,
    selectedChat: null,
    chats: [],
    timers: {},
};

const $ = (id) => document.getElementById(id);

function toast(msg, isErr = false) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast' + (isErr ? ' err' : '');
    setTimeout(() => t.classList.add('hidden'), 3500);
}

async function api(path, opts = {}) {
    const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        ...opts,
    });
    if (res.status === 401) {
        showLogin();
        throw new Error('unauthorized');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
}

/* ---------- Login ---------- */
function showLogin() {
    $('app-view').classList.add('hidden');
    $('login-view').classList.remove('hidden');
}

function showApp() {
    $('login-view').classList.add('hidden');
    $('app-view').classList.remove('hidden');
    refreshSessions();
}

$('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('login-error').textContent = '';
    try {
        await api('/api/login', {
            method: 'POST',
            body: JSON.stringify({ password: $('login-password').value }),
        });
        showApp();
    } catch (err) {
        $('login-error').textContent = err.message;
    }
});

/* ---------- Sessions ---------- */
async function refreshSessions() {
    try {
        state.sessions = await api('/api/sessions');
        renderSessions();
        pollSessionScreens();
        if (state.selectedSession) {
            const s = state.sessions.find((x) => x.id === state.selectedSession);
            if (!s || s.status !== 'ready') {
                showSessionScreen();
            }
        }
    } catch {}
}

function renderSessions() {
    const list = $('sessions-list');
    list.innerHTML = '';
    for (const s of state.sessions) {
        const div = document.createElement('div');
        div.className = 'session-item' + (s.id === state.selectedSession ? ' active' : '');
        div.innerHTML = `
            <div class="name">
                <span>${escapeHtml(s.name)}</span>
                <span class="badge ${s.status}">${s.status}</span>
            </div>
            <div class="phone">${s.phone ? '+' + s.phone : 'not linked'}</div>
            <span class="del" title="Remove">✕ remove</span>
        `;
        div.querySelector('.del').addEventListener('click', async (e) => {
            e.stopPropagation();
            if (!confirm(`Remove "${s.name}"? This deletes its login session.`)) return;
            try {
                await api(`/api/sessions/${s.id}`, { method: 'DELETE' });
                if (state.selectedSession === s.id) {
                    state.selectedSession = null;
                    state.selectedChat = null;
                }
                refreshSessions();
            } catch (err) {
                toast(err.message, true);
            }
        });
        div.addEventListener('click', () => selectSession(s.id));
        list.appendChild(div);
    }
}

function selectSession(id) {
    state.selectedSession = id;
    state.selectedChat = null;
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
            const data = await api(`/api/sessions/${s.id}/qr`);
            if (data.qr) {
                $('qr-img').src = data.qr;
                $('qr-box').classList.remove('hidden');
            }
            $('pairing-box').classList.add('hidden');
        } catch {}
    } else if (s.status === 'authenticated') {
        $('qr-box').classList.add('hidden');
        $('pairing-box').classList.add('hidden');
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
    clearInterval(state.timers.msgs);
    state.timers.chats = setInterval(() => {
        if (state.selectedSession && state.selectedChat) refreshMessages();
        else refreshChats();
    }, 4000);
}

async function refreshChats() {
    if (!state.selectedSession) return;
    try {
        state.chats = await api(`/api/sessions/${state.selectedSession}/chats`);
        renderChats();
    } catch (err) {
        // session may have dropped
    }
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
        div.innerHTML = `
            <div class="row">
                <span class="cname">${escapeHtml(c.name)}</span>
                <span class="ctime">${fmtTime(c.timestamp)}</span>
            </div>
            <div class="row">
                <span class="preview">${escapeHtml(preview)}</span>
                ${c.unreadCount ? `<span class="unread">${c.unreadCount}</span>` : ''}
            </div>
        `;
        div.addEventListener('click', () => selectChat(c));
        list.appendChild(div);
    }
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
            `/api/sessions/${state.selectedSession}/messages?chat=${encodeURIComponent(state.selectedChat)}`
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
        await api(`/api/sessions/${state.selectedSession}/send`, {
            method: 'POST',
            body: JSON.stringify({ to: state.selectedChat, message }),
        });
        input.value = '';
        setTimeout(refreshMessages, 800);
    } catch (err) {
        toast(err.message, true);
    }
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
        await api('/api/sessions');
        showApp();
    } catch {
        showLogin();
    }
})();
