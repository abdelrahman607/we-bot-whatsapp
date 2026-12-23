# WA Bot — WhatsApp Dashboard + API (multi-user)

بوت واتساب متعدد الأرقام والمستخدمين مبني على [whatsapp-web.js](https://github.com/wwebjs/whatsapp-web.js):

- **حسابات متعددة** — كل مستخدم يسجل دخول، يربط أرقامه بالـ QR، ويشوف ويبعت من أرقامه بس
- **داشبورد ويب** — محادثات، إرسال، استقبال، حالة كل رقم
- **Broadcast** — إرسال نفس الرسالة لعدة شاتات/أرقام دفعة واحدة
- **REST API** — كل مستخدم عنده API key خاص بيه لموقعه
- **استمرارية** — الجلسات بتترجع تلقائيًا بعد restart

## التشغيل المحلي

```bash
npm install
npm start
```

افتح `http://localhost:3000` → Register حساب → Add number → امسح QR

## النشر على VPS (Windows أو Linux)

- **Windows (RDP):** `powershell -ExecutionPolicy Bypass -File setup-windows.ps1`
- **Linux:** `bash setup-vps.sh`
- **Chrome fix (لو Puppeteer فشل):** `powershell -ExecutionPolicy Bypass -File fix-chrome.ps1`
- **دومين + HTTPS (Cloudflare):** `powershell -ExecutionPolicy Bypass -File setup-tunnel.ps1`

## استخدام الـ API من موقعك

كل مستخدم يلاقي الـ API key بتاعه في الداش بورد (آخر الشريط الجانبي).

```js
fetch('https://bot.yourdomain.com/api/v1/send', {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
        'X-API-Key': 'USER_API_KEY',
    },
    body: JSON.stringify({
        session: 'main',        // اسم الرقم (أو id كامل u1-main)
        to: '201001234567',     // رقم بالميعاد الدولي بدون +
        message: 'أهلاً بيك!',
    }),
});
```

### Broadcast عبر الـ API

```js
fetch('https://bot.yourdomain.com/api/v1/broadcast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': 'USER_API_KEY' },
    body: JSON.stringify({
        session: 'main',
        targets: ['201001234567', '201009998877', '12345@c.us'],  // أرقام أو chat ids
        message: 'عرض خاص!',
    }),
});
```

### Endpoints

| Method | Path | الوصف |
|--------|------|-------|
| POST | `/api/v1/send` | إرسال رسالة `{session, to, message}` |
| POST | `/api/v1/broadcast` | إرسال لعدة أهداف `{session, targets[], message}` |
| GET | `/api/v1/sessions` | حالة أرقام المستخدم |

## ملاحظات

- **التسجيل مفتوح** — أي حد يقدر يعمل حساب. لو عايز تحكم في مين يسجل، قولي أضيف قائمة بيضاء
- **الذاكرة:** كل رقم ≈ 400MB Chromium — VPS بـ 4GB يشيل ~8 أرقام
- **الجلسات** بتتحفظ في `wwebjs_auth/` + `data/` — متعملش wipe للـ volume
- **الحظر:** واتساب ممكن يحظر الأرقام اللي بتبعت كتير — البث بيعمل delay 0.8s بين كل رسالة
