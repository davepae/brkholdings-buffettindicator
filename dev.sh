#!/usr/bin/env zsh
# Start the API (port 8000) and the web app (port 3000). Ctrl-C stops both.
set -e
cd "${0:A:h}"
[[ -f ~/.zshenv ]] && source ~/.zshenv
command -v fnm >/dev/null && eval "$(fnm env)" && fnm use --silent-if-unchanged lts-latest >/dev/null 2>&1 || true

# Let the page work when opened by this Mac's name (http://<name>:3000), not only localhost.
short=$(hostname -s)
export DEV_ORIGINS="$short,$short.local,$(hostname -f)"

(cd backend && uv run uvicorn buffett_api.api:app --host 127.0.0.1 --port 8000 --reload) &
API_PID=$!
(cd frontend && pnpm dev --port 3000) &
WEB_PID=$!
trap 'kill $API_PID $WEB_PID 2>/dev/null' INT TERM EXIT
echo "API → http://127.0.0.1:8000/api/health   Web → http://localhost:3000"
wait
