const store = require('./store');

let manager = null;
let timer = null;

function normalizeTarget(t) {
    const s = String(t).trim();
    return s.includes('@') ? s : `${s.replace(/\D/g, '')}@c.us`;
}

async function tick() {
    const now = Date.now();
    for (const c of store.allCampaigns()) {
        if (c.status !== 'running' || now < c.nextRunAt) continue;

        // wait for session to be ready without burning targets
        if (!manager.isReady(c.sessionId)) {
            c.nextRunAt = now + 30000;
            store.updateCampaign(c);
            continue;
        }

        if (c.cursor >= c.targets.length) {
            c.status = 'done';
            store.updateCampaign(c);
            continue;
        }

        const target = c.targets[c.cursor++];
        try {
            await manager.sendToChat(c.userId, c.sessionId, normalizeTarget(target), c.message);
            c.sent++;
        } catch (err) {
            c.failed++;
            console.error(`campaign ${c.id} send failed:`, err.message);
        }
        c.nextRunAt = Date.now() + c.intervalMs;
        store.updateCampaign(c);
    }
}

function init(mgr) {
    manager = mgr;
    if (!timer) timer = setInterval(tick, 5000);
    console.log(`[campaigns] worker started — ${store.allCampaigns().filter((c) => c.status === 'running').length} running`);
}

module.exports = { init };
