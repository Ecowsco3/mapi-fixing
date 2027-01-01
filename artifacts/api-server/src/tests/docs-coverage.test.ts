import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import catalogRouter from "../moviebox/catalog";

// The landing page used to advertise "31 Endpoints" while the API served far
// more, so the docs are checked against the router that actually answers
// requests: cards must cover every route, and the hero badge must match.
const landing = readFileSync(
  resolve(process.cwd(), "../ecowsco/src/components/landing/Landing.tsx"),
  "utf8",
);

const documented = new Set(
  [...landing.matchAll(/path:\s*["'](\/api\/[^"']+)["']/g)].map((m) => m[1]!),
);

const served = new Set(
  [...catalogRouter.routes.keys()].map((route) => `/api${route}`),
);

describe("endpoint documentation", () => {
  it("documents every route the server answers", () => {
    expect([...served].filter((p) => !documented.has(p))).toEqual([]);
    expect([...documented].filter((p) => !served.has(p))).toEqual([]);
  });

  it("shows the real endpoint count in the hero badge", () => {
    const badge = landing.match(/value:\s*"(\d+)",\s*label:\s*"Endpoints"/)?.[1];
    expect(Number(badge)).toBe(served.size);
    expect(Number(badge)).toBe(documented.size);
  });
});
