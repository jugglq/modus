#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ ! -f ".env" ]]; then
  echo "error: .env not found in $ROOT_DIR"
  echo "hint: cp .env.local.example .env && fill provider credentials"
  exit 1
fi

set -a
# shellcheck disable=SC1091
source ".env"
set +a

if [[ -z "${OPENAI_API_KEY:-}" ]]; then
  echo "error: OPENAI_API_KEY is empty in .env"
  exit 1
fi

if [[ "${OPENAI_API_MODE:-responses}" != "responses" ]]; then
  echo "warning: OPENAI_API_MODE is '${OPENAI_API_MODE:-}', expected 'responses'"
fi

LOG_FILE="$(mktemp -t modus-provider-smoke.XXXXXX.log)"
API_PID=""

cleanup() {
  if [[ -n "$API_PID" ]]; then
    kill "$API_PID" >/dev/null 2>&1 || true
    wait "$API_PID" >/dev/null 2>&1 || true
  fi
}

trap cleanup EXIT

echo "starting API for provider smoke test..."
npx tsx apps/api/src/index.ts >"$LOG_FILE" 2>&1 &
API_PID="$!"

for _ in {1..30}; do
  if curl -sS "http://127.0.0.1:3001/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

if ! curl -sS "http://127.0.0.1:3001/health" >/dev/null 2>&1; then
  echo "error: API did not become healthy"
  echo "--- api log ---"
  tail -n 120 "$LOG_FILE" || true
  exit 1
fi

request_json() {
  local method="$1"
  local url="$2"
  local body="${3:-}"

  if [[ -n "$body" ]]; then
    curl -sS -X "$method" "$url" -H "content-type: application/json" -d "$body" -w $'\n%{http_code}'
  else
    curl -sS -X "$method" "$url" -H "content-type: application/json" -w $'\n%{http_code}'
  fi
}

split_http() {
  local input="$1"
  local body_var="$2"
  local code_var="$3"
  local code="${input##*$'\n'}"
  local body="${input%$'\n'*}"
  printf -v "$body_var" "%s" "$body"
  printf -v "$code_var" "%s" "$code"
}

project_resp="$(request_json "POST" "http://127.0.0.1:3001/v1/projects" '{"prompt":"Provider smoke test: validate project-conversation-message flow over responses connectivity"}')"
split_http "$project_resp" project_body project_code
if [[ "$project_code" != "201" ]]; then
  echo "error: project creation failed (status=$project_code)"
  echo "$project_body"
  echo "--- api log ---"
  tail -n 120 "$LOG_FILE" || true
  exit 1
fi
project_id="$(node -e 'const obj=JSON.parse(process.argv[1]); process.stdout.write(obj.project?.id ?? "");' "$project_body")"

conv_resp="$(request_json "POST" "http://127.0.0.1:3001/v1/projects/${project_id}/conversations" '{"title":"provider-smoke"}')"
split_http "$conv_resp" conv_body conv_code
if [[ "$conv_code" != "201" ]]; then
  echo "error: conversation creation failed (status=$conv_code)"
  echo "$conv_body"
  echo "--- api log ---"
  tail -n 120 "$LOG_FILE" || true
  exit 1
fi
conversation_id="$(node -e 'const obj=JSON.parse(process.argv[1]); process.stdout.write(obj.conversation?.id ?? "");' "$conv_body")"

message_resp="$(request_json "POST" "http://127.0.0.1:3001/v1/projects/${project_id}/conversations/${conversation_id}/messages" '{"content":"请仅回复：provider smoke ok"}')"
split_http "$message_resp" message_body message_code
if [[ "$message_code" != "200" ]]; then
  echo "error: message request failed (status=$message_code)"
  echo "$message_body"
  echo "--- api log ---"
  tail -n 120 "$LOG_FILE" || true
  exit 1
fi

assistant_reply="$(node -e 'const obj=JSON.parse(process.argv[1]); process.stdout.write(obj.assistantMessage?.content ?? "");' "$message_body")"
if [[ -z "$assistant_reply" ]]; then
  echo "error: assistant reply is empty"
  echo "$message_body"
  exit 1
fi

echo "provider smoke test passed"
echo "project_id=$project_id"
echo "conversation_id=$conversation_id"
echo "assistant_reply=$assistant_reply"
