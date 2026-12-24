const TEST_HOURS = 48;
const BOT_NAME = "NOVA VPN BOT";
const OWNER_DEFAULTS = "6238154276,6317723940";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ok:true,service:BOT_NAME,mode:"demo",testHours:TEST_HOURS});
    if (url.pathname !== "/webhook" || request.method !== "POST") return new Response(BOT_NAME);
    if (!env.BOT_TOKEN || !env.NOVA_KV || !env.WEBHOOK_SECRET) return new Response("Worker configuration missing",{status:503});
    if (url.searchParams.get("secret") !== env.WEBHOOK_SECRET) return new Response("Forbidden",{status:403});
    let update;
    try { update = await request.json(); } catch { return new Response("Bad JSON",{status:400}); }
    try {
      if (update.callback_query) await handleCallback(update.callback_query,env);
      else if (update.message) await handleMessage(update.message,env);
    } catch (e) { console.error("Update failed",e?.message || "unknown"); }
    return new Response("OK");
  }
};

function owners(env) { return String(env.OWNER_IDS || OWNER_DEFAULTS).split(",").map(x=>x.trim()).filter(Boolean); }
function isOwner(id,env) { return owners(env).includes(String(id)); }
async function tg(env,method,payload) {
  const r=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
  const d=await r.json(); if(!r.ok || !d.ok) throw new Error(d.description || "Telegram API error"); return d.result;
}
async function say(env,chatId,text,extra={}) { return tg(env,"sendMessage",{chat_id:chatId,text,...extra}); }
const mainMenu = (owner=false) => ({keyboard:[
  [{text:"🛡 وایرگارد حجمی"},{text:"♾ وایرگارد نامحدود"}],
  [{text:"🚀 VLESS / v2ray"},{text:"🧪 اشتراک تست ۴۸ ساعته"}],
  [{text:"👤 اشتراک‌های من"},{text:"📊 حساب کاربری"}],
  [{text:"🎧 پشتیبانی"}],
  ...(owner?[[{text:"⚙️ مدیریت کانفیگ‌ها"}]]:[])
],resize_keyboard:true});
async function pool(env,p) { return (await env.NOVA_KV.get("pool:"+p,"json")) || []; }
async function savePool(env,p,a) { await env.NOVA_KV.put("pool:"+p,JSON.stringify(a)); }
function parseMeta(line,protocol) {
  const p=line.split("|").map(x=>x.trim());
  return {title:p[0] || (protocol==="wg"?"WireGuard":"VLESS"),category:p[1] || (protocol==="wg"?"وایرگارد حجمی":"VLESS"),quotaGb:(p[2]==="نامحدود"?"نامحدود":Math.max(1,Math.min(100000,Number(p[2])||100))),hours:Math.max(1,Math.min(8760,Number(p[3])||48)),description:p[4]||"کانفیگ آزمایشی"};
}
function helpAdmin() {
 return "مدیریت دستی کانفیگ‌ها\n\n"+
 "افزودن WireGuard:\n/addwg نام|دسته|حجم‌گیگ|مدت‌ساعت|توضیحات\n[متن کامل کانفیگ در خط بعد]\n\n"+
 "افزودن VLESS:\n/addvless نام|دسته|حجم‌گیگ|مدت‌ساعت|توضیحات\n[vless://...]\n\n"+
 "ویرایش:\n/edit شناسه فیلد|مقدار\nفیلدها: title, category, quotaGb, hours, description, config\n"+
 "حذف: /del شناسه\nموجودی: /pool\nراهنما: /admin";
}
async function handleMessage(m,env) {
 const chat=m.chat.id, uid=String(m.from.id), t=String(m.text||"").trim();
 if(!t) return;
 if(t==="/start") return say(env,chat,"به "+BOT_NAME+" خوش آمدی.\nنسخه دمو؛ پرداخت و فروش غیرفعال است.\nاعتبار تست پیش‌فرض: ۴۸ ساعت.",{reply_markup:mainMenu(isOwner(uid,env))});
 if(t==="/admin" || t==="⚙️ مدیریت کانفیگ‌ها") {
   if(!isOwner(uid,env)) return say(env,chat,"این بخش فقط برای دو مالک اصلی فعال است.");
   return say(env,chat,helpAdmin(),{reply_markup:mainMenu(true)});
 }
 if(t==="/mine" || t==="👤 اشتراک‌های من") return showMine(env,chat,uid);
 if(t==="📊 حساب کاربری") return say(env,chat,"شناسه تلگرام: "+uid+"\nنوع حساب: "+(isOwner(uid,env)?"مالک اصلی":"کاربر"),{reply_markup:mainMenu(isOwner(uid,env))});
 if(t==="🎧 پشتیبانی") return say(env,chat,"برای پشتیبانی، پیام خود را همین‌جا ارسال کن. (نسخه دمو)",{reply_markup:mainMenu(isOwner(uid,env))});
 if(t==="🧪 اشتراک تست ۴۸ ساعته") return say(env,chat,"نوع کانفیگ آزمایشی را انتخاب کن:",{reply_markup:{inline_keyboard:[[{text:"WireGuard",callback_data:"get:wg"},{text:"VLESS",callback_data:"get:vless"}]]}});
 if(t==="🛡 وایرگارد حجمی") return listAvailable(env,chat,"wg","وایرگارد حجمی");
 if(t==="♾ وایرگارد نامحدود") return listAvailable(env,chat,"wg","وایرگارد نامحدود");
 if(t==="🚀 VLESS / v2ray") return listAvailable(env,chat,"vless","VLESS / v2ray");

 if(t==="/pool") {
   if(!isOwner(uid,env)) return say(env,chat,"دسترسی ندارید.");
   const [w,v]=await Promise.all([pool(env,"wg"),pool(env,"vless")]);
   const count=a=>({all:a.length,free:a.filter(x=>!x.assignedTo).length});
   const a=count(w),b=count(v);
   return say(env,chat,"موجودی:\nWireGuard: "+a.free+" آزاد از "+a.all+"\nVLESS: "+b.free+" آزاد از "+b.all);
 }
 if(t.startsWith("/addwg") || t.startsWith("/addvless")) {
   if(!isOwner(uid,env)) return say(env,chat,"فقط دو مالک اصلی می‌توانند کانفیگ اضافه کنند.");
   const lines=t.split("\n"), first=lines.shift(), protocol=first.startsWith("/addwg")?"wg":"vless";
   const meta=parseMeta(first.replace(/^\/add(?:wg|vless)\s*/,""),protocol), config=lines.join("\n").trim();
   if(!config) return say(env,chat,"متن کانفیگ را در خط بعد دستور قرار بده.\n\n"+helpAdmin());
   if(protocol==="vless" && !config.startsWith("vless://")) return say(env,chat,"کانفیگ VLESS باید با vless:// شروع شود.");
   if(protocol==="wg" && !/\[Interface\]/i.test(config)) return say(env,chat,"متن WireGuard معتبر نیست؛ بخش [Interface] پیدا نشد.");
   const a=await pool(env,protocol), item={id:crypto.randomUUID().slice(0,8),protocol,...meta,config,createdAt:Date.now(),assignedTo:null,assignedAt:null,expiresAt:null};
   a.push(item); await savePool(env,protocol,a);
   return say(env,chat,"کانفیگ اضافه شد.\nشناسه: "+item.id+"\nنام: "+item.title+"\nدسته: "+item.category+"\nحجم برچسبی: "+item.quotaGb+" GB\nمدت: "+item.hours+" ساعت\n\nبرای ویرایش: /edit "+item.id+" title|نام جدید");
 }
 const edit=t.match(/^\/edit\s+(\S+)\s+(title|category|quotaGb|hours|description|config)\|([\s\S]+)$/);
 if(edit) {
   if(!isOwner(uid,env)) return say(env,chat,"دسترسی ندارید.");
   for(const p of ["wg","vless"]) { const a=await pool(env,p), x=a.find(z=>z.id===edit[1]); if(x) {
     const field=edit[2], value=edit[3].trim();
     if(field==="quotaGb" && value==="نامحدود") x[field]="نامحدود"; else if(field==="quotaGb"||field==="hours") { const n=Number(value); if(!Number.isFinite(n)||n<1) return say(env,chat,"برای این فیلد عدد معتبر وارد کن."); x[field]=Math.min(field==="hours"?8760:100000,n); }
     else x[field]=value;
     await savePool(env,p,a); return say(env,chat,"مشخصات کانفیگ "+x.id+" به‌روزرسانی شد.");
   }}
   return say(env,chat,"شناسه کانفیگ پیدا نشد.");
 }
 const del=t.match(/^\/del\s+(\S+)$/);
 if(del) {
   if(!isOwner(uid,env)) return say(env,chat,"دسترسی ندارید.");
   for(const p of ["wg","vless"]) { const a=await pool(env,p), i=a.findIndex(z=>z.id===del[1]); if(i>=0) { a.splice(i,1); await savePool(env,p,a); return say(env,chat,"کانفیگ حذف شد."); }}
   return say(env,chat,"شناسه کانفیگ پیدا نشد.");
 }
 return say(env,chat,"از دکمه‌های منو استفاده کن یا /start را بزن.",{reply_markup:mainMenu(isOwner(uid,env))});
}
async function listAvailable(env,chat,protocol,category) {
 const a=await pool(env,protocol), free=a.filter(x=>!x.assignedTo && (category==="وایرگارد حجمی" ? x.category!== "وایرگارد نامحدود" : category==="وایرگارد نامحدود" ? x.category==="وایرگارد نامحدود" : true));
 if(!free.length) return say(env,chat,"در این دسته فعلاً کانفیگ آزادی موجود نیست.");
 const rows=free.slice(0,30).map(x=>[{text:x.title+" | "+x.quotaGb+"GB | "+x.hours+"ساعت",callback_data:"take:"+protocol+":"+x.id}]);
 return say(env,chat,"یک کانفیگ را انتخاب کن:",{reply_markup:{inline_keyboard:rows}});
}
async function handleCallback(q,env) {
 const chat=q.message.chat.id, uid=String(q.from.id), d=q.data;
 await tg(env,"answerCallbackQuery",{callback_query_id:q.id});
 if(d==="get:wg"||d==="get:vless") return listAvailable(env,chat,d==="get:wg"?"wg":"vless",d==="get:wg"?"all":"all");
 if(d.startsWith("take:")) {
   const [,p,id]=d.split(":"), a=await pool(env,p), x=a.find(z=>z.id===id);
   if(!x || x.assignedTo) return say(env,chat,"این کانفیگ دیگر موجود نیست.");
   const now=Date.now(); x.assignedTo=uid; x.assignedAt=now; x.expiresAt=now+x.hours*3600000; await savePool(env,p,a);
   await env.NOVA_KV.put("lease:"+uid+":"+x.id,JSON.stringify({id:x.id,protocol:p,title:x.title,quotaGb:x.quotaGb,assignedAt:now,expiresAt:x.expiresAt}),{expirationTtl:x.hours*3600+86400});
   return say(env,chat,"کانفیگ آزمایشی اختصاص داده شد.\nنام: "+x.title+"\nاعتبار: "+x.hours+" ساعت\nحجم برچسبی: "+x.quotaGb+" GB (محدودیت واقعی سرور نیست)\n\n"+x.config+"\n\nتوجه: انقضای این دمو در ربات ثبت می‌شود و اتصال سرور را قطع نمی‌کند.");
 }
}
async function showMine(env,chat,uid) {
 const keys=await env.NOVA_KV.list({prefix:"lease:"+uid+":"});
 if(!keys.keys.length) return say(env,chat,"اشتراک آزمایشی ثبت‌شده‌ای نداری.");
 const now=Date.now(), out=[];
 for(const k of keys.keys) { const x=await env.NOVA_KV.get(k.name,"json"); if(!x) continue; const left=x.expiresAt-now; out.push(x.title+" — "+(left>0?"فعال، "+Math.ceil(left/3600000)+" ساعت باقی‌مانده":"منقضی شده")+" — "+x.quotaGb+" GB (نمایشی)"); }
 return say(env,chat,out.join("\n")||"اشتراک فعالی نداری.",{reply_markup:mainMenu(false)});
}
