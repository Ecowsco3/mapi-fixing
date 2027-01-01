import { describe, expect, it } from "vitest";
import catalogRouter from "../moviebox/catalog";
import { createReq, createRes } from "../moviebox/shim";

async function call(path: string) {
  const handler = catalogRouter.routes.get(path.split("?")[0] ?? path)!;
  const res = createRes();
  await handler(createReq(new Request(`http://localhost:8080/api${path}`)), res);
  return res.toResponse();
}

describe("novel endpoints", () => {
  it("registers all seven novel endpoints", () => {
    for (const p of ["home", "trending", "search", "genres", "genre", "chapters", "read"]) {
      expect(catalogRouter.routes.has(`/novel/${p}`)).toBe(true);
    }
  });
  it("requires keyword on search", async () => {
    expect((await call("/novel/search")).status).toBe(400);
  });
  it("only reads chapter files from the NovelHub file host", async () => {
    expect((await call("/novel/read?url=" + encodeURIComponent("https://evil.com/a.txt"))).status).toBe(400);
  });
});
