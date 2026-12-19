# خطة تحويل زميل (Zamil) إلى AI Agent كامل

> مراجعة بتاريخ 2026-12-19 على الإصدار v9 (commit `973186b`).
> الهدف: Agent بيستدعي الأدوات (Tools) ويستخدمها زي Claude، وبيولّد صور جوه الشات زي ChatGPT،
> وكله معتمد على نماذج Meta Muse، والنموذج الأساسي في الشات هو `muse-ember-1.1` عشان يبقى موفّر.

## حالة التنفيذ (آخر تحديث 2026-12-19)

| المرحلة | الحالة | الـ Commit |
|---------|--------|------------|
| 0: إصلاحات فورية (النموذج، `reasoning_effort`، Rate Limit، حدود الصور، Vitest) | ✅ تمت | `14541cc` |
| 1: Meta client واحد، حلقة Agent واحدة، إلغاء عقد JSON، Context بالـ Tokens، قائمة خطوات الأدوات | ✅ تمت | `d290520` |
| 2: توليد وتعديل الصور (`muse-image-2.0`) + حفظ الصور في IndexedDB | ✅ تمت | `c6dc94b` |
| 3: Skills (`SKILL.md` + `load_skill`)، `web_fetch`، قراءة PDF/Word/Excel، `todo_write`، `calculate` | ✅ تمت | `2f267b6` |
| 4: الذاكرة (`memory_save` / `memory_forget`) | ✅ تمت (في المتصفح مؤقتًا) | `f0f512a` |
| 4: تسجيل الدخول + Postgres + تخزين المفاتيح على السيرفر | ⏳ مؤجّل لربط Supabase | — |
| 5: فيديو (`muse-video-2.0`) + إدخال صوتي | ✅ تمت | `f0f512a` |
| 5: تنفيذ كود (`run_code` على Vercel Sandbox) | ⏳ مؤجّل: محتاج مشروع Vercel وصلاحيات OIDC | — |
| 5: MCP client (Gmail، Calendar، Drive) | ⏳ مؤجّل: محتاج OAuth لكل خدمة وحسابات مستخدمين | — |
| تقسيم `ChatPanel` و `ZamilApp` | ✅ تمت | `14e4c0f` |

ملاحظات من التنفيذ:
- `muse-voice-transcribe-1.0` موجود في `/v1/models` لكن مفيش Endpoint شغال له (`/audio/transcriptions` بيرجع 404)، فالإدخال الصوتي بيستخدم Web Speech API في المتصفح لحد ما Meta توثّق المسار.
- `sam-3.1` (قص العناصر) لسه مش مستخدم: محتاج توثيق الـ Endpoint بتاعه.
- اختيار نموذج تصعيد للمهام الصعبة (`muse-spark-1.3` أو `muse-wonder-1.0`) لسه قرار مفتوح؛ المستخدم يقدر يختار أي واحد منهم من الإعدادات.
- اتصلّح خطأ قديم في ملفات PDF: النقطة `.` كانت بتتنسخ كحرف غريب (`ኹ`) وعرضها غلط.

## Supabase (مشروع Zamil) — التخزين المؤقت للوسائط

- الصور والفيديوهات اللي بيولّدها الـ AI بتتضغط قبل الحفظ (صور WebP أقصى 1536px بجودة 78، فيديو H.264 بـ CRF 30)، وبتتحفظ 30 يوم في Bucket خاص اسمه `zamil-media`، وبعدها بتتمسح تلقائيًا (pg_cron يوميًا 03:17 UTC).
- الرفع عن طريق Edge Function اسمها `zamil-media`؛ السيرفر عنده Secret مشترك بس (متخزّن في Vault)، ومفتاح `service_role` مش موجود خارج Supabase.
- جدول `public.media` بيحفظ بيانات وصفية بس (المسار، الحجم، تاريخ الانتهاء)، مش الملفات نفسها.

### اقتراحات عشان الخطة المجانية ماتخلصش بسرعة (المطبّق منها ✅)
1. ✅ الملفات في Storage مش في جداول قاعدة البيانات (الـ 500MB بتاعة الداتابيز ماتتلمسش).
2. ✅ ضغط قبل الحفظ: الصورة 258KB → 28KB، والفيديو 4 ثواني 5.2MB → 0.6MB.
3. ✅ مدة حفظ 30 يوم + حذف يومي تلقائي.
4. ✅ سقف 800MB للتخزين: لو اتعدّى بيتمسح الأقدم أولًا (الخطة المجانية 1GB).
5. ✅ حدود على الـ Bucket: 10MB للملف وأنواع محددة بس (webp/png/jpeg/mp4).
6. ✅ المتصفح بيعرض الملفات مباشرة من Supabase بدون ما تعدّي على Vercel، و`Cache-Control` لمدة 30 يوم، فالملف بيتحمّل مرة واحدة بس (توفير في الـ Egress).
7. ✅ فهرس على `expires_at` و`created_at` عشان الحذف ما يعملش Scan للجدول كله.
8. مقترح: لما نضيف حسابات، المحادثات تتحفظ كـ JSON مضغوط في صف واحد لكل محادثة بدل صف لكل رسالة.
9. مقترح: حذف الـ Policies القديمة على `storage.objects` الخاصة بـ Buckets مش موجودة (`images`، `shop-images`، …) والجداول الفاضية من مشروع قديم، لو مش محتاجها.
10. مقترح: متابعة الاستهلاك من Dashboard → Usage مرة في الأسبوع أول شهر.

## المرحلة 6: وكيل أذكى (2026-12-19)

| البند | الحالة |
|------|--------|
| أدوات تعديل الصور: كتابة نص بخطوط عربية حقيقية، أشكال، تركيب صور، ضبط ألوان، قص ومقاسات جاهزة، تجميع صور | ✅ |
| تصميم بطبقات قابل للتعديل (`design_compose`) + مراجعة الصورة (`view_image`) + إخفاء الصور الوسيطة | ✅ |
| مجموعات أدوات تتحمّل وقت الحاجة (`load_tools`) + موجّه كلمات مفتاحية بدون استدعاء نموذج | ✅ |
| فحص مدخلات الأدوات (JSON Schema) + نموذج احتياطي `muse-spark-1.3` + إخفاء نتائج الأدوات القديمة | ✅ |
| بحث واحد لكل رسالة (حتى 3 استعلامات في نفس الاستدعاء) + تخزين مؤقت ساعة | ✅ |
| طول الرد حسب السؤال، اللهجة، أزرار اقتراحات، عدّاد توكنز، تلخيص المحادثات الطويلة | ✅ |
| الملفات: غلاف، لون مميز، ترقيم صفحات، صور، رسوم بيانية، أوراق Excel متعددة بأرقام حقيقية وإجمالي، مراجعة بعد الإنشاء | ✅ |
| `prompt_cache_key` + حد أقصى للتوكنز لكل رسالة | ✅ |
| اختبارات اختيار الأدوات على النموذج الحقيقي (`npm run eval`): 94% | ✅ |

### أفكار من المستودعات مفتوحة المصدر
- **DeepSeek Harness:** سجل أحداث للجلسة يُبنى منه كل طلب → التالي مع Supabase وتليجرام.
- **n8n Agents / Mastra:** ذاكرة بمراقب وملخِّص، وحدود تكلفة لكل جلسة، وموافقة على الأدوات الحساسة عبر تليجرام → التالي.
- **OpenHands:** إخفاء نتائج الأدوات القديمة + تلخيص المحادثة → ✅ مطبّق.
- **Vercel AI SDK:** أدوات نشطة لكل خطوة وتبديل النموذج → ✅ مطبّق (`load_tools` + النموذج الاحتياطي).
- **Hermes Agent:** مهارات يكتبها الوكيل لنفسه بعد نجاح مهمة → مقترح بعد الحسابات.

### الخطوة الجاية: بوت تليجرام AiWay
1. مسار `/api/telegram/webhook` يتأكد من السر، ويرد 200 فورًا، ويشغّل الوكيل في الخلفية (`after()`).
2. جدول `sessions` و`session_events` في Supabase لكل محادثة تليجرام (المحادثة والذاكرة على السيرفر).
3. محوّل للرسائل: النص يتعدّل أثناء الكتابة، والصور والملفات تتبعت كصور ومستندات.
4. حدود يومية لكل مستخدم تليجرام، وموافقة بأزرار قبل الأدوات المكلفة (الفيديو).

## المرحلة 7: نموذج صغير أذكى وأوفر (2026-12-19)

| البند | النتيجة |
|------|---------|
| أدوات أساسية قليلة (7-9) + مجموعات: files, image_editing, live_info, extras, code, video | "مرحبا" نزلت من 4,897 لـ 3,918 توكن، و98% من الكاش في المرة التانية |
| مفتاح كاش لكل محادثة + `load_tools` بيقول إيه المحمّل | طلب عملة + رسم بياني: من 4 خطوات/21.5 ألف توكن لـ 3 خطوات/16 ألف |
| أمثلة جوه تعريفات الأدوات + أداة `think` + خطط مرة ونفّذ مع بعض + تذكير بالخطة | دقة اختيار الأدوات 96% على 25 حالة |
| تصعيد لـ `muse-spark-1.3`: إعادة التوليد، مستند طويل، مهمة صعبة، 3 أخطاء أدوات | مطبّق (لمفاتيح المستخدمين فقط) |
| أدوات جديدة: طقس، عملات، ويكيبيديا، أخبار، تاريخ ومناطق زمنية وهجري، وحدات، رسوم بيانية، QR، تشغيل كود في Vercel Sandbox | كلها شغالة على الموقع المنشور (`/api/health/tools`، `/api/health/sandbox`) |
| مقاييس كل طلب في Supabase: جدول `agent_runs` + عرض `agent_daily_stats` | نسبة الكاش، التوكنز، الخطوات، الأدوات، التصعيد، يُحذف بعد 90 يوم |

---

## 1. نتائج المراجعة

### 1.1 أخطاء حرجة (اتأكدت منها باختبار مباشر على `api.meta.ai`)

| # | المشكلة | الدليل | الأثر |
|---|---------|--------|-------|
| 1 | النموذج الافتراضي `muse-ember` مش موجود | `GET /v1/models` بيرجع `muse-ember-1.1` و `muse-ember-1.0` بس، والطلب بـ `muse-ember` بيرجع `model_not_found` | أي مستخدم ما اختارش نموذج من الإعدادات بيقع على وضع العرض التجريبي (demo) بدل الرد الحقيقي |
| 2 | باراميتر `reasoning: { effort }` مرفوض على Chat Completions | الرد: `unknown parameter 'reasoning'`. الصيغة الصحيحة هي `reasoning_effort: "low"` | المستوى الأول (`chatWithMetaTools` و `chatWithMetaToolsStream`) بيفشل في **كل** رسالة، فبيضيع طلب كامل وزمن قبل ما ينزل للمستوى التاني (Responses) |

الأماكن اللي محتاجة تتعدل:
- `src/lib/ai/meta.ts` (كل `?? "muse-ember"` وكل `reasoning: { effort: thinking }` في طلبات `/chat/completions`)
- `src/app/api/ai/chat/route.ts:157`
- `src/components/ZamilApp.tsx:33-34`
- `.env.example`

### 1.2 مشاكل في التصميم (Architecture)

1. **ملف `meta.ts` فيه 1357 سطر وسبع دوال شبه متكررة**: `chatWithMeta`، `chatWithMetaTools`، `chatWithResponsesTools`، ونسخ الـ Stream منهم. كل دالة فيها نفس منطق الـ timeout والـ fetch وتنفيذ الأدوات. ده بيخلي أي تعديل (زي الخطأ رقم 2) لازم يتعمل في أماكن كتير.
   - الحل: Provider واحد (`MetaClient`) وحلقة Agent واحدة (`runAgent`) بتشتغل Stream دايماً، والرد العادي (JSON) يبقى مجرد تجميع للـ Stream.
2. **سلسلة الـ Fallback بثلاث مستويات** بتخفي الأخطاء الحقيقية (زي ما حصل مع الخطأين فوق). بعد إصلاح الباراميتر، Chat Completions بيدعم Tools كويس مع `muse-ember-1.1` (اتجرّب واستدعى `generate_image` صح)، فكفاية مسار واحد + Retry مع Logging واضح.
3. **عقد الرد JSON (`RESPONSE_CONTRACT`)** بيجبر النموذج يكتب `{"text": ...}` وده بيتعارض مع الـ Streaming (فيه كود كامل لاستخراج النص من JSON ناقص). الأفضل الرد يبقى Markdown عادي، والـ draft يبقى Tool اسمه `draft_email`.
4. **السياق بيتقص بعدد الرسايل** (`slice(-12)`) مش بعدد الـ Tokens: رسالة واحدة فيها 5 صور ممكن تعدي الحد، و 12 رسالة قصيرة بتضيع سياق مفيد.
5. **حد التكرار في الحلقة 5 مرات و Deadline ثابت 50 ثانية** بدون `maxDuration` في الـ Route. Agent حقيقي محتاج 15–25 خطوة، والفيديو بياخد دقائق.
6. **الملفات المولّدة بترجع base64 جوه الـ SSE**: مقبول لـ PDF صغير، لكن الصور والفيديو هيكبّروا الرد جداً ويضيعوا عند الـ Refresh. الحل: Vercel Blob أو Supabase Storage وترجيع رابط بس.

### 1.3 الأمان (Security)

1. **`/api/ai/chat` مفتوح بدون Rate Limit**: أي حد يقدر يستخدم مفتاح السيرفر `META_API_KEY` بدون حدود. لازم Rate Limit حسب الـ IP أو تسجيل دخول قبل التوسع (الصور والفيديو أغلى بكتير من الشات).
2. **المفتاح محفوظ في `localStorage`**: مقبول لنظام BYOK (المستخدم بيجيب مفتاحه)، بس أي XSS هيسرّبه. على المدى الطويل: تسجيل دخول + تخزين المفتاح مشفّر على السيرفر.
3. **مافيش حد لحجم الطلب**: 5 صور data URL ممكن توصل لعشرات الميجا. حط حد واضح (مثلاً 4MB للصورة) قبل الإرسال.

### 1.4 جودة الكود

- مافيش Tests خالص. أول حاجة: Tests لـ `normalizeContent`، و `numberNewSources`، وحلقة الـ Agent بـ Mock للـ fetch.
- `ChatPanel.tsx` (1143 سطر) و `ZamilApp.tsx` (760 سطر) كبار: افصل الـ Markdown renderer، و Composer، و Hook اسمه `useChatStream` للـ SSE.
- `TasksView.tsx` و `AgentTask` كود ميت (الواجهة مش بتوصله من v5): احذفهم.
- `README.md` لسه بتاع `create-next-app`: اكتب README حقيقي.
- مافيش Logging/Observability: سجّل لكل طلب (النموذج، عدد الخطوات، الأدوات، الـ Tokens، الزمن) بدون المفتاح أو محتوى المستخدم.

---

## 2. خريطة نماذج Meta Muse المتاحة

دي النماذج اللي بيرجعها `GET /v1/models` فعلاً، والـ Endpoints اللي اتأكدت إنها موجودة:

| الاستخدام | النموذج | الـ Endpoint | الحالة |
|-----------|---------|--------------|--------|
| الشات + استدعاء الأدوات (الأساسي) | `muse-ember-1.1` | `/chat/completions` | اتجرّب: بيدعم Tools وبيكتب Prompt إنجليزي كويس للصور |
| مهام صعبة (تصعيد اختياري) | `muse-spark-1.3` أو `muse-wonder-1.0` | `/chat/completions` | محتاج نقارن الجودة والسعر قبل ما نختار |
| توليد الصور | `muse-image-2.0` | `/images/generations` | الـ Endpoint موجود ومحتاج `model` و `prompt` |
| تعديل الصور | `muse-image-2.0` | `/images/edits` | الـ Endpoint موجود |
| توليد الفيديو | `muse-video-2.0` | `/videos` | الـ Endpoint موجود، غالباً Async (محتاج Polling) |
| تحويل الصوت لنص | `muse-voice-transcribe-1.0` | محتاج تأكيد من التوثيق | — |
| محادثة صوتية مباشرة | `muse-realtime-voice-1.0` | Realtime (WebSocket) | — |
| فصل وتحديد العناصر في الصور | `sam-3.1` | محتاج تأكيد من التوثيق | — |
| بحث الويب | `muse-ember-1.1` + `web_search` | `/responses` | شغال حالياً |

**قاعدة التوفير:** `muse-ember-1.1` بيدير المحادثة ويقرر، والنماذج الغالية (صور، فيديو) ما بتتشغلش إلا لما النموذج يستدعي الأداة بتاعتها صراحة. ومستوى التفكير الافتراضي يبقى `low` بدل `medium`، لأن `reasoning_tokens` بتتحسب في التكلفة (في التجربة، 200 Token راحوا كلهم تفكير مع إعداد افتراضي).

---

## 3. المعمارية المستهدفة

```
UI (Next.js)
   │  SSE events: text-delta, tool-start, tool-progress, tool-result, image, file, done
   ▼
/api/agent  ──►  runAgent()  (حلقة واحدة، Streaming)
                   │
                   ├─ MetaClient (chat / responses / images / videos / audio)
                   ├─ Model Router (ember-1.1 افتراضي، تصعيد عند الحاجة)
                   ├─ Tool Registry  ◄── Tools مكتوبة بالكود + MCP servers
                   ├─ Skill Loader   ◄── skills/*/SKILL.md (تحميل تدريجي)
                   ├─ Context Manager (حساب Tokens، تلخيص الرسايل القديمة)
                   └─ Storage: Postgres (المحادثات، الذاكرة) + Blob (صور، ملفات)
```

### 3.1 حلقة الـ Agent (زي Claude)

```ts
async function* runAgent(ctx): AsyncGenerator<AgentEvent> {
  for (let step = 0; step < ctx.maxSteps /* 20 */; step++) {
    const turn = await meta.chatStream({
      model: ctx.model,            // muse-ember-1.1
      messages: ctx.context.window(),
      tools: ctx.tools.schemas(),
      reasoning_effort: ctx.thinking,
      parallel_tool_calls: true,
    });
    for await (const ev of turn) yield ev;           // text-delta
    if (turn.toolCalls.length === 0) return;          // رد نهائي
    const results = await Promise.all(                // تنفيذ متوازي
      turn.toolCalls.map((c) => ctx.tools.run(c, ctx)) // مع yield لـ tool-start/progress
    );
    ctx.context.push(turn.assistantMessage, ...results.map(truncateForModel));
  }
}
```

النقاط المهمة:
- **تنفيذ الأدوات بالتوازي** لما النموذج يطلب أكتر من أداة في نفس الخطوة.
- **نتيجة الأداة للنموذج مختصرة** (حد أقصى ~8K حرف)، والنتيجة الكاملة (صورة، ملف) بتروح للواجهة بس.
- **الأخطاء بترجع للنموذج كنتيجة** (`ok: false, error`) عشان يصلّح نفسه، زي ما الكود الحالي بيعمل.
- **موافقة المستخدم (Human-in-the-loop)** للأدوات الحساسة (إرسال إيميل، حذف، دفع): الحلقة بتقف وتبعت حدث `approval-required`.
- **إلغاء**: `req.signal` يوصل لكل fetch ولكل أداة.

### 3.2 تعريف الأداة (Tool)

```ts
interface Tool<A> {
  name: string;
  description: string;          // إمتى تستخدمها (ده اللي النموذج بيقراه)
  schema: JSONSchema;            // أو Zod ونحوّله لـ JSON Schema
  needsApproval?: boolean;
  costTier?: "free" | "cheap" | "expensive";
  run(args: A, ctx: ToolContext): AsyncGenerator<ToolProgress, ToolResult>;
}
```

### 3.3 الـ Skills (زي Claude Skills)

الأداة (Tool) هي قدرة، والـ Skill هو **تعليمات + ملفات مرجعية** بتعلّم النموذج يستخدم الأدوات في مهمة معينة.
- كل Skill في مجلد: `skills/<name>/SKILL.md` فيه `name` و `description` في الـ frontmatter، وبعدها التعليمات.
- الـ System Prompt فيه **الاسم والوصف بس** لكل Skill (عشان نوفّر Tokens).
- أداة `load_skill(name)` بترجع محتوى الـ SKILL.md كامل لما النموذج يحتاجه (Progressive disclosure).
- أمثلة: `arabic-pdf-report`، `social-media-post` (نص + صورة)، `presentation-from-topic`، `email-triage`.

### 3.4 توليد الصور جوه الشات (زي ChatGPT)

1. المستخدم يكتب "ارسم..." أو "عدّل الصورة دي".
2. `muse-ember-1.1` يستدعي `generate_image({ prompt, size, n })` أو `edit_image({ image_ref, prompt })` (اتجرّب: بيكتب Prompt إنجليزي مفصّل لوحده من طلب عربي).
3. الأداة تبعت حدث `tool-start` فالواجهة تعرض **مكان فاضي بتأثير تحميل (Skeleton) بنفس أبعاد الصورة**.
4. السيرفر يطلب `muse-image-2.0`، يرفع الناتج على Blob، ويرجّع `{ url, width, height, revised_prompt }`.
5. الواجهة تعرض الصورة بأزرار: تحميل، تعديل، نسخ متشابهة (Variations)، استخدام كمرجع.
6. أي صورة اتولّدت قبل كده في المحادثة بيبقى ليها `image_ref` عشان النموذج يقدر يعدّلها لاحقاً ("خليها بالليل").

---

## 4. قائمة الأدوات المستهدفة

| الأداة | الوصف | النموذج أو المكتبة | الأولوية |
|--------|-------|--------------------|----------|
| `web_search` | بحث مع مصادر | Responses + `web_search` | موجودة |
| `create_pdf/docx/xlsx/pptx` | إنشاء ملفات | المكتبات الحالية | موجودة |
| `generate_image` | توليد صورة | `muse-image-2.0` | P0 |
| `edit_image` | تعديل صورة مرفوعة أو مولّدة | `muse-image-2.0` edits | P0 |
| `web_fetch` | قراءة صفحة من رابط وتحويلها لـ Markdown | fetch + Readability | P1 |
| `read_file` | قراءة PDF وWord وExcel وCSV المرفوعة | `pdfjs-dist`، `mammoth`، `exceljs` | P1 |
| `memory_save` / `memory_search` | ذاكرة طويلة المدى للمستخدم | Postgres + pgvector | P1 |
| `todo_write` | خطة مهام ظاهرة للمستخدم أثناء المهام الطويلة | داخلي | P1 |
| `run_code` | تنفيذ Python/JS (تحليل بيانات، رسوم بيانية) | Vercel Sandbox | P2 |
| `generate_video` | فيديو قصير (Async + Polling) | `muse-video-2.0` | P2 |
| `transcribe_audio` | تحويل رسالة صوتية لنص | `muse-voice-transcribe-1.0` | P2 |
| `segment_image` | قص عنصر أو إزالة خلفية | `sam-3.1` | P3 |
| `load_skill` | تحميل تعليمات Skill | داخلي | P1 |
| MCP client | ربط Gmail وCalendar وDrive وغيرهم | `@modelcontextprotocol/sdk` | P3 |

---

## 5. خطة التنفيذ على مراحل

### المرحلة 0: إصلاحات فورية (يوم واحد)
- [ ] تغيير النموذج الافتراضي لـ `muse-ember-1.1` في كل الأماكن.
- [ ] استبدال `reasoning: { effort }` بـ `reasoning_effort` في طلبات Chat Completions.
- [ ] مستوى التفكير الافتراضي `low`.
- [ ] `export const maxDuration = 300` في الـ Route.
- [ ] Rate Limit بسيط على `/api/ai/chat` لما يستخدم مفتاح السيرفر.
- **معيار النجاح:** رسالة بدون إعدادات ترد رد حقيقي من أول مستوى، من غير Fallback.

### المرحلة 1: إعادة بناء الأساس (3–5 أيام)
- [ ] `src/lib/meta/client.ts`: عميل واحد (chat stream، responses، images، videos) مع Retry وTimeout وأخطاء واضحة.
- [ ] `src/lib/agent/loop.ts`: حلقة `runAgent` واحدة (Streaming، تنفيذ متوازي، 20 خطوة، إلغاء).
- [ ] `src/lib/agent/tools/*`: نقل الأدوات الحالية لواجهة `Tool` الجديدة.
- [ ] إلغاء `RESPONSE_CONTRACT`: رد Markdown، و `draft_email` يبقى Tool.
- [ ] Context Manager بحساب تقريبي للـ Tokens بدل `slice(-12)`.
- [ ] Tests (Vitest) للحلقة والأدوات بـ Mock.
- [ ] حذف الكود الميت: `meta.ts` القديم، و `TasksView`، و `fallback.ts` (أو تخليه للوضع التجريبي بس).
- **معيار النجاح:** نفس المزايا الحالية شغالة، و `meta.ts` القديم اتشال، والـ Tests ناجحة.

### المرحلة 2: الصور زي ChatGPT (3–4 أيام)
- [ ] Vercel Blob (أو Supabase Storage) لحفظ الصور والملفات وترجيع روابط.
- [ ] أداتا `generate_image` و `edit_image` على `muse-image-2.0`.
- [ ] مكوّن `ImageCard` في الشات: Skeleton أثناء التوليد، أزرار تحميل وتعديل وVariations.
- [ ] تمرير الصور المرفوعة والمولّدة كـ `image_ref` عشان التعديل المتتابع.
- [ ] حد يومي للصور لكل مستخدم (لأنها الأغلى).
- **معيار النجاح:** "ارسم قطة على القمر" تطلع صورة في الشات، و "خليها كرتون" تعدّل نفس الصورة.

### المرحلة 3: Skills وأدوات Claude (أسبوع)
- [ ] Skill Loader من `skills/*/SKILL.md` + أداة `load_skill`.
- [ ] `web_fetch`، و `read_file`، و `todo_write`.
- [ ] واجهة "خطوات الـ Agent": كل استدعاء أداة يظهر كسطر قابل للفتح (المدخلات والنتيجة)، زي Claude.
- [ ] Model Router: تصعيد لنموذج أقوى لو المستخدم اختار "تفكير عالي" أو المهمة طويلة (بعد مقارنة `muse-spark-1.3` و `muse-wonder-1.0`).

### المرحلة 4: ذاكرة وحسابات (أسبوع)
- [ ] تسجيل دخول (Supabase Auth أو Auth.js).
- [ ] نقل المحادثات من `localStorage` لـ Postgres.
- [ ] `memory_save` / `memory_search` بـ pgvector.
- [ ] تخزين مفتاح المستخدم مشفّر على السيرفر بدل المتصفح.

### المرحلة 5: وسائط متقدمة وتكاملات (حسب الأولوية)
- [ ] `run_code` على Vercel Sandbox (تحليل CSV ورسوم بيانية).
- [ ] `generate_video` بحالة Async ورسالة بتتحدث لما الفيديو يخلص.
- [ ] إدخال صوتي (`muse-voice-transcribe-1.0`)، وبعدها محادثة صوتية مباشرة.
- [ ] MCP client لربط Gmail وCalendar وDrive.

---

## 6. التحكم في التكلفة

- `muse-ember-1.1` افتراضي، و `reasoning_effort: "low"` افتراضي.
- Prompt Caching: خلي الـ System Prompt وتعريفات الأدوات ثابتة وفي أول الرسالة (الـ API بيرجع `cached_tokens`).
- وصف الـ Skills في الـ System Prompt سطر واحد بس، والتفاصيل بـ `load_skill`.
- نتائج الأدوات مختصرة قبل ما ترجع للنموذج.
- عدّاد استهلاك لكل مستخدم (Tokens + صور + ثواني فيديو) وحدود يومية.
- تسجيل `usage` من كل رد عشان تعرف التكلفة الحقيقية لكل محادثة.

## 7. أسئلة محتاجة قرار

1. التخزين: Vercel Blob ولا Supabase Storage؟ (لو هتستخدم Supabase للـ Auth والـ DB، الأسهل تخلي التخزين معاه.)
2. هل الموقع للعامة بمفتاح السيرفر، ولا كل مستخدم يجيب مفتاحه (BYOK)؟ ده بيحدد أولوية الـ Rate Limit وتسجيل الدخول.
3. نموذج التصعيد للمهام الصعبة: محتاجين نجرّب `muse-spark-1.3` و `muse-wonder-1.0` على نفس المهام ونقارن.
