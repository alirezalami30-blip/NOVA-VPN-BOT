# NOVA VPN BOT — Professional Demo

Persian Telegram bot for manually managing pre-generated WireGuard and VLESS configurations.

## Owner access
Two equal owners are built in:
- 6238154276
- 6317723940

## Demo behavior
- Owners can add any number of pre-generated WireGuard and VLESS configurations.
- Owners can edit configuration name, category, quota label, description, display-only price label, and full configuration text; they can also delete configurations.
- Owners can edit welcome/support messages and main menu button labels.
- Users can select from available configurations and view their subscriptions.
- Every allocated test subscription has a fixed 48-hour validity.
- Buying, selling, checkout, card-number collection, and payment are not implemented and remain disabled. Price labels are display-only and cannot be used to purchase.

## Owner commands
Add WireGuard:
```
/addwg Name|Category|QuotaGB|Description
[full WireGuard config on next line]
```

Add VLESS:
```
/addvless Name|Category|QuotaGB|Description
vless://...
```

Edit fields:
```
/edit CONFIG_ID title|New name
/edit CONFIG_ID category|New category
/edit CONFIG_ID quotaGb|200
/edit CONFIG_ID quotaGb|نامحدود\n/edit CONFIG_ID priceLabel|۱۷۹٬۰۰۰ تومان
/edit CONFIG_ID description|New description
/edit CONFIG_ID config|Full replacement config
```

Delete / inventory:
- `/del CONFIG_ID`
- `/pool`

Edit bot messages and menu:
- `/setwelcome New welcome text`
- `/setsupport New support text`
- `/setmenu wg|Button label`
- `/setmenu vless|Button label`
- `/setmenu test|Button label`
- `/setmenu mine|Button label`
- `/setmenu account|Button label`
- `/setmenu support|Button label`

Use `/admin` for the owner panel and `/adminhelp` for help.

## Cloudflare deployment
1. Create a KV namespace and bind it as `NOVA_KV`.
2. Add Worker secrets `BOT_TOKEN` and `WEBHOOK_SECRET`.
3. Set `OWNER_IDS` to `6238154276,6317723940`.
4. Replace the KV namespace ID placeholder in `wrangler.toml`.
5. Deploy and configure Telegram webhook:
   `https://YOUR-WORKER/webhook?secret=YOUR-WEBHOOK-SECRET`

## Important limitations
The bot allocates configuration text previously imported by an owner. Quota labels are informational only. The fixed 48-hour expiry is recorded by the bot, but this demo does not disable a WireGuard peer or VLESS client on the actual VPN server/panel. Real quota enforcement and server-side expiry require integration with the VPN server or management panel. No payment provider or sales workflow is included.

Never collect or commit card numbers, bot tokens, private keys, or server credentials.
