# ECOWSCO MOVIES API

A public REST API for movie, TV, music, live sports, staff, and novel catalogs, with interactive endpoint documentation.

## Run & Operate

- `pnpm --filter @workspace/ecowsco run dev` — run the documentation website
- `pnpm --filter @workspace/api-server run dev` — run the public API server
- `pnpm --filter @workspace/api-server run test` — verify endpoint registration, validation, and documentation coverage
- `pnpm run typecheck` — full typecheck across workspace packages

No database, authentication, or API keys are required.

## Stack

- pnpm workspaces, React, Vite, Tailwind CSS
- API: Express 5, esbuild, Zod

## Where things live

- `artifacts/ecowsco/src/components/landing/Landing.tsx` — interactive endpoint docs and Try it cards
- `artifacts/ecowsco/src/styles.css` — imported dark theme
- `artifacts/api-server/src/moviebox/` — upstream API clients and endpoint handlers
- `artifacts/api-server/src/routes/ecowsco.ts` — bridge from the shared Express API to imported handlers
- `artifacts/api-server/src/tests/` — regression tests for the imported API

## Architecture decisions

- The imported API is read-only and calls the upstream catalog service; the Replit Postgres scaffold is intentionally unused.
- API behavior stays in its shared artifact so the same endpoints remain available to other future Replit artifacts.

## Product

The site documents 42 public endpoints and lets developers submit example requests from the browser. The API covers movie and TV catalogs, music, live sports, staff, and novels.

## User preferences

_No additional standing preferences recorded._

## Gotchas

The original endpoint handlers use a small Express-compatible shim. Add new imported handlers under `artifacts/api-server/src/moviebox/` and keep the endpoint documentation and regression tests in sync.

## Pointers

- The API is proxied under `/api`; the website uses relative `/api/...` requests.
- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
