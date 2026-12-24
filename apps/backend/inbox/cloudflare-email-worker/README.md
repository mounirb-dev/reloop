# Reloop behind Cloudflare, with no open inbound ports

| Direction | Path | Ports opened on your server |
|---|---|---|
| Sending | your apps → Reloop (SMTP/API) → Cloudflare API | none |
| Receiving | sender → Cloudflare MX → this Worker → tunnel → Reloop | none |
| Dashboard and API | browser → Cloudflare → tunnel → Reloop | none |

`cloudflared` only makes outbound connections (port 7844).

## 1. Tunnel

Install Reloop with "Run behind an existing reverse proxy", so it listens on
`127.0.0.1:<port>` only. Create a tunnel in the Cloudflare dashboard, run
`cloudflared` on the server, and publish your Reloop hostname to
`http://localhost:<port>`. Do the same for the tracking hostname.

## 2. Receiving

1. Set `CLOUDFLARE_INBOUND_SECRET` (32+ characters, `openssl rand -hex 32`) in
   `/opt/reloop/.env` and restart the inbox service.
2. In this folder, set `RELOOP_URL` in `wrangler.toml`, then:
   `npx wrangler secret put RELOOP_INBOUND_SECRET` and `npx wrangler deploy`.
3. In Cloudflare → Email Routing, enable routing for your domain and point the
   catch-all rule to the `reloop-inbound` Worker.

## 3. Sending

In Reloop → SMTP → Connect Cloudflare, paste an API token with
"Email Sending: Edit". Onboard the domain under Cloudflare → Email Sending.

## 4. Close the ports

Remove the `"25:25"` mapping of the `inbound` service in
`/opt/reloop/docker-compose.yml` (re-check after upgrades), and remove the
`"465:465"` / `"587:587"` mappings or bind them to `127.0.0.1` / a VPN address.
Docker-published ports bypass `ufw`, so a host firewall rule alone is not enough.

A tunnel does not carry SMTP from arbitrary clients: apps on other machines
should use the HTTP API, or reach 587 over a private network (VPN).

## Hiding the server address

Delete DNS records that point at the server (A, AAAA, MX, SPF `ip4:`). Its
address may still be in DNS history; change it if that matters. Outgoing
requests Reloop makes itself (webhooks, for example) still come from your IP.

## Privacy

Cloudflare handles each message in readable form before Reloop encrypts it at
rest. Only PGP end-to-end encrypted messages are unreadable to Cloudflare.

## Limits

- Workers Free sends only to verified destination addresses; Workers Paid is
  needed to email anyone.
- 25 MiB per message.
- Cloudflare replaces `Message-ID` on sent mail.

## Without Cloudflare for receiving

See `install/relay/`: a small VPS of your own accepts mail and passes it to your
server through WireGuard. Sending through Cloudflare still works with it.

## Spam filtering

Mail from the Worker is scanned by the same Rspamd as the inbound MTA
(`RSPAMD_URL`, default `http://reloop-spam:11333/checkv2`): score 5 or more is
filed as spam, 15 or more is rejected. The Worker does not know the sending
server's IP, so IP-based checks (SPF, DNS blocklists) rely on Cloudflare's own
filtering.

## Sending through Amazon SES

In the panel, **Settings → Email sending → Connect with AWS**: no keys to copy.
The one-time server setup is in [`domain/aws/README.md`](../../domain/aws/README.md).
AWS still has to grant production access before you can mail unverified
recipients.

## Push notifications to the Android app

Set `FIREBASE_SERVICE_ACCOUNT_JSON` on the **domain** service to the whole
contents of a Firebase service-account key, as one line of JSON (Firebase
console → Project settings → Service accounts → Generate new private key).
Without it, pairing and mail work the same, there are just no pushes: every
paired device in the organization gets a notification whenever mail arrives
anywhere in it, not scoped to a particular mailbox's owner yet.
