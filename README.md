# modus

Monorepo skeleton for a world-model-driven SaaS MVP.

## Quick start

1. Install dependencies:

```bash
npm install
```

2. Copy local environment template:

```bash
cp .env.local.example .env
```

Fill `.env` with your provider credentials/endpoints:
- `OPENAI_API_KEY` (required)
- `OPENAI_BASE_URL` (required for third-party OpenAI-compatible endpoint)
- `OPENAI_API_MODE=responses` (default)
- `OPENAI_AGENTS_ENABLE_TOOLS` (optional; auto: OpenAI host=true, third-party=false)
- `AGENT_SKILL=auto|<skill_id>` (default `auto`; override only)
- `SKILL_AUTO_MIN_SCORE` (default `2`; auto-routing threshold)
- `SKILL_REGISTRY_JSON` (optional custom skill registry JSON)
- `SEARCH_PROVIDER=disabled|duckduckgo|tavily` (default `disabled`)
- `SEARCH_API_KEY` (required only when `SEARCH_PROVIDER=tavily`)
- `MCP_SERVERS_JSON` (optional JSON array of MCP server configs)
- `PROJECT_BACKEND=postgres` (default; use `memory` for local testing only)
- `EVIDENCE_BACKEND=postgres` (default; use `memory` for local testing only)
- `WORLD_MODEL_BACKEND=postgres` (default; use `memory` for local testing only)

3. Run all apps on host:

```bash
npm run dev
```

This starts:
- API on `http://127.0.0.1:3001`
- Web on `http://127.0.0.1:3000`
- Worker in background loop

Optional DB migration command:

```bash
npm run db:migrate
```

## Chat MVP flow (Project + Conversation)

1. Create project:

```bash
curl -s http://127.0.0.1:3001/v1/projects \
  -H 'content-type: application/json' \
  -d '{"prompt":"Buy a large NEV SUV in China market with budget around 200k"}'
```

2. Create conversation under project:

```bash
curl -s http://127.0.0.1:3001/v1/projects/<project_id>/conversations \
  -H 'content-type: application/json' \
  -d '{"title":"initial chat"}'
```

3. Send message:

```bash
curl -s http://127.0.0.1:3001/v1/projects/<project_id>/conversations/<conversation_id>/messages \
  -H 'content-type: application/json' \
  -d '{"content":"I want 3 candidate models first"}'
```

4. Read conversation:

```bash
curl -s http://127.0.0.1:3001/v1/projects/<project_id>/conversations/<conversation_id>
```

Project CRUD:

```bash
# list projects
curl -s http://127.0.0.1:3001/v1/projects

# get one project
curl -s http://127.0.0.1:3001/v1/projects/<project_id>

# update project
curl -s http://127.0.0.1:3001/v1/projects/<project_id> \
  -X PUT \
  -H 'content-type: application/json' \
  -d '{"prompt":"Buy a large NEV SUV in China + HK market"}'

# delete project
curl -i http://127.0.0.1:3001/v1/projects/<project_id> -X DELETE
```

## Evidence

Current behavior:
- Posting a message does NOT create chat evidence by default.
- Evidence is created by:
  - runtime-provided tool/mcp drafts (`tool_result` / `mcp_result`)
  - manual create endpoint (`sourceType=manual`)

Search tool behavior:
- If `SEARCH_PROVIDER` is enabled and provider tool-calling is compatible, runtime exposes `search_web` to the agent.
- For third-party OpenAI-compatible endpoints, runtime defaults to server-side search injection (no agent tool-calling) to avoid provider 400 compatibility errors.
- `search_web` results are persisted as `tool_result` evidence (one evidence item per search result).
- Agent is instructed to call search before factual/current/comparative conclusions.

Skill behavior:
- Default is auto-routing from skill registry (project + latest user message scoring).
- `AGENT_SKILL` is only an override switch, mainly for debug/forced runs.
- `SKILL_REGISTRY_JSON` lets you register or override skills without code changes.
- Skill profile controls planning/instruction strategy only; data model remains unified.

MCP behavior:
- MCP is optional and configuration-driven.
- If `MCP_SERVERS_JSON` is set and tool-calling is enabled, MCP tools are available to the agent.
- MCP tool outputs are persisted as `mcp_result` evidence.

Minimal MCP config example:

```bash
export MCP_SERVERS_JSON='[
  {
    "name": "travel-data",
    "transport": "streamable_http",
    "url": "https://your-mcp-host/mcp"
  }
]'
```

Skills API:

```bash
curl -s http://127.0.0.1:3001/v1/skills
```

API:

```bash
# list evidence in a project
curl -s http://127.0.0.1:3001/v1/projects/<project_id>/evidence

# list with filters/pagination
curl -s "http://127.0.0.1:3001/v1/projects/<project_id>/evidence?sourceType=tool_result&conversationId=<conversation_id>&limit=20&offset=0"

# evidence stats by source type
curl -s http://127.0.0.1:3001/v1/projects/<project_id>/evidence/stats

# get one evidence item
curl -s http://127.0.0.1:3001/v1/evidence/<evidence_id>

# create manual evidence
curl -s http://127.0.0.1:3001/v1/projects/<project_id>/evidence \
  -H 'content-type: application/json' \
  -d '{"sourceType":"manual","title":"note","content":"operator note","sourceUrl":"https://example.com"}'
```

To trigger runtime search evidence quickly, send a message like:

```bash
curl -s http://127.0.0.1:3001/v1/projects/<project_id>/conversations/<conversation_id>/messages \
  -H 'content-type: application/json' \
  -d '{"content":"请搜索 2026 年中国 20 万级中大型新能源 SUV 候选，并给出来源链接"}'
```

Search flow logs (quick checklist):
- Backend runtime logs:
  - `runtime.search.start`
  - `runtime.search.complete`
  - `runtime.chat.complete`
- Backend API logs:
  - `api.chat.message_received`
  - `api.chat.runtime_completed`
  - `api.chat.evidence_persisted`
- Frontend (dev console):
  - `[web] chat.send.start`
  - `[web] chat.send.success`
  - `[web] evidence.list.loaded`

## World model

API:

```bash
# create a new world snapshot (auto-incremented version)
curl -s http://127.0.0.1:3001/v1/projects/<project_id>/world/snapshots \
  -H 'content-type: application/json' \
  -d '{
    "summary":"initial car candidate graph",
    "entities":[{"id":"car_1","type":"Car","label":"Li Auto L6"}],
    "edges":[],
    "evidenceIds":[]
  }'

# get latest snapshot
curl -s http://127.0.0.1:3001/v1/projects/<project_id>/world/latest

# list snapshots (version history)
curl -s "http://127.0.0.1:3001/v1/projects/<project_id>/world/versions?limit=20&offset=0"

# get a specific version
curl -s http://127.0.0.1:3001/v1/projects/<project_id>/world/versions/1
```

5. Run provider connectivity smoke test:

```bash
npm run test:provider
```

This script starts the API, runs the full `Project -> Conversation -> Message` flow,
and prints the assistant response.

## Apps

- `@modus/web`: frontend shell
- `@modus/api`: API service
- `@modus/worker`: async/agent worker

## Environment profiles

`modus` supports local and cloud endpoint profiles through environment variables.

- Local example: `.env.local.example`
- Cloud example: `.env.cloud.example`

The API/worker default to local addresses if variables are missing:
- `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/modus`
- `REDIS_URL=redis://127.0.0.1:6379`
- `STORAGE_ENDPOINT=http://127.0.0.1:9000`

For cloud deployment, set `RUNTIME_PROFILE=cloud` and provide managed service URLs.
If `OPENAI_API_KEY` is missing, API/worker startup will fail.

## Packages

- `@modus/domain-core`
- `@modus/shared-types`
- `@modus/agent-runtime`
- `@modus/change-dsl`
- `@modus/policy-rules`
- `@modus/projection-engine`
- `@modus/observability`
