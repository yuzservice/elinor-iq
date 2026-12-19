#!/usr/bin/env bash
# Fast incremental update on the `production` branch.
# Usage on server:
#   elinor-update              (after first run, symlinked at /usr/local/bin/elinor-update)
#   /opt/elinor-iq/update.sh   (add --full to force rebuilding all images)
set -euo pipefail

DEPLOY_BRANCH="production"
TARGET="/opt/elinor-iq"
FORCE_FULL=false
for arg in "$@"; do
  case "$arg" in
    --full) FORCE_FULL=true ;;
  esac
done

if [[ "$(id -u)" -ne 0 ]]; then
  exec sudo bash "$0" "$@"
fi

if [[ ! -d "$TARGET/.git" ]]; then
  echo "نصب پیدا نشد. اول install.sh را اجرا کنید."
  exit 1
fi
cd "$TARGET"

# Create short global command once so future updates only need `elinor-update`
if [[ ! -e /usr/local/bin/elinor-update ]]; then
  ln -sf "$TARGET/update.sh" /usr/local/bin/elinor-update
fi

OLD_HEAD="$(git rev-parse HEAD)"
echo "در حال دریافت نسخه جدید از $DEPLOY_BRANCH..."
git fetch origin "$DEPLOY_BRANCH"
git reset --hard "origin/$DEPLOY_BRANCH"
NEW_HEAD="$(git rev-parse HEAD)"

if [[ "$OLD_HEAD" == "$NEW_HEAD" ]] && [[ "$FORCE_FULL" == false ]]; then
  echo "پروژه از قبل به‌روز است ($NEW_HEAD). برای بیلد کامل از --full استفاده کنید."
  exit 0
fi

CHANGED="$(git diff --name-only "$OLD_HEAD" "$NEW_HEAD" || true)"
has_change() { echo "$CHANGED" | grep -qE "$1"; }

NEED_BACKEND_BUILD=false
NEED_FRONTEND_BUILD=false
NEED_BACKEND_RESTART=false
NEED_FRONTEND_RESTART=false
NEED_NGINX_RESTART=false

if [[ "$FORCE_FULL" == true ]]; then
  NEED_BACKEND_BUILD=true
  NEED_FRONTEND_BUILD=true
  NEED_BACKEND_RESTART=true
  NEED_FRONTEND_RESTART=true
  NEED_NGINX_RESTART=true
else
  has_change '^(backend/requirements\.txt|docker/backend\.Dockerfile)' && NEED_BACKEND_BUILD=true
  has_change '^(frontend/package(-lock)?\.json|docker/frontend\.Dockerfile)' && NEED_FRONTEND_BUILD=true
  has_change '^(backend/|docker/backend|docker/scheduler|docker/pulse-scheduler|docker-compose\.yml)' && NEED_BACKEND_RESTART=true
  has_change '^(frontend/|docker/frontend|docker-compose\.yml)' && NEED_FRONTEND_RESTART=true
  has_change '^(docker/nginx|docker-compose\.yml)' && NEED_NGINX_RESTART=true
fi

if [[ "$NEED_BACKEND_BUILD" == true ]]; then
  echo "تغییر در وابستگی‌های بک‌اند: ساخت مجدد ایمیج بک‌اند..."
  timeout 1800 docker compose build backend scheduler
fi

if [[ "$NEED_FRONTEND_BUILD" == true ]]; then
  echo "تغییر در وابستگی‌های فرانت‌اند: ساخت مجدد ایمیج فرانت‌اند..."
  timeout 1800 docker compose build frontend
fi

if [[ "$NEED_BACKEND_RESTART" == true ]] || [[ "$NEED_BACKEND_BUILD" == true ]]; then
  echo "به‌روزرسانی و ری‌استارت سرویس‌های بک‌اند (بدون دست زدن به postgres)..."
  docker compose up -d --no-deps --force-recreate backend scheduler pulse-scheduler
fi

if [[ "$NEED_FRONTEND_RESTART" == true ]] || [[ "$NEED_FRONTEND_BUILD" == true ]]; then
  echo "بیلد مجدد فرانت‌اند..."
  rm -f frontend/dist/index.html
  if [[ "$NEED_FRONTEND_BUILD" == true ]]; then
    docker compose up -d --no-deps --force-recreate frontend
  else
    docker compose restart frontend
  fi
  echo "در حال انتظار برای تکمیل بیلد فرانت‌اند..."
  for i in $(seq 1 60); do
    if [[ -f frontend/dist/index.html ]]; then
      break
    fi
    sleep 2
  done
  NEED_NGINX_RESTART=true
fi

if [[ "$NEED_NGINX_RESTART" == true ]]; then
  docker compose restart nginx
fi

domain=""
if [[ -f .env ]]; then
  domain="$(grep -E '^DOMAIN=' .env | head -1 | cut -d= -f2- || true)"
fi
cert="docker/certbot/conf/live/${domain}/fullchain.pem"
if [[ -n "$domain" && -f "$cert" ]]; then
  echo "گواهی SSL برای ${domain} موجود است و دوباره گرفته نمی‌شود."
else
  ./scripts/ensure-https.sh
fi

echo "آپدیت سریع تمام شد ($NEW_HEAD)."
