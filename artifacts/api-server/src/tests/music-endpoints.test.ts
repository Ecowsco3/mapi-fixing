import { describe, expect, it } from "vitest";
import catalogRouter from "../moviebox/catalog";
import { createReq, createRes } from "../moviebox/shim";
import { resolveSort } from "../moviebox/music";

async function call(path: string) {
  const handler = catalogRouter.routes.get(path.split("?")[0] ?? path);
  if (!handler) throw new Error(`No handler for ${path}`);
  const res = createRes();
  await handler(createReq(new Request(`http://localhost:8080/api${path}`)), res);
  return res.toResponse();
}

describe("music + staff endpoints", () => {
  it("registers the 13 music endpoints, the combined filter and 3 staff endpoints", () => {
    for (const p of ["search", "homepage", "categories", "filters", "genre", "vibe", "mood", "audio", "country", "sort", "list", "detail", "play"]) {
      expect(catalogRouter.routes.has(`/music/${p}`)).toBe(true);
    }
    expect(catalogRouter.routes.has("/music")).toBe(true);
    for (const p of ["detail", "works", "related"]) expect(catalogRouter.routes.has(`/staff/${p}`)).toBe(true);
  });

  it("maps friendly sort names to upstream values", () => {
    expect(resolveSort("trending")).toBe("Hottest");
    expect(resolveSort("latest")).toBe("Latest");
    expect(resolveSort("top-rated")).toBe("Rating");
    expect(resolveSort(undefined)).toBe("ForYou");
    expect(() => resolveSort("bogus")).toThrow();
  });

  it("rejects an unknown vibe with 400", async () => {
    expect((await call("/music/vibe?name=nope")).status).toBe(400);
  });

  it("requires q on /music/search and id on detail/play/staff", async () => {
    for (const p of ["/music/search", "/music/detail", "/music/play", "/staff/detail", "/staff/works", "/staff/related"]) {
      expect((await call(p)).status).toBe(400);
    }
  });

  it("lists options when no name is given", async () => {
    const body = (await (await call("/music/mood")).json()) as {
      data: { options: { value: string }[] };
    };
    expect(body.data.options.map((o: { value: string }) => o.value)).toContain("romantic");
  });
});
