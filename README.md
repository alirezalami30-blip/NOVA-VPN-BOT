# NOVA VPN BOT — Demo

Persian Telegram bot prototype for manually managing pre-generated WireGuard and VLESS configurations.

## Features
- Two equal Telegram owners: `6238154276`, `6317723940`.
- Screenshot-style Persian reply-keyboard menu.
- Owners can add any number of pre-generated configs, edit their metadata/config text, and delete them.
- Config fields: title, category, quota label (GB), validity (hours), description, and config text.
- Users can choose an available config and view their subscriptions.
- Default test validity is 48 hours when no custom duration is entered.
- Payment and real sales are disabled.

## Owner commands

Add a WireGuard config (send the complete config on the next line):

```
/addwg نام کانفیگ|وایرگارد حجمی|100|48|توضیحات
[WireGuard config text]
```

Add VLESS:

```
/addvless نام کانفیگ|VLESS|100|48|توضیحات
vless://...
```

Edit any config field:

```
/edit CONFIG_ID title|نام جدید
/edit CONFIG_ID category|وایرگارد نامحدود
/edit CONFIG_ID quotaGb|200
/edit CONFIG_ID hours|72
/edit CONFIG_ID description|توضیح جدید
/edit CONFIG_ID config|متن کامل کانفیگ جدید
```

Delete and inventory:

- `/del CONFIG_ID`
- `/pool`
- `/admin`

## Cloudflare setup
1. Create a KV namespace and bind it as `NOVA_KV`.
2. Add Worker secrets `BOT_TOKEN` and `WEBHOOK_SECRET`.
3. Set `OWNER_IDS` to `6238154276,6317723940`.
4. Replace the KV namespace ID placeholder in `wrangler.toml`.
5. Deploy and set the Telegram webhook to `https://YOUR-WORKER/webhook?secret=YOUR-WEBHOOK-SECRET`.

## Demo limitations
The bot allocates configuration text previously imported by an owner. Quota values are labels only. Expiry is recorded in the bot, but this demo does not disable a WireGuard peer or VLESS client on a VPN server/panel. Real quota enforcement and server-side expiry require integration with the actual VPN server or management panel.

Never commit bot tokens, private keys, or server credentials.
