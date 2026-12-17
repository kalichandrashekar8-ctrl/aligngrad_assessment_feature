#!/usr/bin/env bash
# Installs or updates the AlignGrad assessment portal on an Ubuntu server that already runs nginx.
#
# Run it from inside the project folder, as root:
#   sudo EMAIL=you@example.com bash deploy/setup.sh
#
# Safe to run again after pulling new code: it updates the app and keeps results, photos and passwords.
set -euo pipefail

DOMAIN="${DOMAIN:-assessment.aligngrad.com}"
PORT="${PORT:-3100}"
EMAIL="${EMAIL:-}"                       # for the free HTTPS certificate (Let's Encrypt) notices
APP_DIR=/opt/aligngrad-assessment
DATA_DIR=/var/lib/aligngrad-assessment
ENV_FILE=/etc/aligngrad-assessment.env
SERVICE=aligngrad-assessment
APP_USER=aligngrad-assess
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

say() { printf '\n==> %s\n' "$*"; }
die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run this as root: sudo bash deploy/setup.sh"
[ -f "$SRC_DIR/server.js" ] || die "Run this from inside the project folder (server.js not found in $SRC_DIR)."
command -v nginx >/dev/null || die "nginx is not installed on this server."

say "Checking Node.js"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  say "Installing Node.js 22"
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
NODE_BIN="$(command -v node)"
echo "Node $(node -v) at $NODE_BIN"

say "Checking that port $PORT is free"
if [ ! -f "$ENV_FILE" ] && ss -ltn "( sport = :$PORT )" | grep -q LISTEN; then
  die "Port $PORT is already used by another program. Run again with another port, e.g. sudo PORT=3200 EMAIL=... bash deploy/setup.sh"
fi

say "Creating the service user and folders"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$APP_DIR" "$DATA_DIR/snapshots"
chown -R "$APP_USER:$APP_USER" "$DATA_DIR"
chmod 700 "$DATA_DIR"

say "Copying the app to $APP_DIR"
for f in server.js package.json README.md; do install -m 644 "$SRC_DIR/$f" "$APP_DIR/$f"; done
rm -rf "$APP_DIR/public" "$APP_DIR/data"
cp -r "$SRC_DIR/public" "$APP_DIR/public"
mkdir -p "$APP_DIR/data"
install -m 644 "$SRC_DIR/data/seed.json" "$APP_DIR/data/seed.json"
chown -R root:root "$APP_DIR"
chmod -R a+rX "$APP_DIR"

if [ ! -f "$ENV_FILE" ]; then
  say "Creating settings and passwords in $ENV_FILE"
  ADMIN_PASSWORD="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)"
  HANDOFF_KEY="$(openssl rand -hex 32)"
  umask 077
  cat > "$ENV_FILE" <<EOF
PORT=$PORT
HOST=127.0.0.1
BASE_URL=https://$DOMAIN
TRUST_PROXY=true
ADMIN_PASSWORD=$ADMIN_PASSWORD
HANDOFF_KEY=$HANDOFF_KEY
SELF_APPLY=true
REQUIRE_CAMERA=true
DB_FILE=$DATA_DIR/db.json
SNAP_DIR=$DATA_DIR/snapshots
EOF
  chmod 600 "$ENV_FILE"
  NEW_SECRETS=1
else
  say "Keeping existing settings in $ENV_FILE"
  PORT="$(grep -E '^PORT=' "$ENV_FILE" | cut -d= -f2)"
fi

say "Installing the background service"
sed -e "s#__APP_DIR__#$APP_DIR#" -e "s#__DATA_DIR__#$DATA_DIR#" -e "s#__NODE__#$NODE_BIN#" \
  "$SRC_DIR/deploy/aligngrad-assessment.service" > "/etc/systemd/system/$SERVICE.service"
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null
systemctl restart "$SERVICE"
sleep 2
systemctl is-active --quiet "$SERVICE" || { journalctl -u "$SERVICE" -n 30 --no-pager; die "The service did not start. The log is above."; }
curl -fsS -X POST "http://127.0.0.1:$PORT/api/jobs" >/dev/null || die "The app is running but did not answer on port $PORT."
echo "The app is running on 127.0.0.1:$PORT"

say "Setting up nginx for $DOMAIN"
SITE="/etc/nginx/sites-available/$DOMAIN"
if [ -f "$SITE" ] && grep -q "ssl_certificate" "$SITE"; then
  echo "Keeping the existing nginx file (it already has HTTPS)."
else
  sed -e "s#__DOMAIN__#$DOMAIN#g" -e "s#__PORT__#$PORT#g" "$SRC_DIR/deploy/nginx-assessment.conf" > "$SITE"
  # Leave out the IPv6 line on servers without IPv6, where nginx would refuse to load it.
  [ -s /proc/net/if_inet6 ] || sed -i '/listen \[::\]/d' "$SITE"
  ln -sf "$SITE" "/etc/nginx/sites-enabled/$DOMAIN"
fi
nginx -t
systemctl reload nginx

say "Checking DNS for $DOMAIN"
SERVER_IPS="$(hostname -I 2>/dev/null || true) $(curl -fsS -4 --max-time 5 https://api.ipify.org 2>/dev/null || true)"
DNS_IP="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1{print $1}' || true)"
if [ -z "$DNS_IP" ]; then
  echo "WARNING: $DOMAIN does not point anywhere yet. Add the DNS record (see deploy/DEPLOY.md), wait a few minutes, then run this script again for HTTPS."
  DNS_OK=0
elif ! grep -qw "$DNS_IP" <<<"$SERVER_IPS"; then
  echo "WARNING: $DOMAIN points to $DNS_IP, which does not look like this server ($SERVER_IPS)."
  DNS_OK=0
else
  echo "$DOMAIN points to this server ($DNS_IP)."
  DNS_OK=1
fi

if [ "$DNS_OK" = 1 ]; then
  if [ -f "$SITE" ] && grep -q "ssl_certificate" "$SITE"; then
    echo "HTTPS is already set up."
  elif [ -z "$EMAIL" ]; then
    echo "Skipping HTTPS: run again with EMAIL=you@example.com to get a free certificate."
  else
    say "Getting a free HTTPS certificate"
    command -v certbot >/dev/null || { apt-get update -y; apt-get install -y certbot python3-certbot-nginx; }
    certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect
  fi
fi

say "Done"
echo "Candidate page:  https://$DOMAIN"
echo "Recruiter page:  https://$DOMAIN/admin"
if [ "${NEW_SECRETS:-0}" = 1 ]; then
  echo
  echo "Save these now in a password manager. They are also in $ENV_FILE (readable by root only)."
  echo "  Admin password: $(grep -E '^ADMIN_PASSWORD=' "$ENV_FILE" | cut -d= -f2)"
  echo "  Handoff key:    $(grep -E '^HANDOFF_KEY=' "$ENV_FILE" | cut -d= -f2)"
fi
