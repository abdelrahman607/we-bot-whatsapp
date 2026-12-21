# WA Bot — WhatsApp Dashboard + API

بوت واتساب متعدد الأرقام مبني على [whatsapp-web.js](https://github.com/wwebjs/whatsapp-web.js)، فيه:

- **داشبورد ويب** لإدارة أي عدد أرقام: مسح QR لكل رقم، مشاهدة المحادثات، إرسال واستقبال رسايل
- **REST API** محمي بمفتاح — موقعك يبعت رسايل واتساب من خلاله

## التشغيل المحلي

```bash
npm install
cp .env.example .env   # وحط باسورد الداش بورد + API key
npm start
```

افتح `http://localhost:3000`

## النشر على Render (مجاني)

1. ارفع الفولدر ده على GitHub repo
2. في [Render](https://render.com): **New → Blueprint** واختار الـ repo
   - `render.yaml` هينشئ الخدمة ويولّد `DASHBOARD_PASSWORD` و `API_KEY` تلقائيًا
3. أو يدويًا: **New → Web Service → Docker**
4. بعد النشر هتلاقي الباسورد والـ API key في **Environment** في لوحة Render

> ⚠️ الخطة المجانية: بتنام بعد 15 دقيقة بدون زيارات وبتاخد ~50 ثانية تصحى. كمان الـ filesystem مؤقت — لو عملت redeploy هتمسح جلسات الواتساب ولازم تمسح QR تاني.

## النشر على Railway

1. ارفع الفولدر على GitHub
2. في Railway: **New Project → Deploy from GitHub repo**
3. Dockerfile هيتركب تلقائيًا
4. ضيف env vars: `DASHBOARD_PASSWORD`, `API_KEY`

## ربط دومينك

- **Render:** Service → Settings → Custom Domain → ضيف `bot.yourdomain.com`
- **Railway:** Settings → Networking → Custom Domain
- بعدها اعمل CNAME record في DNS بتاع دومينك يشاور على الدومين اللي Render/Railway بيدوهولك

## استخدام الـ API من موقعك

موقعك (على هوستنجر مثلًا) يبعت رسايل واتساب كده:

```js
fetch('https://bot.yourdomain.com/api/v1/send', {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
        'X-API-Key': 'YOUR_API_KEY',
    },
    body: JSON.stringify({
        session: 'main',        // اسم الرقم اللي هيبعت (اللي حطيته لما ضفت الرقم)
        to: '201001234567',     // رقم الموبايل بالميعاد الدولي بدون +
        message: 'أهلاً بيك!',
    }),
});
```

### Endpoints

| Method | Path | الوصف |
|--------|------|-------|
| POST | `/api/v1/send` | إرسال رسالة `{session, to, message}` |
| GET | `/api/v1/sessions` | حالة الأرقام `{id, name, status, phone}` |

### مثال PHP (لو موقعك PHP على هوستنجر)

```php
$ch = curl_init('https://bot.yourdomain.com/api/v1/send');
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-API-Key: YOUR_API_KEY'],
    CURLOPT_POSTFIELDS => json_encode([
        'session' => 'main',
        'to' => '201001234567',
        'message' => 'أهلاً بيك!',
    ]),
]);
$response = curl_exec($ch);
```

## ملاحظات مهمة

- **متطلبات:** Node.js 18+ — Dockerfile بيجهز كل حاجة تلقائيًا
- **الذاكرة:** كل رقم بيفتح Chromium (~300-500MB). على Render المجاني (512MB) رقم واحد بس realistically — لو عايز أكتر لازم الخطة المدفوعة أو VPS
- **الجلسات:** بتتحفظ في `wwebjs_auth/` — لو عايزها تفضل بعد restart لازم volume (Render/Railway بيدعموا volumes في الخطط المدفوعة)
- **الحظر:** واتساب ممكن يحظر الأرقام اللي بتبعت رسايل كتير أو سبام — استخدم الأرقام بحكمة
