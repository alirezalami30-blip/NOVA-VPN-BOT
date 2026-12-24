const TEST_HOURS = 48;
const DEMO_QUOTA_GB = 100;
const BOT_NAME = "NOVA VPN BOT";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: BOT_NAME, mode: "demo", testHours: TEST_HOURS });
    }
    if (url.pathname !== "/webhook" || request.method !== "POST") return new Response(BOT_NAME);
    if (!env.BOT_TOKEN || !env.NOVA_KV || !env.WEBHOOK_SECRET) return new Response("Worker configuration missing", { status: 503 });
    if (url.searchParams.get("secret") !== env.WEBHOOK_SECRET) return new Response("Forbidden", { status: 403 });

    let update;
    try { update = await request.json(); } catch { return new Response("Bad JSON", { status: 400 }); }
    try {
      if (update.callback_query) await handleCallback(update.callback_query, env);
      else if (update.message) await handleMessage(update.message, env);
    } catch (error) {
      console.error("Update handling failed:", error?.message || "unknown");
    }
    return new Response("OK");
  },
};

function isOwner(id, env) {
  return String(env.OWNER_IDS || "6238154276,6317723940").split(",").map(x => x.trim()).includes(String(id));
}
async function tg(env, method, payload) {
  const response = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/" + method, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}
async function say(env, chatId, text, extra = {}) {
  return tg(env, "sendMessage", { chat_id: chatId, text, ...extra });
}
async function getPool(env, protocol) {
  return (await env.NOVA_KV.get("pool:" + protocol, "json")) || [];
}
async function savePool(env, protocol, pool) {
  await env.NOVA_KV.put("pool:" + protocol, JSON.stringify(pool));
}
function menu() {
  return { inline_keyboard: [
    [{ text: "دریافت WireGuard آزمایشی", callback_data: "get:wg" }],
    [{ text: "دریافت VLESS آزمایشی", callback_data: "get:vless" }],
    [{ text: "اشتراک‌های من", callback_data: "mine" }],
  ] };
}
async function handleMessage(message, env) {
  const chatId = message.chat.id;
  const userId = String(message.from.id);
  const text = String(message.text || "").trim();
  if (!text) return;
  if (text === "/start") {
    return say(env, chatId, "سلام! به " + BOT_NAME + " خوش آمدی.\nاین نسخه صرفاً آزمایشی است؛ پرداخت و فروش غیرفعال است.\nاعتبار هر کانفیگ: ۴۸ ساعت.", { reply_markup: menu() });
  }
  if (text === "/mine") return showMine(env, chatId, userId);

  if (text === "/pool" || text.startsWith("/addwg") || text.startsWith("/addvless")) {
    if (!isOwner(userId, env)) return say(env, chatId, "این دستور فقط برای مالک‌های ربات فعال است.");
    if (text === "/pool") {
      const pools = await Promise.all([getPool(env, "wg"), getPool(env, "vless")]);
      const free = p => p.filter(x => !x.assignedTo).length;
      return say(env, chatId, "موجودی آزاد دمو:\nWireGuard: " + free(pools[0]) + "\nVLESS: " + free(pools[1]));
    }
    const firstLine = text.split("\n", 1)[0];
    const config = text.slice(firstLine.length).trim();
    const parts = firstLine.trim().split(/\s+/);
    const command = parts[0];
    const protocol = command === "/addwg" ? "wg" : "vless";
    const quotaGb = Math.max(1, Math.min(1000, Number(parts[1]) || DEMO_QUOTA_GB));
    if (!config) return say(env, chatId, "فرمت صحیح:\n" + command + " 100\nسپس متن کانفیگ را در خط بعد قرار بده.");
    if (protocol === "vless" && !config.startsWith("vless://")) return say(env, chatId, "برای VLESS باید آدرس vless:// وارد کنی.");
    if (protocol === "wg" && !/\[Interface\]/i.test(config)) return say(env, chatId, "متن WireGuard معتبر نیست؛ بخش [Interface] پیدا نشد.");
    const pool = await getPool(env, protocol);
    pool.push({ id: crypto.randomUUID(), protocol, config, quotaGb, createdAt: Date.now(), assignedTo: null, assignedAt: null, expiresAt: null });
    await savePool(env, protocol, pool);
    return say(env, chatId, "کانفیگ " + protocol.toUpperCase() + " به مخزن آزمایشی اضافه شد. برچسب حجم: " + quotaGb + " GB.\nتوجه: حجم روی سرور اعمال نمی‌شود.");
  }
  return say(env, chatId, "برای شروع /start را بزن.");
}
async function handleCallback(query, env) {
  const chatId = query.message.chat.id;
  const userId = String(query.from.id);
  await tg(env, "answerCallbackQuery", { callback_query_id: query.id });
  if (query.data === "mine") return showMine(env, chatId, userId);
  if (query.data === "get:wg" || query.data === "get:vless") {
    return allocate(env, chatId, userId, query.data.endsWith("wg") ? "wg" : "vless");
  }
}
async function allocate(env, chatId, userId, protocol) {
  const pool = await getPool(env, protocol);
  const item = pool.find(x => !x.assignedTo);
  if (!item) return say(env, chatId, "فعلاً کانفیگ آزمایشی " + protocol.toUpperCase() + " موجود نیست.", { reply_markup: menu() });
  const now = Date.now();
  item.assignedTo = userId;
  item.assignedAt = now;
  item.expiresAt = now + TEST_HOURS * 3600000;
  await savePool(env, protocol, pool);
  await env.NOVA_KV.put("lease:" + userId + ":" + item.id, JSON.stringify({
    id: item.id, protocol, quotaGb: item.quotaGb, assignedAt: now, expiresAt: item.expiresAt,
  }), { expirationTtl: TEST_HOURS * 3600 + 86400 });
  return say(env, chatId,
    "کانفیگ آزمایشی " + protocol.toUpperCase() + " اختصاص داده شد.\nاعتبار: ۴۸ ساعت از همین لحظه\nبرچسب حجم: " + item.quotaGb + " GB (نمایشی؛ محدودیت واقعی سرور نیست)\n\n" + item.config + "\n\nبرای مشاهده وضعیت: /mine",
    { reply_markup: menu() });
}
async function showMine(env, chatId, userId) {
  const keys = await env.NOVA_KV.list({ prefix: "lease:" + userId + ":" });
  if (!keys.keys.length) return say(env, chatId, "اشتراک آزمایشی فعالی ثبت نشده است.", { reply_markup: menu() });
  const now = Date.now();
  const lines = [];
  for (const key of keys.keys) {
    const lease = await env.NOVA_KV.get(key.name, "json");
    if (!lease) continue;
    const remaining = lease.expiresAt - now;
    if (remaining <= 0) lines.push(lease.protocol.toUpperCase() + ": منقضی شده");
    else lines.push(lease.protocol.toUpperCase() + ": فعال — حدود " + Math.ceil(remaining / 3600000) + " ساعت باقی‌مانده — " + lease.quotaGb + " GB (نمایشی)");
  }
  return say(env, chatId, lines.length ? lines.join("\n") : "اشتراک آزمایشی فعالی ثبت نشده است.", { reply_markup: menu() });
}
