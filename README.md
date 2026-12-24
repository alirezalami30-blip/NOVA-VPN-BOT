# NOVA VPN BOT (Demo)

Persian Telegram bot prototype for allocating pre-generated WireGuard and VLESS configurations.

## Demo features
- Two equal owners: 6238154276 and 6317723940.
- Users can request WireGuard or VLESS test configurations.
- Each allocation is recorded for 48 hours.
- Owners can import pre-generated configs and view pool counts.
- Sales and payment are disabled.

## Important limitation
This prototype assigns configuration text that an owner has already imported. The 48-hour expiry is recorded by the bot; it does NOT disable a peer/client on a VPN server or panel. The 100 GB label is informational only and is not enforced by a server. Real server-side expiry and quota enforcement require integration with the actual VPN server/panel.

## Cloudflare setup
1. Create a KV namespace and bind it as NOVA_KV.
2. Add Worker secrets BOT_TOKEN and WEBHOOK_SECRET.
3. Set OWNER_IDS to 6238154276,6317723940.
4. Replace the KV namespace ID placeholder in wrangler.toml.
5. Deploy, then set the Telegram webhook to https://YOUR-WORKER/webhook?secret=YOUR-WEBHOOK-SECRET.

## Owner commands
- /addwg 100 then a newline and a WireGuard config.
- /addvless 100 then a newline and a vless:// URI.
- /pool

## User commands
- /start
- /mine

Never commit bot tokens, private keys, or server credentials. This is a demo scaffold; no payment provider or VPN server API is connected.
