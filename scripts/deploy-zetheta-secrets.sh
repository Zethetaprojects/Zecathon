#!/usr/bin/env bash
# One command to switch on "Sign in with ZeTheta", social login and game scores
# in production. Run it from your Mac (gcloud logged in), from the repo root:
#
#   bash scripts/deploy-zetheta-secrets.sh
#
# What it does, safely re-runnable:
#   1. Reads the Google / LinkedIn / GitHub login secrets from your local
#      ~/Zetheta-new-website/web/.env.local (never committed).
#   2. ZeTheta VM (zetheta-v2): writes them into deploy/.env, keeps or creates
#      the results webhook + cron secrets, redeploys, creates the
#      WebhookDelivery table if it is missing, and registers Zeckathon as a
#      "Sign in with ZeTheta" client (only once).
#   3. Zeckathon VM (zecathon): writes the issuer, client id/secret and the
#      same webhook secret into /etc/zecathon/zecathon.env and redeploys.
#
# Secrets travel over gcloud ssh on stdin, never on a command line or in git.
set -euo pipefail

PROJECT="${PROJECT:-promptwars-497703}"
ZT_VM="${ZT_VM:-zetheta-v2}";   ZT_ZONE="${ZT_ZONE:-asia-south1-c}"
ZK_VM="${ZK_VM:-zecathon}";     ZK_ZONE="${ZK_ZONE:-asia-south1-a}"
ZECKATHON_URL="${ZECKATHON_URL:-https://www.zeckathon.com}"
LOCAL_ENV="${LOCAL_ENV:-$HOME/Zetheta-new-website/web/.env.local}"

say() { printf '\n\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\n\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

[[ -f "$LOCAL_ENV" ]] || die "$LOCAL_ENV not found"
local_get() { { grep -E "^$1=" "$LOCAL_ENV" || true; } | tail -n1 | cut -d= -f2- | sed -E "s/^[\"'](.*)[\"']$/\1/"; }

KEYS=(GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET LINKEDIN_CLIENT_ID LINKEDIN_CLIENT_SECRET GITHUB_LOGIN_CLIENT_ID GITHUB_LOGIN_CLIENT_SECRET)
payload=""
for k in "${KEYS[@]}"; do
  v="$(local_get "$k")"
  [[ "$v" != *"'"* ]] || die "$k contains a single quote; not supported"
  [[ -n "$v" ]] && payload+="$k='$v'"$'\n'
done
[[ -n "$payload" ]] || die "No social login values in $LOCAL_ENV"

SSH_USER="${SSH_USER:-$USER}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/zetheta_vm_deploy}"   # passphrase-free key added to both VMs
ssh_vm() { gcloud compute ssh "$SSH_USER@$1" --project "$PROJECT" --zone "$2" --quiet --ssh-key-file "$SSH_KEY" --command "sudo bash -s"; }

# ---------------------------------------------------------------- ZeTheta VM
say "ZeTheta ($ZT_VM): secrets, redeploy, webhook table, Zeckathon client"
zt_out="$(ssh_vm "$ZT_VM" "$ZT_ZONE" <<REMOTE
set -euo pipefail
PAYLOAD=\$(cat <<'P'
$payload
P
)
REPO=\$(dirname "\$(dirname "\$(find /home /opt /root /srv -maxdepth 4 -type f -path '*/deploy/deploy.sh' 2>/dev/null | head -1)")")
[[ -f "\$REPO/deploy/.env" ]] || { echo "ZT_ERROR no deploy/.env under \$REPO" ; exit 1; }
ENV="\$REPO/deploy/.env"; OWNER=\$(stat -c %U "\$REPO")
echo "ZT_INFO repo \$REPO (owner \$OWNER, branch \$(sudo -u "\$OWNER" git -C "\$REPO" rev-parse --abbrev-ref HEAD))" >&2
cp -p "\$ENV" "\$ENV.bak.\$(date +%Y%m%d%H%M%S)"
set_kv() { local t; t=\$(mktemp); grep -vE "^\$1=" "\$ENV" > "\$t" || true; printf "%s=%s\n" "\$1" "\$2" >> "\$t"; cat "\$t" > "\$ENV"; rm -f "\$t"; }
get_kv() { { grep -E "^\$1=" "\$ENV" || true; } | tail -n1 | cut -d= -f2- | sed -E "s/^[\"'](.*)[\"']\$/\1/"; }
while IFS= read -r line; do [[ -n "\$line" ]] && set_kv "\${line%%=*}" "\${line#*=}"; done <<< "\$PAYLOAD"
[[ -n "\$(get_kv RESULTS_WEBHOOK_SECRET)" ]] || set_kv RESULTS_WEBHOOK_SECRET "\$(openssl rand -hex 32)"
[[ -n "\$(get_kv CRON_SECRET)" ]] || set_kv CRON_SECRET "\$(openssl rand -hex 32)"
set_kv RESULTS_WEBHOOK_URLS "$ZECKATHON_URL/api/games/results"
chmod 600 "\$ENV"; chown "\$OWNER" "\$ENV"

sudo -u "\$OWNER" bash "\$REPO/deploy/deploy.sh" >&2
[[ -d "\$REPO/web/src/lib/social-auth" ]] || echo "ZT_WARN this branch has no social login code yet" >&2

cd "\$REPO/deploy"
COMPOSE=(docker compose --env-file "\$ENV" --profile tools run --rm --no-deps -T tools)
"\${COMPOSE[@]}" npx prisma db execute --stdin --schema prisma/schema.prisma >&2 <<'SQL'
DO \$\$ BEGIN
IF to_regclass('public."WebhookDelivery"') IS NULL THEN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WebhookDeliveryStatus') THEN
    CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('PENDING', 'DELIVERED', 'FAILED');
  END IF;
  CREATE TABLE "WebhookDelivery" (
    "id" UUID NOT NULL, "event" TEXT NOT NULL, "url" TEXT NOT NULL, "body" TEXT NOT NULL,
    "gameResultId" UUID,
    "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMPTZ(6), "lastStatusCode" INTEGER, "lastError" TEXT,
    "deliveredAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WebhookDelivery_pkey" PRIMARY KEY ("id"));
  CREATE INDEX "WebhookDelivery_status_nextAttemptAt_idx" ON "WebhookDelivery"("status", "nextAttemptAt");
  CREATE INDEX "WebhookDelivery_gameResultId_idx" ON "WebhookDelivery"("gameResultId");
  ALTER TABLE "WebhookDelivery" ADD CONSTRAINT "WebhookDelivery_gameResultId_fkey"
    FOREIGN KEY ("gameResultId") REFERENCES "GameResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;
END IF;
END \$\$;
SQL

echo "ZT_SITE=\$(get_kv SITE_ADDRESS)"
echo "ZT_WEBHOOK_SECRET=\$(get_kv RESULTS_WEBHOOK_SECRET)"
if ! "\${COMPOSE[@]}" npx tsx scripts/oauth-client.ts list 2>/dev/null | grep -qE " Zeckathon\$"; then
  "\${COMPOSE[@]}" npx tsx scripts/oauth-client.ts create --name "Zeckathon" \
    --redirect "$ZECKATHON_URL/api/auth/zetheta/callback" \
    --redirect "https://zeckathon.com/api/auth/zetheta/callback" \
    --redirect "http://localhost:5173/api/auth/zetheta/callback" \
    --logout-redirect "$ZECKATHON_URL/" --scopes "openid profile email" \
  | awk '/client_id/ {print "ZT_CLIENT_ID=" \$2} /client_secret/ {print "ZT_CLIENT_SECRET=" \$2}'
fi
REMOTE
)" || die "ZeTheta step failed: $(grep -E '^ZT_(ERROR|WARN)' <<<"${zt_out:-}" || true)"
grep -q '^ZT_ERROR' <<<"$zt_out" && die "$(grep '^ZT_ERROR' <<<"$zt_out")"
pick() { { grep -E "^$1=" <<<"$zt_out" || true; } | tail -n1 | cut -d= -f2-; }
ZT_SITE="$(pick ZT_SITE)"; WEBHOOK="$(pick ZT_WEBHOOK_SECRET)"
CID="$(pick ZT_CLIENT_ID)"; CSECRET="$(pick ZT_CLIENT_SECRET)"
[[ -n "$ZT_SITE" && -n "$WEBHOOK" ]] || die "ZeTheta step did not report its site address / webhook secret"

# -------------------------------------------------------------- Zeckathon VM
say "Zeckathon ($ZK_VM): issuer, client, webhook secret, redeploy"
zk_payload="PUBLIC_BASE_URL=$ZECKATHON_URL"$'\n'"ZETHETA_ISSUER=https://$ZT_SITE"$'\n'"ZETHETA_RESULTS_WEBHOOK_SECRET=$WEBHOOK"
if [[ -n "$CID" && -n "$CSECRET" ]]; then
  zk_payload+=$'\n'"ZETHETA_CLIENT_ID=$CID"$'\n'"ZETHETA_CLIENT_SECRET=$CSECRET"
fi
ssh_vm "$ZK_VM" "$ZK_ZONE" <<REMOTE
set -euo pipefail
ENV=/etc/zecathon/zecathon.env
[[ -f "\$ENV" ]] || { echo "missing \$ENV" >&2; exit 1; }
cp -p "\$ENV" "\$ENV.bak.\$(date +%Y%m%d%H%M%S)"
set_kv() { local t; t=\$(mktemp); grep -vE "^\$1=" "\$ENV" > "\$t" || true; printf "%s=%s\n" "\$1" "\$2" >> "\$t"; install -m 600 -o root -g root "\$t" "\$ENV"; rm -f "\$t"; }
while IFS= read -r line; do [[ -n "\$line" ]] && set_kv "\${line%%=*}" "\${line#*=}"; done <<'P'
$zk_payload
P
grep -q '^ZETHETA_CLIENT_ID=.' "\$ENV" || echo "WARN: no ZETHETA_CLIENT_ID yet (a Zeckathon client already existed on ZeTheta; rotate its secret there)" >&2
cd /opt/zecathon && git pull --ff-only origin main && bash gcp/update-vm.sh
REMOTE

say "Checks"
curl -fsS "$ZECKATHON_URL/api/auth/zetheta/config" && echo
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$ZECKATHON_URL/api/games/results" -H 'content-type: application/json' -d '{}')
echo "Webhook endpoint without a signature answers $code (401 = secret set, 404 = not set)"
printf '\n\033[1;32mDone.\033[0m ZeTheta: https://%s   Zeckathon: %s\n' "$ZT_SITE" "$ZECKATHON_URL"
