#!/usr/bin/env bash
# ECOWSCO dev stack launcher — detached so it survives the shell exiting.
#
# Usage:  ./start.sh          start whatever isn't running
#         ./start.sh status   just probe and report
#         ./start.sh stop     kill by pid (never by name pattern)
#         ./start.sh restart  stop then start
set -u

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT" || exit 1

API_PORT="${API_PORT:-3001}"
WEB_PORT="${WEB_PORT:-5173}"
API_LOG=/tmp/api.log
WEB_LOG=/tmp/web.log

probe() { # probe <url> -> http status code, or 000
  curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$1" 2>/dev/null || echo 000
}

api_url() { echo "http://127.0.0.1:${API_PORT}/api/healthz"; }
web_url() { echo "http://127.0.0.1:${WEB_PORT}/"; }

# --- find a live process for a component by walking /proc (ps is blind here) ---
find_pid() { # find_pid <marker>
  local marker="$1" p c
  for p in $(ls /proc | grep -E '^[0-9]+$'); do
    c="$(tr '\0' ' ' 2>/dev/null < /proc/$p/cmdline)" || continue
    case "$c" in
      *"$marker"*)
        case "$c" in *"dsh --profile"*|*"for p in"*) continue ;; esac
        echo "$p"
        return 0
        ;;
    esac
  done
  return 1
}

stop_one() { # stop_one <marker> <label>
  local marker="$1" label="$2" pid
  while pid="$(find_pid "$marker")"; do
    echo "stopping ${label} (pid ${pid})"
    kill -9 "$pid" 2>/dev/null
    sleep 0.3
  done
}

do_stop() {
  # children before parents, so pnpm has nothing left to respawn
  stop_one "vite/bin/vite.js" "web"
  stop_one "dist/index.mjs" "api"
  stop_one "@workspace/api-server" "api"
  stop_one "run dev" "web"
}

do_status() {
  local a w m
  a="$(probe "$(api_url)")"
  w="$(probe "$(web_url)")"
  m="$(probe "http://127.0.0.1:${WEB_PORT}/src/main.tsx")"
  echo "api       ${a}  $(api_url)"
  echo "web       ${w}  $(web_url)"
  echo "main.tsx  ${m}  http://127.0.0.1:${WEB_PORT}/src/main.tsx"
  [ "$a" = "200" ] && [ "$w" = "200" ] && [ "$m" = "200" ]
}

# --- API on 3001 ---
start_api() {
  if [ "$(probe "$(api_url)")" = "200" ]; then
    echo "api  already up on ${API_PORT}"
    return 0
  fi
  : > "$API_LOG"
  # Redirect the subshell's own stdio to /dev/null BEFORE backgrounding it.
  # Otherwise the detached child inherits this script's stdout, so anything
  # piping us (e.g. `./start.sh | tail`) blocks forever waiting for EOF.
  ( cd "$ROOT" && PORT=$API_PORT NODE_ENV=development setsid pnpm \
      --filter @workspace/api-server run dev \
      > "$API_LOG" 2>&1 < /dev/null & ) > /dev/null 2>&1
  echo "api  starting on ${API_PORT}"
}

# --- Docs site on 5173 ---
# Vite builds its fs.allow list from process.cwd() while its root comes from
# import.meta.dirname. With fs.strict:true, a cwd outside the project makes
# every request answer a bare 404 with an empty log. So we MUST cd here.
start_web() {
  if [ "$(probe "$(web_url)")" = "200" ]; then
    echo "web  already up on ${WEB_PORT}"
    return 0
  fi
  : > "$WEB_LOG"
  ( cd "$ROOT/artifacts/ecowsco" && PORT=$WEB_PORT BASE_PATH=/ setsid pnpm run dev \
      > "$WEB_LOG" 2>&1 < /dev/null & ) > /dev/null 2>&1
  echo "web  starting on ${WEB_PORT}"
}

# --- preflight: kill servers that were launched with a bogus working directory ---
# Vite derives its fs.allow list from process.cwd(). With fs.strict:true, a cwd
# outside the project makes every request for a document answer a bare 404 with
# no log line at all. Such a process is useless even though it holds the port.
preflight() {
  local bad pid c
  bad=""
  for pid in $(ls /proc | grep -E '^[0-9]+$'); do
    c="$(tr '\0' ' ' 2>/dev/null < /proc/$pid/cmdline)" || continue
    case "$c" in
      *vite/bin/vite.js*|*vite.js*|*dist/index.mjs*)
        case "$(readlink /proc/$pid/cwd 2>/dev/null)" in
          /|/data/*) bad="$bad $pid" ;;
        esac
        ;;
    esac
  done
  if [ -n "$bad" ]; then
    echo "preflight  killing server(s) with bogus cwd:${bad}"
    kill -9 $bad 2>/dev/null
    sleep 1
  fi
}

wait_ready() {
  local a="" w="" m="" i
  for i in $(seq 1 90); do
    a="$(probe "$(api_url)")"
    w="$(probe "$(web_url)")"
    if [ "$a" = "200" ] && [ "$w" = "200" ]; then
      # a 200 on / is NOT enough — that was the rollup napi bug hiding behind
      # a healthy-looking index.html. The module graph must compile too.
      m="$(probe "http://127.0.0.1:${WEB_PORT}/src/main.tsx")"
      if [ "$m" = "200" ]; then
        echo
        echo "READY  api:${a}  web:${w}  main.tsx:${m}"
        echo "  -> http://localhost:${WEB_PORT}"
        echo "  -> http://localhost:${API_PORT}/api/healthz"
        return 0
      fi
      echo "  ...web responding but main.tsx -> ${m} (compiling, or broken)"
    fi
    sleep 1
  done
  echo
  echo "TIMEOUT  api:${a:-000}  web:${w:-000}  main.tsx:${m:-000}"
  echo "--- ${WEB_LOG} (last 30) ---"
  tail -n 30 "$WEB_LOG" 2>/dev/null
  echo "--- ${API_LOG} (last 15) ---"
  tail -n 15 "$API_LOG" 2>/dev/null
  return 1
}

case "${1:-start}" in
  status)  do_status ;;
  stop)    do_stop; echo "stopped" ;;
  restart) do_stop; sleep 1; preflight; start_api; start_web; wait_ready ;;
  start)   preflight; start_api; start_web; wait_ready ;;
  *) echo "usage: $0 [start|status|stop|restart]"; exit 2 ;;
esac
