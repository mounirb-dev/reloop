#!/usr/bin/env bash
# Receive mail through a small VPS of your own, with no open port on the Reloop
# server. The server dials out to the VPS over WireGuard; the VPS forwards TCP
# connections into that tunnel without reading them.
#
#   1. on the VPS:            sudo ./relay.sh vps
#   2. on the Reloop server:  sudo ./relay.sh home <vps-ip> <vps-key>
#   3. on the VPS:            sudo ./relay.sh vps <home-key>
set -euo pipefail

DIR="${RELOOP_RELAY_DIR:-/etc/wireguard}"
IFACE=reloop0
VPS_IP=10.77.0.1
HOME_IP=10.77.0.2
WG_PORT=51820
PORTS=25,80,443,465,587
MARK=0x77
TABLE=77

die() {
	printf 'relay: %s\n' "$1" >&2
	exit 1
}

valid_key() {
	[[ "$1" =~ ^[A-Za-z0-9+/]{43}=$ ]] || die "not a WireGuard public key: $1"
}

# Creates this machine's key pair once and prints the public half.
public_key() {
	command -v wg >/dev/null || die "install WireGuard first: apt install wireguard iptables"
	mkdir -p "$DIR"
	if [ ! -s "$DIR/$IFACE.key" ]; then
		(umask 077 && wg genkey >"$DIR/$IFACE.key")
	fi
	wg pubkey <"$DIR/$IFACE.key"
}

start() {
	[ -z "${RELOOP_RELAY_NO_START:-}" ] || return 0
	systemctl enable "wg-quick@$IFACE" >/dev/null
	systemctl restart "wg-quick@$IFACE"
}

setup_vps() {
	local key
	key="$(public_key)"
	if [ $# -eq 0 ]; then
		printf 'VPS key: %s\n' "$key"
		printf 'Now run on the Reloop server: sudo ./relay.sh home <this-vps-ip> %s\n' "$key"
		return
	fi
	valid_key "$1"
	(
		umask 077
		cat >"$DIR/$IFACE.conf" <<CONF
[Interface]
PrivateKey = $(cat "$DIR/$IFACE.key")
Address = $VPS_IP/24
ListenPort = $WG_PORT
PostUp = sysctl -qw net.ipv4.ip_forward=1
PostUp = iptables -t nat -A PREROUTING ! -i %i -p tcp -m multiport --dports $PORTS -m addrtype --dst-type LOCAL -j DNAT --to-destination $HOME_IP
PostUp = iptables -I FORWARD -o %i -d $HOME_IP -p tcp -j ACCEPT
# Only replies leave the tunnel: the Reloop server cannot browse through the VPS.
PostUp = iptables -I FORWARD -i %i -j DROP
PostUp = iptables -I FORWARD -i %i -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
PostDown = iptables -t nat -D PREROUTING ! -i %i -p tcp -m multiport --dports $PORTS -m addrtype --dst-type LOCAL -j DNAT --to-destination $HOME_IP
PostDown = iptables -D FORWARD -o %i -d $HOME_IP -p tcp -j ACCEPT
PostDown = iptables -D FORWARD -i %i -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
PostDown = iptables -D FORWARD -i %i -j DROP

[Peer]
PublicKey = $1
AllowedIPs = $HOME_IP/32
CONF
	)
	start
	printf 'VPS ready. Allow UDP %s and TCP %s in its firewall.\n' "$WG_PORT" "$PORTS"
}

setup_home() {
	[ $# -eq 2 ] || die "usage: relay.sh home <vps-ip> <vps-key>"
	[[ "$1" =~ ^[A-Za-z0-9.-]+$ ]] || die "not an IP or host name: $1"
	valid_key "$2"
	local key
	key="$(public_key)"
	(
		umask 077
		# Connections that came in through the tunnel are marked, so only their
		# replies go back through it. Everything else keeps the normal route, and
		# the mail server still sees each sender's real IP (needed for SPF).
		cat >"$DIR/$IFACE.conf" <<CONF
[Interface]
PrivateKey = $(cat "$DIR/$IFACE.key")
Address = $HOME_IP/24
Table = off
PostUp = sysctl -qw net.ipv4.conf.all.rp_filter=2
PostUp = ip route add default dev %i table $TABLE
PostUp = ip rule add fwmark $MARK table $TABLE
PostUp = iptables -t mangle -A PREROUTING -i %i -m conntrack --ctstate NEW -j CONNMARK --set-mark $MARK
PostUp = iptables -t mangle -A PREROUTING ! -i %i -m connmark --mark $MARK -j MARK --set-mark $MARK
PostUp = iptables -t mangle -A OUTPUT -m connmark --mark $MARK -j MARK --set-mark $MARK
PostDown = ip rule del fwmark $MARK table $TABLE
PostDown = iptables -t mangle -D PREROUTING -i %i -m conntrack --ctstate NEW -j CONNMARK --set-mark $MARK
PostDown = iptables -t mangle -D PREROUTING ! -i %i -m connmark --mark $MARK -j MARK --set-mark $MARK
PostDown = iptables -t mangle -D OUTPUT -m connmark --mark $MARK -j MARK --set-mark $MARK

[Peer]
PublicKey = $2
Endpoint = $1:$WG_PORT
AllowedIPs = 0.0.0.0/0
PersistentKeepalive = 25
CONF
	)
	if [ -z "${RELOOP_RELAY_NO_START:-}" ] && [ -d /etc/systemd/system ]; then
		# Docker can only publish on the tunnel address once it exists.
		mkdir -p /etc/systemd/system/docker.service.d
		printf '[Unit]\nAfter=wg-quick@%s.service\nWants=wg-quick@%s.service\n' "$IFACE" "$IFACE" \
			>/etc/systemd/system/docker.service.d/reloop-relay.conf
		systemctl daemon-reload
	fi
	start
	printf 'Server key: %s\n' "$key"
	printf 'Now run on the VPS: sudo ./relay.sh vps %s\n' "$key"
}

case "${1:-}" in
vps) setup_vps "${@:2}" ;;
home) setup_home "${@:2}" ;;
*) die "usage: relay.sh vps [home-key] | relay.sh home <vps-ip> <vps-key>" ;;
esac
