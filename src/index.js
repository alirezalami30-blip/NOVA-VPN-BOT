const BOT_NAME = "NOVA | نسخه آزمایشی";
const OWNER_IDS = new Set(["6238154276", "6317723940"]);
const DEFAULT_SETTINGS = {
  welcome: "به NOVA خوش آمدی 🌟\nاین نسخه آزمایشی برای بررسی امکانات عمومی ربات است.",
  supportText: "پیام خود را بنویس تا یک تیکت پشتیبانی برایت ثبت شود.",
  about: "NOVA — نسخه آزمایشی\nامکانات اتصال و فروش در این نسخه غیرفعال است."
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: BOT_NAME, mode: "demo", proxyFeatures: false });
    }
    if (url.pathname === "/setup-webhook" && request.method === "GET") {
      if (!env.BOT_TOKEN || !env.WEBHOOK_SECRET) return new Response("Worker configuration missing", { status: 503 });
      if (url.searchParams.get("key") !== env.WEBHOOK_SECRET) return new Response("Forbidden", { status: 403 });
      const webhookUrl = url.origin + "/webhook?secret=" + encodeURIComponent(env.WEBHOOK_SECRET);
      const r = await tg(env, "setWebhook", { url: webhookUrl, allowed_updates: ["message", "callback_query"] });
      return Response.json({ ok: true, result: r });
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
const key = (prefix, id) => prefix + ":" + String(id);
async function tg(env, method, payload) {
  const r = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/" + method, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload)
  });
  const data = await r.json();
  if (!r.ok || !data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}
const send = (env, chat_id, text, extra = {}) => tg(env, "sendMessage", { chat_id, text, ...extra });
const get = async (env, k, fallback = null) => (await env.NOVA_KV.get(k, "json")) ?? fallback;
const put = (env, k, value) => env.NOVA_KV.put(k, JSON.stringify(value));
const settings = async env => ({ ...DEFAULT_SETTINGS, ...(await get(env, "settings", {})) });
function home(owner) {
  return { keyboard: [
    [{ text: "👤 حساب کاربری" }, { text: "🎫 پشتیبانی" }],
    [{ text: "ℹ️ درباره ربات" }],
    ...(owner ? [[{ text: "⚙️ مدیریت آزمایشی" }]] : [])
  ], resize_keyboard: true };
}
function adminMenu() {
  return { inline_keyboard: [
    [{ text: "📊 آمار کاربران", callback_data: "adm:stats" }, { text: "🎫 تیکت‌های باز", callback_data: "adm:tickets" }],
    [{ text: "👥 آخرین کاربران", callback_data: "adm:users" }, { text: "📝 متن خوشامد", callback_data: "adm:welcome" }],
    [{ text: "📣 پیام راهنما", callback_data: "adm:about" }]
  ] };
}
async function register(env, user) {
  const id = String(user.id);
  const old = await get(env, key("user", id));
  if (!old) await put(env, key("user", id), {
    id, firstName: user.first_name || "", username: user.username || "",
    joinedAt: Date.now(), blocked: false
  });
  else {
    old.firstName = user.first_name || old.firstName;
    old.username = user.username || old.username;
    await put(env, key("user", id), old);
  }
  return get(env, key("user", id));
}
async function onMessage(m, env) {
  if (!m.from || !m.chat) return;
  const uid = String(m.from.id), chat = m.chat.id, text = String(m.text || "").trim();
  if (!text) return;
  const user = await register(env, m.from);
  if (user.blocked && !isOwner(uid)) return send(env, chat, "دسترسی این حساب به نسخه آزمایشی غیرفعال شده است.");
  const s = await settings(env);

  if (text === "/start" || text === "⬅️ منوی اصلی") {
    await env.NOVA_KV.delete(key("state", uid));
    return send(env, chat, s.welcome, { reply_markup: home(isOwner(uid)) });
  }
  if (text === "👤 حساب کاربری" || text === "/profile") {
    return send(env, chat,
      "👤 حساب کاربری\n\nنام: " + (user.firstName || "—") +
      "\nنام کاربری: " + (user.username ? "@" + user.username : "ندارد") +
      "\nشناسه تلگرام: " + uid +
      "\nوضعیت: " + (user.blocked ? "مسدود" : "فعال") +
      "\nنوع حساب: " + (isOwner(uid) ? "مدیر" : "کاربر"),
      { reply_markup: home(isOwner(uid)) });
  }
  if (text === "ℹ️ درباره ربات") return send(env, chat, s.about, { reply_markup: home(isOwner(uid)) });
  if (text === "🎫 پشتیبانی" || text === "/support") {
    await put(env, key("state", uid), { type: "ticket" });
    return send(env, chat, s.supportText + "\n\nبرای لغو، /cancel را بفرست.");
  }
  if (text === "/cancel") {
    await env.NOVA_KV.delete(key("state", uid));
    return send(env, chat, "عملیات لغو شد.", { reply_markup: home(isOwner(uid)) });
  }
  if (text === "⚙️ مدیریت آزمایشی" || text === "/admin") {
    if (!isOwner(uid)) return send(env, chat, "این بخش فقط برای مدیران فعال است.");
    return send(env, chat, "پنل مدیریت نسخه آزمایشی", { reply_markup: adminMenu() });
  }
  if (text.startsWith("/reply ")) {
    if (!isOwner(uid)) return send(env, chat, "دسترسی ندارید.");
    const match = text.match(/^\/reply\s+(\d+)\s+([\s\S]+)$/);
    if (!match) return send(env, chat, "فرمت: /reply شماره_تیکت متن_پاسخ");
    const ticket = await get(env, key("ticket", match[1]));
    if (!ticket) return send(env, chat, "تیکت پیدا نشد.");
    await send(env, Number(ticket.userId), "پاسخ پشتیبانی به تیکت #" + ticket.id + ":\n\n" + match[2]);
    ticket.status = "answered"; ticket.answer = match[2]; ticket.answeredAt = Date.now();
    await put(env, key("ticket", match[1]), ticket);
    return send(env, chat, "پاسخ برای کاربر ارسال شد.");
  }
  if (text.startsWith("/block ") || text.startsWith("/unblock ")) {
    if (!isOwner(uid)) return send(env, chat, "دسترسی ندارید.");
    const parts = text.split(/\s+/), target = parts[1];
    if (!target || !/^\d+$/.test(target)) return send(env, chat, "شناسه عددی کاربر را وارد کن.");
    const targetUser = await get(env, key("user", target));
    if (!targetUser) return send(env, chat, "کاربر پیدا نشد.");
    if (isOwner(target)) return send(env, chat, "مسدودسازی مدیر مجاز نیست.");
    targetUser.blocked = parts[0] === "/block";
    await put(env, key("user", target), targetUser);
    return send(env, chat, targetUser.blocked ? "کاربر مسدود شد." : "مسدودیت کاربر برداشته شد.");
  }

  const state = await get(env, key("state", uid));
  if (state?.type === "adm:welcome" || state?.type === "adm:about") {
    if (!isOwner(uid)) return send(env, chat, "دسترسی ندارید.");
    const cfg = await settings(env);
    if (state.type === "adm:welcome") cfg.welcome = text;
    else cfg.about = text;
    await put(env, "settings", cfg);
    await env.NOVA_KV.delete(key("state", uid));
    return send(env, chat, "متن با موفقیت ذخیره شد.", { reply_markup: home(true) });
  }
  if (state?.type === "ticket") {
    const id = String((await env.NOVA_KV.get("ticket:counter")) || "0");
    const next = Number(id) + 1;
    await env.NOVA_KV.put("ticket:counter", String(next));
    const ticket = { id: next, userId: uid, username: user.username || "", name: user.firstName || "", message: text, status: "open", createdAt: Date.now() };
    await put(env, key("ticket", next), ticket);
    await env.NOVA_KV.delete(key("state", uid));
    for (const ownerId of OWNER_IDS) {
      try { await send(env, Number(ownerId), "🎫 تیکت جدید #" + next + "\nکاربر: " + ticket.name + " (" + uid + ")\nپیام:\n" + text + "\n\nپاسخ: /reply " + next + " متن پاسخ"); } catch {}
    }
    return send(env, chat, "تیکت شما با شماره #" + next + " ثبت شد. پاسخ از همین ربات ارسال می‌شود.", { reply_markup: home(isOwner(uid)) });
  }
  return send(env, chat, "از منوی پایین استفاده کن یا /start را بزن.", { reply_markup: home(isOwner(uid)) });
}
async function onCallback(q, env) {
  const chat = q.message?.chat?.id, uid = String(q.from.id), data = String(q.data || "");
  await tg(env, "answerCallbackQuery", { callback_query_id: q.id });
  if (!isOwner(uid)) return send(env, chat, "دسترسی ندارید.");
  if (data === "adm:stats") {
    const users = await env.NOVA_KV.list({ prefix: "user:" });
    const tickets = await env.NOVA_KV.list({ prefix: "ticket:" });
    let open = 0;
    for (const item of tickets.keys) {
      if (item.name === "ticket:counter") continue;
      const t = await get(env, item.name);
      if (t?.status === "open") open++;
    }
    return send(env, chat, "📊 آمار نسخه آزمایشی\nکاربران ثبت‌شده: " + users.keys.length + "\nتیکت‌های باز: " + open);
  }
  if (data === "adm:tickets") {
    const result = await env.NOVA_KV.list({ prefix: "ticket:" });
    const rows = [];
    for (const item of result.keys) {
      if (item.name === "ticket:counter") continue;
      const t = await get(env, item.name);
      if (t?.status === "open") rows.push("#" + t.id + " | " + t.name + " | " + t.message.slice(0, 100));
    }
    return send(env, chat, rows.slice(-20).join("\n") || "تیکت بازی وجود ندارد.");
  }
  if (data === "adm:users") {
    const result = await env.NOVA_KV.list({ prefix: "user:" });
    const rows = [];
    for (const item of result.keys.slice(-15)) {
      const u = await get(env, item.name);
      if (u) rows.push(u.id + " | " + (u.firstName || "بدون نام") + " | " + (u.blocked ? "مسدود" : "فعال"));
    }
    return send(env, chat, rows.join("\n") || "هنوز کاربری ثبت نشده است.");
  }
  if (data === "adm:welcome" || data === "adm:about") {
    await put(env, key("state", uid), { type: data });
    return send(env, chat, "متن جدید را ارسال کن. برای لغو /cancel");
  }
}
