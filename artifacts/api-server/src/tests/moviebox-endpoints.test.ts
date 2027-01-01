import { describe, expect, it } from "vitest";

import catalogRouter from "../moviebox/catalog";
import { createReq, createRes } from "../moviebox/shim";

const ORIGIN = "http://localhost:8080";

async function call(path: string) {
  const handler = catalogRouter.routes.get(path.split("?")[0] ?? path);
  if (!handler) throw new Error(`No handler registered for ${path}`);
  const req = createReq(new Request(`${ORIGIN}/api${path}`));
  const res = createRes();
  await handler(req, res);
  return res.toResponse();
}

describe("moviebox API: added endpoints", () => {
  it("registers all six planned endpoints", () => {
    for (const path of [
      "/popular-search",
      "/search/suggest",
      "/coming-soon",
      "/browse",
      "/captions",
      "/navigation-tabs",
    ]) {
      expect(catalogRouter.routes.has(path)).toBe(true);
    }
  });

  it("requires keyword on /search/suggest", async () => {
    const response = await call("/search/suggest");
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "Missing required parameter: keyword",
    });
  });

  it("requires subjectId on /captions", async () => {
    const response = await call("/captions");
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "Missing required parameter: subjectId",
    });
  });

  it("rejects a non-numeric perPage on /search/suggest", async () => {
    const response = await call("/search/suggest?keyword=inc&perPage=abc");
    expect(response.status).toBe(400);
  });
});
