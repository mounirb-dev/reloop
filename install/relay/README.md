# Receiving mail through your own relay

Some machine has to accept connections on port 25. This puts that machine on a
small VPS you control, so no third-party mail service sits in the path and the
Reloop server opens no port at all.

```
sender ── TCP 25 ──> VPS ── WireGuard (dialled out by your server) ──> Reloop
```

The VPS only forwards packets: it stores no mail, and TLS (STARTTLS, HTTPS)
ends on your server. Senders see the VPS address, never yours. Your server still
sees each sender's real IP, so SPF and spam checks keep working.

## Setup

Any Linux VPS with a public IPv4 and inbound port 25 allowed will do (ask the
provider; some block it). Copy `relay.sh` to both machines.

```bash
apt install wireguard iptables                  # both machines
sudo ./relay.sh vps                             # VPS: prints its key
sudo ./relay.sh home <vps-ip> <vps-key>         # server: prints its key
sudo ./relay.sh vps <home-key>                  # VPS: done
```

## Reloop

1. Install with `RELOOP_PUBLIC_IP=<vps-ip>`, so the DNS instructions point at
   the VPS.
2. Publish Reloop's ports on the tunnel address only (repeat after upgrades):

   ```bash
   cd /opt/reloop
   sed -i -E 's/- "(25|80|443|465|587):/- "10.77.0.2:\1:/' docker-compose.yml
   sed -i '/- "443:443\/udp"/d' docker-compose.yml
   reloop restart
   ```

3. At your DNS provider, point the application, tracking and inbound host names
   at the VPS. Each domain's MX stays the inbound host name.

The dashboard, API and SMTP submission travel the same way, so no Cloudflare
Tunnel is needed and apps on other machines can use SMTP normally.

## Limits

- IPv4 only: do not publish AAAA records.
- If the VPS or the tunnel is down, senders retry for a few days; the dashboard
  is unreachable meanwhile.
- STARTTLS between mail servers is opportunistic, so whoever runs the VPS could
  tamper with it. Use PGP for content that must stay private.
- Requests Reloop makes itself (webhooks, certificate issuance) leave from your
  server's own IP.
