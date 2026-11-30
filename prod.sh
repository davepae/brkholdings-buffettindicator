#!/usr/bin/env zsh
# Production mode: API on :8001, web app on :3001. Runs alongside ./dev.sh (8000/3000).
# Uses its own data cache (data-prod/) and frontend build (frontend/.next-prod).
#
#   ./prod.sh          start (builds the frontend first if there is no build yet)
#   ./prod.sh build    rebuild the frontend (after code changes), then start
#
# Ctrl-C stops both servers.
set -e
cd "${0:A:h}"
[[ -f ~/.zshenv ]] && source ~/.zshenv
command -v fnm >/dev/null && eval "$(fnm env)" && fnm use --silent-if-unchanged lts-latest >/dev/null 2>&1 || true

API_PORT=${API_PORT:-8001}
WEB_PORT=${WEB_PORT:-3001}
BIND_HOST=${BIND_HOST:-127.0.0.1}   # this Mac only; BIND_HOST=0.0.0.0 ./prod.sh to allow other devices on your network
export DATA_DIR="$PWD/data-prod"                 # read by the backend config
export API_ORIGIN="http://127.0.0.1:$API_PORT"   # where Next.js proxies /api
export NEXT_DIST_DIR=".next-prod"                # read by frontend/next.config.ts

# First run: seed the prod cache from the dev cache so nothing is re-downloaded.
if [[ ! -d data-prod && -d data ]]; then
  echo "Seeding data-prod/ from data/…"
  cp -R data data-prod
fi

if [[ "$1" == "build" || ! -f frontend/.next-prod/BUILD_ID ]]; then
  echo "Building frontend…"
  (cd frontend && pnpm build)
fi

(cd backend && uv run --no-dev uvicorn buffett_api.api:app --host 127.0.0.1 --port "$API_PORT") &
API_PID=$!
(cd frontend && pnpm start --port "$WEB_PORT" --hostname "$BIND_HOST") &
WEB_PID=$!
trap 'kill $API_PID $WEB_PID 2>/dev/null' INT TERM EXIT
echo "API → http://127.0.0.1:$API_PORT/api/health   Web → http://localhost:$WEB_PORT"
wait
