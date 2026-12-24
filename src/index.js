const BOT_NAME = "NOVA";
const OWNER_IDS = new Set(["6238154276", "6317723940"]);
const DEFAULT_SETTINGS = {
  welcome: "به NOVA خوش آمدی 🌟\nاز منوی زیر می‌توانی حساب کاربری یا پشتیبانی را باز کنی.",
  supportText: "پیام خود را بنویس تا تیکت پشتیبانی ثبت شود.",
  about: "NOVA | ربات پشتیبانی و مدیریت کاربران",
  faq: "برای ارتباط با پشتیبانی، گزینه «پشتیبانی» را انتخاب کن."
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: BOT_NAME, mode: "managed", proxyFeatures: false });
    }
    if (url.pathname === "/setup-webhook" && request.method === "GET") {
      if (!env.BOT_TOKEN || !env.WEBHOOK_SECRET) return new Response("Worker configuration missing", { status: 503 });
      if (url.searchParams.get("key") !== env.WEBHOOK_SECRET) return new Response("Forbidden", { status: 403 });
      const webhookUrl = url.origin + "/webhook?secret=" + encodeURIComponent(env.WEBHOOK_SECRET);
      const result = await tg(env, "setWebhook", { url: webhookUrl, allowed_updates: ["message", "callback_query"] });
      return Response.json({ ok: true, result });
    }
    if (url.pathname !== "/webhook" || request.method !== "POST") return new Response(BOT_NAME);
    if (!env.BOT_TOKEN || !env.WEBHOOK_SECRET || !env.NOVA_KV) return new Response("Worker configuration missing", { status: 503 });
    if (url.searchParams.get("secret") !== env.WEBHOOK_SECRET) return new Response("Forbidden", { status: 403 });
    let update;
    try { update = await request.json(); } catch { return new Response("Bad JSON", { status: 400 }); }
    try {
      if (update.message) await onMessage(update.message, env);
      if (update.callback_query) await onCallback(update.callback_query, env);
    } catch (e) { console.error("Update failed:", e?.message || "unknown"); }
    return new Response("OK");
  }
};

const isOwner = id => OWNER_IDS.has(String(id));
const k = (prefix, id) => prefix + ":" + String(id);
async function tg(env, method, payload) {
  const r = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/" + method, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload)
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}
const send = (env, chat_id, text, extra = {}) => tg(env, "sendMessage", { chat_id, text, ...extra });
const get = async (env, key, fallback = null) => (await env.NOVA_KV.get(key, "json")) ?? fallback;
const put = (env, key, value) => env.NOVA_KV.put(key, JSON.stringify(value));
async function allKeys(env, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await env.NOVA_KV.list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
    out.push(...page.keys);
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out;
}
async function settings(env) { return { ...DEFAULT_SETTINGS, ...(await get(env, "settings", {})) }; }

function home(owner) {
  return { keyboard: [
    [{ text: "👤 حساب کاربری" }, { text: "🎫 پشتیبانی" }],
    [{ text: "❓ راهنما" }, { text: "ℹ️ درباره ربات" }],
    ...(owner ? [[{ text: "⚙️ پنل مدیریت" }]] : [])
  ], resize_keyboard: true };
}
function adminHome() {
  return { inline_keyboard: [
    [{ text: "📊 آمار و گزارش", callback_data: "adm:stats" }],
    [{ text: "👥 مدیریت کاربران", callback_data: "adm:users:0" }],
    [{ text: "🎫 مدیریت تیکت‌ها", callback_data: "adm:tickets:0" }],
    [{ text: "📢 ارسال اطلاعیه", callback_data: "adm:broadcast" }],
    [{ text: "📝 تنظیم پیام‌ها", callback_data: "adm:messages" }],
    [{ text: "⬅️ بستن پنل", callback_data: "adm:close" }]
  ] };
}
function messagesMenu() {
  return { inline_keyboard: [
    [{ text: "متن خوشامد", callback_data: "adm:edit:welcome" }],
    [{ text: "متن پشتیبانی", callback_data: "adm:edit:supportText" }],
    [{ text: "متن راهنما", callback_data: "adm:edit:faq" }],
    [{ text: "متن درباره ربات", callback_data: "adm:edit:about" }],
    [{ text: "⬅️ بازگشت", callback_data: "adm:home" }]
  ] };
}
async function register(env, from) {
  const id = String(from.id);
  let user = await get(env, k("user", id));
  if (!user) user = { id, firstName: from.first_name || "", lastName: from.last_name || "", username: from.username || "", joinedAt: Date.now(), lastSeenAt: Date.now(), blocked: false };
  else {
    user.firstName = from.first_name || user.firstName || "";
    user.lastName = from.last_name || user.lastName || "";
    user.username = from.username || user.username || "";
    user.lastSeenAt = Date.now();
  }
  await put(env, k("user", id), user);
  return user;
}
function userLabel(u) {
  return (u.firstName || "بدون نام") + (u.username ? " @" + u.username : "") + " | " + u.id;
}
async function onMessage(m, env) {
  if (!m.from || !m.chat) return;
  const uid = String(m.from.id), chat = m.chat.id, text = String(m.text || "").trim();
  if (!text) return;
  const user = await register(env, m.from);
  if (user.blocked && !isOwner(uid)) return send(env, chat, "دسترسی این حساب غیرفعال شده است.");
  const cfg = await settings(env);

  if (text === "/start" || text === "⬅️ منوی اصلی") {
    await env.NOVA_KV.delete(k("state", uid));
    return send(env, chat, cfg.welcome, { reply_markup: home(isOwner(uid)) });
  }
  if (text === "/cancel") {
    await env.NOVA_KV.delete(k("state", uid));
    return send(env, chat, "عملیات لغو شد.", { reply_markup: home(isOwner(uid)) });
  }
  if (text === "👤 حساب کاربری" || text === "/profile") {
    return send(env, chat,
      "👤 حساب کاربری\n\nنام: " + [user.firstName, user.lastName].filter(Boolean).join(" ") +
      "\nنام کاربری: " + (user.username ? "@" + user.username : "ندارد") +
      "\nشناسه تلگرام: " + uid +
      "\nوضعیت: " + (user.blocked ? "غیرفعال" : "فعال") +
      "\nنوع دسترسی: " + (isOwner(uid) ? "مدیر" : "کاربر"),
      { reply_markup: home(isOwner(uid)) });
  }
  if (text === "🎫 پشتیبانی" || text === "/support") {
    await put(env, k("state", uid), { type: "ticket" });
    return send(env, chat, cfg.supportText + "\n\nبرای لغو /cancel را بفرست.");
  }
  if (text === "❓ راهنما") return send(env, chat, cfg.faq, { reply_markup: home(isOwner(uid)) });
  if (text === "ℹ️ درباره ربات") return send(env, chat, cfg.about, { reply_markup: home(isOwner(uid)) });

  if (text === "⚙️ پنل مدیریت" || text === "/admin") {
    if (!isOwner(uid)) return send(env, chat, "این بخش فقط برای مدیران فعال است.");
    return send(env, chat, "⚙️ پنل مدیریت NOVA\nبخش موردنظر را انتخاب کن:", { reply_markup: adminHome() });
  }

  if (text.startsWith("/user ")) {
    if (!isOwner(uid)) return send(env, chat, "دسترسی ندارید.");
    const target = text.split(/\s+/)[1];
    if (!/^\d+$/.test(target || "")) return send(env, chat, "فرمت: /user شناسه_عددی");
    const u = await get(env, k("user", target));
    if (!u) return send(env, chat, "کاربر پیدا نشد.");
    return send(env, chat, "👤 پرونده کاربر\n" + userLabel(u) +
      "\nثبت‌نام: " + new Date(u.joinedAt).toLocaleString("fa-IR") +
      "\nآخرین فعالیت: " + new Date(u.lastSeenAt || u.joinedAt).toLocaleString("fa-IR") +
      "\nوضعیت: " + (u.blocked ? "مسدود" : "فعال") +
      "\n\nدستورها:\n/block " + target + "\n/unblock " + target);
  }
  if (text.startsWith("/block ") || text.startsWith("/unblock ")) {
    if (!isOwner(uid)) return send(env, chat, "دسترسی ندارید.");
    const [cmd, target] = text.split(/\s+/);
    if (!/^\d+$/.test(target || "")) return send(env, chat, "شناسه عددی کاربر را وارد کن.");
    if (isOwner(target)) return send(env, chat, "تغییر وضعیت مدیر مجاز نیست.");
    const u = await get(env, k("user", target));
    if (!u) return send(env, chat, "کاربر پیدا نشد.");
    u.blocked = cmd === "/block";
    await put(env, k("user", target), u);
    return send(env, chat, u.blocked ? "کاربر مسدود شد." : "مسدودیت کاربر برداشته شد.");
  }
  if (text.startsWith("/reply ")) {
    if (!isOwner(uid)) return send(env, chat, "دسترسی ندارید.");
    const match = text.match(/^\/reply\s+(\d+)\s+([\s\S]+)$/);
    if (!match) return send(env, chat, "فرمت: /reply شماره_تیکت متن_پاسخ");
    const ticket = await get(env, k("ticket", match[1]));
    if (!ticket) return send(env, chat, "تیکت پیدا نشد.");
    await send(env, Number(ticket.userId), "📩 پاسخ پشتیبانی به تیکت #" + ticket.id + ":\n\n" + match[2]);
    ticket.status = "answered"; ticket.answer = match[2]; ticket.answeredAt = Date.now();
    await put(env, k("ticket", match[1]), ticket);
    return send(env, chat, "پاسخ برای کاربر ارسال شد.");
  }

  const state = await get(env, k("state", uid));
  if (state?.type === "ticket") {
    const next = Number((await env.NOVA_KV.get("ticket:counter")) || "0") + 1;
    await env.NOVA_KV.put("ticket:counter", String(next));
    const ticket = { id: next, userId: uid, username: user.username || "", name: user.firstName || "", message: text, status: "open", createdAt: Date.now() };
    await put(env, k("ticket", next), ticket);
    await env.NOVA_KV.delete(k("state", uid));
    for (const ownerId of OWNER_IDS) {
      try { await send(env, Number(ownerId), "🎫 تیکت جدید #" + next + "\n" + userLabel(user) + "\n\n" + text + "\n\nپاسخ: /reply " + next + " متن پاسخ"); } catch {}
    }
    return send(env, chat, "تیکت شما با شماره #" + next + " ثبت شد. پاسخ از همین ربات ارسال می‌شود.", { reply_markup: home(isOwner(uid)) });
  }
  if (state?.type === "broadcast" && isOwner(uid)) {
    await env.NOVA_KV.delete(k("state", uid));
    const keys = await allKeys(env, "user:");
    let sent = 0, failed = 0;
    for (const item of keys) {
      const target = item.name.slice(5);
      const u = await get(env, item.name);
      if (!u || u.blocked) continue;
      try { await send(env, Number(target), "📢 اطلاعیه NOVA\n\n" + text); sent++; }
      catch { failed++; }
    }
    return send(env, chat, "ارسال اطلاعیه تمام شد.\nموفق: " + sent + "\nناموفق: " + failed);
  }
  if (state?.type === "edit" && isOwner(uid)) {
    cfg[state.field] = text;
    await put(env, "settings", cfg);
    await env.NOVA_KV.delete(k("state", uid));
    return send(env, chat, "متن ذخیره شد.", { reply_markup: home(true) });
  }
  return send(env, chat, "از منوی پایین استفاده کن یا /start را بزن.", { reply_markup: home(isOwner(uid)) });
}

async function onCallback(q, env) {
  const chat = q.message?.chat?.id, uid = String(q.from.id), data = String(q.data || "");
  await tg(env, "answerCallbackQuery", { callback_query_id: q.id });
  if (!isOwner(uid)) return send(env, chat, "دسترسی ندارید.");
  if (data === "adm:close") return send(env, chat, "پنل مدیریت بسته شد.", { reply_markup: home(true) });
  if (data === "adm:home") return send(env, chat, "⚙️ پنل مدیریت NOVA", { reply_markup: adminHome() });
  if (data === "adm:stats") {
    const users = await allKeys(env, "user:");
    const tickets = await allKeys(env, "ticket:");
    let open = 0, answered = 0;
    for (const item of tickets) {
      if (item.name === "ticket:counter") continue;
      const t = await get(env, item.name);
      if (t?.status === "open") open++;
      if (t?.status === "answered") answered++;
    }
    const blocked = (await Promise.all(users.map(x => get(env, x.name)))).filter(x => x?.blocked).length;
    return send(env, chat, "📊 گزارش NOVA\n\nکاربران: " + users.length +
      "\nکاربران مسدود: " + blocked + "\nکل تیکت‌ها: " + (tickets.length - (tickets.some(x => x.name === "ticket:counter") ? 1 : 0)) +
      "\nتیکت‌های باز: " + open + "\nپاسخ‌داده‌شده: " + answered,
      { reply_markup: { inline_keyboard: [[{ text: "⬅️ بازگشت", callback_data: "adm:home" }]] } });
  }
  if (data.startsWith("adm:users:")) {
    const page = Math.max(0, Number(data.split(":")[2]) || 0);
    const users = await allKeys(env, "user:");
    const slice = users.slice().reverse().slice(page * 8, page * 8 + 8);
    const rows = [];
    for (const item of slice) {
      const u = await get(env, item.name);
      if (u) rows.push([{ text: (u.blocked ? "⛔ " : "👤 ") + (u.firstName || u.id), callback_data: "adm:user:" + u.id }]);
    }
    const nav = [];
    if (page > 0) nav.push({ text: "قبلی", callback_data: "adm:users:" + (page - 1) });
    if ((page + 1) * 8 < users.length) nav.push({ text: "بعدی", callback_data: "adm:users:" + (page + 1) });
    if (nav.length) rows.push(nav);
    rows.push([{ text: "⬅️ بازگشت", callback_data: "adm:home" }]);
    return send(env, chat, "👥 کاربران ثبت‌شده | صفحه " + (page + 1), { reply_markup: { inline_keyboard: rows } });
  }
  if (data.startsWith("adm:user:")) {
    const id = data.split(":")[2], u = await get(env, k("user", id));
    if (!u) return send(env, chat, "کاربر پیدا نشد.");
    return send(env, chat, "👤 پرونده کاربر\n" + userLabel(u) +
      "\nوضعیت: " + (u.blocked ? "مسدود" : "فعال") +
      "\nثبت‌نام: " + new Date(u.joinedAt).toLocaleString("fa-IR"),
      { reply_markup: { inline_keyboard: [
        [{ text: u.blocked ? "رفع مسدودیت" : "مسدود کردن", callback_data: "adm:toggle:" + id }],
        [{ text: "⬅️ فهرست کاربران", callback_data: "adm:users:0" }]
      ] } });
  }
  if (data.startsWith("adm:toggle:")) {
    const id = data.split(":")[2];
    if (isOwner(id)) return send(env, chat, "تغییر وضعیت مدیر مجاز نیست.");
    const u = await get(env, k("user", id));
    if (!u) return send(env, chat, "کاربر پیدا نشد.");
    u.blocked = !u.blocked;
    await put(env, k("user", id), u);
    return send(env, chat, u.blocked ? "کاربر مسدود شد." : "مسدودیت کاربر برداشته شد.", {
      reply_markup: { inline_keyboard: [[{ text: "⬅️ فهرست کاربران", callback_data: "adm:users:0" }]] }
    });
  }
  if (data.startsWith("adm:tickets:")) {
    const page = Math.max(0, Number(data.split(":")[2]) || 0);
    const keys = (await allKeys(env, "ticket:")).filter(x => x.name !== "ticket:counter").reverse();
    const slice = keys.slice(page * 8, page * 8 + 8), rows = [];
    for (const item of slice) {
      const t = await get(env, item.name);
      if (t) rows.push([{ text: (t.status === "open" ? "🟠 " : "🟢 ") + "#" + t.id + " | " + (t.name || t.userId), callback_data: "adm:ticket:" + t.id }]);
    }
    const nav = [];
    if (page > 0) nav.push({ text: "قبلی", callback_data: "adm:tickets:" + (page - 1) });
    if ((page + 1) * 8 < keys.length) nav.push({ text: "بعدی", callback_data: "adm:tickets:" + (page + 1) });
    if (nav.length) rows.push(nav);
    rows.push([{ text: "⬅️ بازگشت", callback_data: "adm:home" }]);
    return send(env, chat, "🎫 فهرست تیکت‌ها", { reply_markup: { inline_keyboard: rows } });
  }
  if (data.startsWith("adm:ticket:")) {
    const id = data.split(":")[2], t = await get(env, k("ticket", id));
    if (!t) return send(env, chat, "تیکت پیدا نشد.");
    return send(env, chat, "🎫 تیکت #" + t.id + "\nکاربر: " + (t.name || "—") + " | " + t.userId +
      "\nوضعیت: " + t.status + "\n\nپیام:\n" + t.message +
      (t.answer ? "\n\nپاسخ:\n" + t.answer : "") +
      "\n\nبرای پاسخ:\n/reply " + t.id + " متن پاسخ",
      { reply_markup: { inline_keyboard: [[{ text: "⬅️ فهرست تیکت‌ها", callback_data: "adm:tickets:0" }]] } });
  }
  if (data === "adm:broadcast") {
    await put(env, k("state", uid), { type: "broadcast" });
    return send(env, chat, "متن اطلاعیه را ارسال کن تا برای کاربران فعال فرستاده شود.\nبرای لغو /cancel");
  }
  if (data === "adm:messages") return send(env, chat, "📝 تنظیم پیام‌ها", { reply_markup: messagesMenu() });
  if (data.startsWith("adm:edit:")) {
    const field = data.split(":")[2];
    if (!["welcome", "supportText", "faq", "about"].includes(field)) return;
    await put(env, k("state", uid), { type: "edit", field });
    return send(env, chat, "متن جدید را ارسال کن.\nبرای لغو /cancel");
  }
}
