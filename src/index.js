const DEFAULT_TEST_HOURS = 48;
const TRIAL_SETTINGS_ADMIN = "6238154276";
const BOT_NAME = "NOVA VPN BOT";
const OWNER_IDS = ["6238154276","6317723940","8744013690"];
const DEFAULT_SETTINGS = {
  welcome: "به NOVA VPN BOT خوش آمدی. این ربات در حالت آزمایشی است.",
  support: "پیام پشتیبانی خود را همین‌جا ارسال کن.",
  menuWg: "🛡 وایرگارد",
  menuVless: "🚀 VLESS / v2ray",
  menuMine: "👤 اشتراک‌های من",
  menuAccount: "📊 حساب کاربری",
  menuTest: "🧪 دریافت اشتراک تست",
  menuSupport: "🎧 پشتیبانی"
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ok:true,service:BOT_NAME,mode:"demo",defaultTestHours:DEFAULT_TEST_HOURS,salesEnabled:false});
    if (url.pathname === "/setup-webhook" && request.method === "GET") {
      if (!env.BOT_TOKEN || !env.WEBHOOK_SECRET) return new Response("Worker configuration missing",{status:503});
      if (url.searchParams.get("key") !== env.WEBHOOK_SECRET) return new Response("Forbidden",{status:403});
      const webhookUrl = url.origin + "/webhook?secret=" + encodeURIComponent(env.WEBHOOK_SECRET);
      const response = await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/setWebhook",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:webhookUrl,allowed_updates:["message","callback_query"]})});
      const result = await response.json();
      return Response.json({ok:!!result.ok,result:result.description||"Webhook configured"});
    }
    if (url.pathname !== "/webhook" || request.method !== "POST") return new Response(BOT_NAME);
    if (!env.BOT_TOKEN || !env.NOVA_KV || !env.WEBHOOK_SECRET) return new Response("Worker configuration missing",{status:503});
    if (url.searchParams.get("secret") !== env.WEBHOOK_SECRET) return new Response("Forbidden",{status:403});
    let update;
    try { update=await request.json(); } catch { return new Response("Bad JSON",{status:400}); }
    try {
      if(update.callback_query) await onCallback(update.callback_query,env);
      else if(update.message) await onMessage(update.message,env);
    } catch(e) { console.error("Update failed:",e?.message||"unknown"); }
    return new Response("OK");
  }
};

const owner = id => OWNER_IDS.includes(String(id));
async function api(env,method,payload) {
  const r=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
  const d=await r.json(); if(!r.ok||!d.ok) throw new Error(d.description||"Telegram API error"); return d.result;
}
const send=(env,chat_id,text,extra={})=>api(env,"sendMessage",{chat_id,text,...extra});
const edit=(env,chat_id,message_id,text,extra={})=>api(env,"editMessageText",{chat_id,message_id,text,...extra});
const get=async(env,key,def)=>((await env.NOVA_KV.get(key,"json"))??def);
const put=(env,key,value)=>env.NOVA_KV.put(key,JSON.stringify(value));
const getPool=(env,p)=>get(env,"pool:"+p,[]);
const savePool=(env,p,a)=>put(env,"pool:"+p,a);
const getSettings=async env=>({...DEFAULT_SETTINGS,...await get(env,"settings",{})});
const mainMenu=(s,isAdmin)=>({keyboard:[
  [{text:s.menuWg},{text:s.menuVless}],
  [{text:s.menuTest},{text:s.menuMine}],
  [{text:s.menuAccount},{text:s.menuSupport}],
  ...(isAdmin?[[{text:"⚙️ پنل مدیریت"}]]:[])
],resize_keyboard:true});
const adminKeyboardFor=uid=>({inline_keyboard:[
  [{text:"➕ افزودن WireGuard",callback_data:"admin:add:wg"},{text:"➕ افزودن VLESS",callback_data:"admin:add:vless"}],
  [{text:"📦 موجودی کانفیگ‌ها",callback_data:"admin:stock"},{text:"📝 مدیریت کانفیگ‌ها",callback_data:"admin:list"}],
  [{text:"⚙️ تنظیمات ربات",callback_data:"admin:settings"},{text:"📊 آمار",callback_data:"admin:stats"}],
  ...(String(uid)===TRIAL_SETTINGS_ADMIN?[[{text:"⏱ تنظیم مدت اشتراک آزمایشی",callback_data:"admin:trial"}]]:[]),
  [{text:"📖 راهنمای مدیریت",callback_data:"admin:help"}]
]});
function adminHelp(){return "پنل مدیریت NOVA VPN BOT\n\nافزودن کانفیگ:\n/addwg نام|دسته|حجم|توضیحات|قیمت‌نمایشی\nمتن کانفیگ در خط بعد\n\n/addvless نام|دسته|حجم|توضیحات|قیمت‌نمایشی\nvless://...\n\nویرایش:\n/edit شناسه title|نام جدید\n/edit شناسه priceLabel|مثلاً ۱۷۹٬۰۰۰ تومان\n/edit شناسه category|دسته جدید\n/edit شناسه quotaGb|200 یا نامحدود\n/edit شناسه description|توضیح جدید\n/edit شناسه config|متن کامل جدید\n\nحذف: /del شناسه\nمشاهده موجودی: /pool\nتنظیم پیام خوشامد: /setwelcome متن\nتنظیم پیام پشتیبانی: /setsupport متن\nتنظیم عنوان دکمه‌ها: /setmenu wg|عنوان جدید\nگزینه‌های setmenu: wg, vless, test, mine, account, support\n\nمدت پیش‌فرض اشتراک آزمایشی ۴۸ ساعت است. فقط شناسه 6238154276 می‌تواند آن را تغییر دهد: /settrialhours تعداد_ساعت\nفروش و پرداخت در این نسخه وجود ندارد.";}
async function onMessage(m,env){
  const chat=m.chat.id,uid=String(m.from.id),t=String(m.text||"").trim();
  if(!t)return;
  const s=await getSettings(env);
  if(t==="/start")return send(env,chat,s.welcome+"\n\nنسخه دمو | اعتبار هر اشتراک: "+(s.trialHours||DEFAULT_TEST_HOURS)+" ساعت | خرید و پرداخت غیرفعال است.",{reply_markup:mainMenu(s,owner(uid))});
  if(t==="⚙️ پنل مدیریت"||t==="/admin"){
    if(!owner(uid))return send(env,chat,"دسترسی فقط برای مالک‌های اصلی فعال است.");
    return send(env,chat,"پنل مدیریت حرفه‌ای\n\nاز گزینه‌ها استفاده کن یا /adminhelp را بزن.",{reply_markup:adminKeyboardFor(uid)});
  }
  if(t==="/adminhelp")return owner(uid)?send(env,chat,adminHelp()):send(env,chat,"دسترسی ندارید.");
  if(t==="/pool")return owner(uid)?showStock(env,chat):send(env,chat,"دسترسی ندارید.");
  if(t==="/mine"||t===s.menuMine)return showMine(env,chat,uid);
  if(t===s.menuAccount)return send(env,chat,"شناسه تلگرام: "+uid+"\nنوع حساب: "+(owner(uid)?"مالک اصلی":"کاربر"),{reply_markup:mainMenu(s,owner(uid))});
  if(t===s.menuSupport)return send(env,chat,s.support,{reply_markup:mainMenu(s,owner(uid))});
  if(t===s.menuTest)return send(env,chat,"نوع اشتراک آزمایشی را انتخاب کن:",{reply_markup:{inline_keyboard:[[{text:"WireGuard",callback_data:"choose:wg"},{text:"VLESS",callback_data:"choose:vless"}]]}});
  if(t===s.menuWg)return showConfigs(env,chat,"wg");
  if(t===s.menuVless)return showConfigs(env,chat,"vless");
  const flowKey="flow:"+uid;
  const flow=await get(env,flowKey,null);
  if(flow && flow.type==="add"){
    if(t==="/cancel"){await env.NOVA_KV.delete(flowKey);return send(env,chat,"فرایند افزودن لغو شد.");}
    const fields=["title","category","quotaGb","description","priceLabel","config"];
    const labels=["نام کانفیگ","دسته‌بندی","حجم به گیگابایت (مثلاً 100 یا نامحدود)","توضیحات","قیمت نمایشی (مثلاً ۱۷۹٬۰۰۰ تومان؛ یا بنویسید ندارد)","متن کامل کانفیگ"];
    flow.data=flow.data||{};
    const field=fields[flow.step];
    if(field==="quotaGb" && t!=="نامحدود" && (!Number.isFinite(Number(t))||Number(t)<1))return send(env,chat,"حجم را به‌صورت عدد مثبت یا «نامحدود» وارد کن.");
    if(field==="priceLabel" && /شماره\\s*کارت|\\b\\d{16}\\b/.test(t))return send(env,chat,"اطلاعات بانکی قابل ثبت نیست؛ فقط قیمت نمایشی بنویس.");
    if(field==="config" && flow.protocol==="vless" && !t.startsWith("vless://"))return send(env,chat,"آدرس VLESS باید با vless:// شروع شود. دوباره وارد کن.");
    if(field==="config" && flow.protocol==="wg" && !/\\[Interface\\]/i.test(t))return send(env,chat,"متن WireGuard معتبر نیست؛ بخش [Interface] پیدا نشد. دوباره وارد کن.");
    flow.data[field]=t;flow.step++;
    if(flow.step<fields.length){await put(env,flowKey,flow);return send(env,chat,"مرحله "+(flow.step+1)+" از 6 — "+labels[flow.step]+" را وارد کن.\nبرای لغو: /cancel");}
    await put(env,flowKey,{type:"confirmAdd",protocol:flow.protocol,data:flow.data});
    const d=flow.data;
    return send(env,chat,"پیش‌نمایش کانفیگ جدید\n\nنوع: "+flow.protocol.toUpperCase()+"\nنام: "+d.title+"\nدسته: "+d.category+"\nحجم: "+d.quotaGb+"\nتوضیحات: "+d.description+"\nقیمت نمایشی: "+d.priceLabel+"\n\nاطلاعات را تأیید می‌کنی؟",{reply_markup:{inline_keyboard:[[{text:"✅ تأیید و ذخیره",callback_data:"flow:confirm"},{text:"❌ لغو",callback_data:"flow:cancel"}]]}});
  }
  if(t==="/cancel"){await env.NOVA_KV.delete(flowKey);return send(env,chat,"فرایند جاری لغو شد.");}
  if(t.startsWith("/addwg")||t.startsWith("/addvless"))return send(env,chat,"برای افزودن کانفیگ از پنل مدیریت، گزینه «افزودن کانفیگ» را بزن؛ ربات اطلاعات را مرحله‌به‌مرحله می‌پرسد.");

  const ed=t.match(/^\/edit\s+(\S+)\s+(title|category|quotaGb|description|priceLabel|config)\|([\s\S]+)$/);
  if(ed){
    if(!owner(uid))return send(env,chat,"دسترسی ندارید.");
    for(const p of ["wg","vless"]){const a=await getPool(env,p),x=a.find(z=>z.id===ed[1]);if(x){
      const field=ed[2],value=ed[3].trim();
      if(field==="quotaGb"&&value!=="نامحدود"&&(!Number.isFinite(Number(value))||Number(value)<1))return send(env,chat,"حجم باید عدد مثبت یا «نامحدود» باشد.");
      if(field==="priceLabel" && /شماره\s*کارت|\b\d{16}\b/.test(value))return send(env,chat,"ثبت شماره کارت یا اطلاعات بانکی در این ربات مجاز نیست؛ فقط برچسب قیمت نمایشی وارد کن.");
      if(field==="config"&&p==="vless"&&!value.startsWith("vless://"))return send(env,chat,"آدرس VLESS باید با vless:// شروع شود.");
      if(field==="config"&&p==="wg"&&!/\[Interface\]/i.test(value))return send(env,chat,"متن WireGuard معتبر نیست.");
      x[field]=value;await savePool(env,p,a);return send(env,chat,"اطلاعات کانفیگ "+x.id+" به‌روزرسانی شد.");
    }}
    return send(env,chat,"شناسه کانفیگ پیدا نشد.");
  }
  const del=t.match(/^\/del\s+(\S+)$/);
  if(del){if(!owner(uid))return send(env,chat,"دسترسی ندارید.");for(const p of ["wg","vless"]){const a=await getPool(env,p),i=a.findIndex(x=>x.id===del[1]);if(i>=0){a.splice(i,1);await savePool(env,p,a);return send(env,chat,"کانفیگ حذف شد.");}}return send(env,chat,"شناسه پیدا نشد.");}
  if(t.startsWith("/setwelcome ")||t.startsWith("/setsupport ")){
    if(!owner(uid))return send(env,chat,"دسترسی ندارید.");
    const isW=t.startsWith("/setwelcome "),key=isW?"welcome":"support",value=t.slice(isW?12:11).trim();
    if(!value)return send(env,chat,"متن جدید را وارد کن.");
    const cfg=await getSettings(env);cfg[key]=value;await put(env,"settings",cfg);return send(env,chat,"متن با موفقیت تغییر کرد.");
  }
  if(t.startsWith("/settrialhours")){
    if(uid!==TRIAL_SETTINGS_ADMIN)return send(env,chat,"این تنظیم فقط برای مالک اصلی تعیین‌شده فعال است.");
    const n=Number(t.split(/\s+/)[1]);
    if(!Number.isInteger(n)||n<1||n>8760)return send(env,chat,"تعداد ساعت باید عدد صحیح بین ۱ تا ۸۷۶۰ باشد. نمونه: /settrialhours 48");
    const cfg=await getSettings(env);cfg.trialHours=n;await put(env,"settings",cfg);
    return send(env,chat,"مدت اشتراک‌های آزمایشی جدید روی "+n+" ساعت تنظیم شد. اشتراک‌های قبلی تغییر نمی‌کنند.");
  }
  const sm=t.match(/^\/setmenu\s+(wg|vless|test|mine|account|support)\|([\s\S]+)$/);
  if(sm){
    if(!owner(uid))return send(env,chat,"دسترسی ندارید.");
    const keys={wg:"menuWg",vless:"menuVless",test:"menuTest",mine:"menuMine",account:"menuAccount",support:"menuSupport"};
    const cfg=await getSettings(env);cfg[keys[sm[1]]]=sm[2].trim();await put(env,"settings",cfg);return send(env,chat,"عنوان دکمه منو تغییر کرد.");
  }
  return send(env,chat,"از منوی اصلی استفاده کن یا /start را بزن.",{reply_markup:mainMenu(s,owner(uid))});
}
async function showStock(env,chat){
  const [w,v]=await Promise.all([getPool(env,"wg"),getPool(env,"vless")]);
  const free=a=>a.filter(x=>!x.assignedTo).length;
  return send(env,chat,"موجودی کانفیگ‌ها\n\nWireGuard: "+free(w)+" آزاد / "+w.length+" کل\nVLESS: "+free(v)+" آزاد / "+v.length+" کل");
}
async function showConfigs(env,chat,p){
  const a=await getPool(env,p),free=a.filter(x=>!x.assignedTo);
  if(!free.length)return send(env,chat,"در حال حاضر کانفیگ آزادی موجود نیست.");
  const rows=free.slice(0,40).map(x=>[{text:x.title+" | "+x.quotaGb+" GB | "+x.priceLabel,callback_data:"take:"+p+":"+x.id}]);
  return send(env,chat,"یک کانفیگ را انتخاب کن. اعتبار آن پس از تخصیص "+((await getSettings(env)).trialHours||DEFAULT_TEST_HOURS)+" ساعت است:",{reply_markup:{inline_keyboard:rows}});
}
async function showMine(env,chat,uid){
  const keys=await env.NOVA_KV.list({prefix:"lease:"+uid+":"});
  if(!keys.keys.length)return send(env,chat,"اشتراک آزمایشی ثبت‌شده‌ای نداری.");
  const now=Date.now(),lines=[];
  for(const k of keys.keys){const x=await env.NOVA_KV.get(k.name,"json");if(!x)continue;const left=x.expiresAt-now;lines.push(x.title+" — "+(left>0?"فعال، "+Math.ceil(left/3600000)+" ساعت باقی‌مانده":"منقضی شده")+" — "+x.quotaGb+" GB");}
  return send(env,chat,lines.join("\n")||"اشتراک فعالی نداری.");
}
async function onCallback(q,env){
  const chat=q.message.chat.id,uid=String(q.from.id),d=q.data;
  await api(env,"answerCallbackQuery",{callback_query_id:q.id});
  if(d.startsWith("admin:")){
    if(!owner(uid))return send(env,chat,"دسترسی ندارید.");
    const action=d.split(":")[1];
    if(action==="trial"){if(uid!==TRIAL_SETTINGS_ADMIN)return send(env,chat,"دسترسی ندارید.");const cfg=await getSettings(env);return send(env,chat,"مدت فعلی اشتراک آزمایشی: "+(cfg.trialHours||DEFAULT_TEST_HOURS)+" ساعت\nبرای تغییر، دستور زیر را بفرست:\n/settrialhours تعداد_ساعت\nمثال: /settrialhours 48");}
    if(action==="help")return send(env,chat,adminHelp());
    if(action==="stock")return showStock(env,chat);
    if(action==="stats"){const [w,v]=await Promise.all([getPool(env,"wg"),getPool(env,"vless")]);return send(env,chat,"آمار دمو\nکل WireGuard: "+w.length+"\nکل VLESS: "+v.length+"\nتخصیص WireGuard: "+w.filter(x=>x.assignedTo).length+"\nتخصیص VLESS: "+v.filter(x=>x.assignedTo).length+"\nپرداخت: غیرفعال");}
    if(action==="settings")return send(env,chat,"تنظیم پیام‌ها و منو:\n/setwelcome متن\n/setsupport متن\n/setmenu wg|عنوان\n/setmenu vless|عنوان\n/setmenu test|عنوان\n/setmenu mine|عنوان\n/setmenu account|عنوان\n/setmenu support|عنوان");
    if(action==="list"){const [w,v]=await Promise.all([getPool(env,"wg"),getPool(env,"vless")]);const all=[...w,...v];if(!all.length)return send(env,chat,"هنوز کانفیگی اضافه نشده.");return send(env,chat,all.slice(0,50).map(x=>x.id+" | "+x.protocol.toUpperCase()+" | "+x.title+" | "+(x.assignedTo?"تخصیص‌یافته":"آزاد")).join("\n")+"\n\nویرایش: /edit شناسه فیلد|مقدار\nفیلد قیمت: priceLabel\nحذف: /del شناسه");}
    if(action==="add"){
      const protocol=d.endsWith(":wg")?"wg":"vless";
      await put(env,"flow:"+uid,{type:"add",protocol,step:0,data:{}});
      return send(env,chat,"افزودن کانفیگ "+protocol.toUpperCase()+"\n\nمرحله ۱ از ۶ — نام کانفیگ را وارد کن.\nبرای لغو: /cancel");
    }
    if(action==="confirm"){}

  }
  if(d==="flow:cancel"){await env.NOVA_KV.delete("flow:"+uid);return send(env,chat,"افزودن کانفیگ لغو شد.");}
  if(d==="flow:confirm"){
    if(!owner(uid))return send(env,chat,"دسترسی ندارید.");
    const f=await get(env,"flow:"+uid,null);
    if(!f||f.type!=="confirmAdd")return send(env,chat,"فرایند افزودن منقضی شده است؛ دوباره شروع کن.");
    const a=await getPool(env,f.protocol),dta=f.data;
    const item={id:crypto.randomUUID().slice(0,8),protocol:f.protocol,title:dta.title,category:dta.category,quotaGb:dta.quotaGb,description:dta.description,priceLabel:dta.priceLabel,config:dta.config,createdAt:Date.now(),assignedTo:null,assignedAt:null,expiresAt:null};
    a.push(item);await savePool(env,f.protocol,a);await env.NOVA_KV.delete("flow:"+uid);
    return send(env,chat,"✅ کانفیگ با موفقیت ذخیره شد.\nشناسه: "+item.id+"\nنام: "+item.title);
  }
  if(d==="choose:wg")return showConfigs(env,chat,"wg");
  if(d==="choose:vless")return showConfigs(env,chat,"vless");
  if(d.startsWith("take:")){
    const [,p,id]=d.split(":"),a=await getPool(env,p),x=a.find(z=>z.id===id);
    if(!x||x.assignedTo)return send(env,chat,"این کانفیگ دیگر آزاد نیست.");
    const now=Date.now();x.assignedTo=uid;x.assignedAt=now;const settings=await getSettings(env),trialHours=Number(settings.trialHours)||DEFAULT_TEST_HOURS;x.expiresAt=now+trialHours*3600000;await savePool(env,p,a);
    await put(env,"lease:"+uid+":"+x.id,{id:x.id,protocol:p,title:x.title,quotaGb:x.quotaGb,assignedAt:now,expiresAt:x.expiresAt});
    return send(env,chat,"اشتراک آزمایشی فعال شد.\nنام: "+x.title+"\nحجم ثبت‌شده: "+x.quotaGb+" GB (نمایشی)\nاعتبار: دقیقاً "+trialHours+" ساعت\nقیمت نمایشی: "+x.priceLabel+" (خرید و پرداخت غیرفعال)\n\n"+x.config+"\n\nیادآوری: این نسخه دمو است؛ انقضای ربات به‌تنهایی دسترسی سرور VPN را قطع نمی‌کند.");
  }
}
