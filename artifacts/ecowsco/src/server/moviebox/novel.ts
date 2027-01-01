// @ts-nocheck -- loosely-shaped upstream payloads, matching live.ts; runtime-verified.
// NovelHub endpoints. Upstream: novelhubapp.com/wefeed-h5novel-bff (no auth token).
import type { IRouter, Request, Response } from "./shim";
import { UpstreamError, getNovelJson as getJson } from "./moviebox";
import { TtlCache } from "./cache";

const CREATOR = "Ecowsco";
const TEXT_HOST = "nacdn.novelhubapp.com";
const textCache = new TtlCache<string>(30 * 60_000, 200);

const str = (v) => { const s = Array.isArray(v) ? v[0] : v; return typeof s === "string" && s.trim() ? s.trim() : undefined; };
function num(req, res, name, def, max = 50) {
  const raw = str(req.query[name]);
  if (raw === undefined) return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) { res.status(400).json({ error: `Invalid parameter: ${name} must be a positive integer` }); return null; }
  return Math.min(n, max);
}

export function normalizeNovel(d) {
  return {
    novelId: String(d.novelId),
    title: d.title,
    author: d.author || null,
    summary: d.summary || null,
    cover: d.cover?.url ?? null,
    score: d.score ?? null,
    totalViews: d.totalViews ?? null,
    totalChapters: d.totalChapters ?? null,
    totalWords: d.totalWords ?? null,
    totalWordsFormat: d.totalWordsFormat ?? null,
    genres: d.genres ?? [],
    tags: d.tags ?? [],
    language: d.language || null,
    status: d.novelStatusDesc || null,
    detailPath: d.detailPath || null,
  };
}
const pager = (p) => p ? { page: Number(p.page) || 1, perPage: Number(p.perPage) || null, hasMore: Boolean(p.hasMore) } : null;

const ok = (res: Response, data: unknown) => res.json({ code: 200, creator: CREATOR, success: true, data });
function fail(res: Response, err: unknown) {
  const status = err instanceof UpstreamError ? err.status : 502;
  res.status(status >= 400 ? status : 502).json({ code: status, creator: CREATOR, success: false, error: (err as Error)?.message ?? "Upstream error" });
}

export function registerNovelRoutes(router: IRouter) {
  // /api/novel/home — curated rows (Best Novels, etc.)
  router.get("/novel/home", async (_req, res) => {
    try {
      const d = await getJson("/home/op-list");
      const sections = (d?.list ?? []).filter((s) => s.contentList?.length).map((s) => ({ title: s.title, items: s.contentList.map(normalizeNovel) }));
      ok(res, { total: sections.length, sections });
    } catch (e) { fail(res, e); }
  });

  // /api/novel/trending?page=&perPage=
  router.get("/novel/trending", async (req, res) => {
    const page = num(req, res, "page", 1, 1000); if (page === null) return;
    const perPage = num(req, res, "perPage", 20); if (perPage === null) return;
    try {
      const d = await getJson("/operation/content-list", { opConfig: 52, page, perPage });
      ok(res, { items: (d?.contentList ?? []).map(normalizeNovel), pager: pager(d?.pager) });
    } catch (e) { fail(res, e); }
  });

  // /api/novel/search?keyword=&page=&perPage=
  router.get("/novel/search", async (req, res) => {
    const keyword = str(req.query.keyword) ?? str(req.query.q);
    if (!keyword) { res.status(400).json({ error: "Missing required parameter: keyword" }); return; }
    const page = num(req, res, "page", 1, 1000); if (page === null) return;
    const perPage = num(req, res, "perPage", 20); if (perPage === null) return;
    try {
      const d = await getJson("/web/novel/search", { keyword, page, perPage });
      ok(res, { keyword, items: (d?.list ?? []).map(normalizeNovel), pager: pager(d?.pager) });
    } catch (e) { fail(res, e); }
  });

  // /api/novel/genres — list of genres
  router.get("/novel/genres", async (_req, res) => {
    try {
      const d = await getJson("/web/novel/genre-content-list", { genreId: 15, opConfId: 3, novelStatus: 0, orderType: 1, page: 1, perPage: 1 });
      const items = (d?.genres ?? []).map((g) => ({ genreId: String(g.genreId), name: g.name, cover: g.cover?.url ?? null }));
      ok(res, { total: items.length, items });
    } catch (e) { fail(res, e); }
  });

  // /api/novel/genre?genreId=&page=&perPage=
  router.get("/novel/genre", async (req, res) => {
    const genreId = str(req.query.genreId) ?? str(req.query.id);
    if (!genreId) { res.status(400).json({ error: "Missing required parameter: genreId" }); return; }
    const page = num(req, res, "page", 1, 1000); if (page === null) return;
    const perPage = num(req, res, "perPage", 20); if (perPage === null) return;
    try {
      const d = await getJson("/web/novel/genre-content-list", { genreId, opConfId: 3, novelStatus: 0, orderType: 1, page, perPage });
      ok(res, { genreId, items: (d?.list ?? []).map(normalizeNovel), pager: pager(d?.pager) });
    } catch (e) { fail(res, e); }
  });

  // /api/novel/chapters?novelId=&page=&perPage=
  router.get("/novel/chapters", async (req, res) => {
    const novelId = str(req.query.novelId) ?? str(req.query.id);
    if (!novelId) { res.status(400).json({ error: "Missing required parameter: novelId" }); return; }
    const page = num(req, res, "page", 1, 10000); if (page === null) return;
    const perPage = num(req, res, "perPage", 50, 100); if (perPage === null) return;
    try {
      const d = await getJson("/web/novel/chapter-list", { novelId, page: 1, perPage: 100 });
      // Upstream returns every chapter at once; page locally.
      const all = d?.chapterList ?? [];
      const items = all.slice((page - 1) * perPage, page * perPage).map((c) => ({
        chapterId: String(c.chapterId), seq: c.seq, title: c.chapterName, words: c.totalWords ?? null,
        url: c.fileUrl, read: `/api/novel/read?url=${encodeURIComponent(c.fileUrl)}`,
      }));
      ok(res, { novelId, page, perPage, totalChapters: all.length, hasMore: page * perPage < all.length, items });
    } catch (e) { fail(res, e); }
  });

  // /api/novel/read?url=<chapter fileUrl> — chapter text as JSON
  router.get("/novel/read", async (req, res) => {
    const raw = str(req.query.url);
    if (!raw) { res.status(400).json({ error: "Missing required parameter: url" }); return; }
    let u;
    try { u = new URL(raw); } catch { res.status(400).json({ error: "Invalid url" }); return; }
    if (u.protocol !== "https:" || u.hostname !== TEXT_HOST || !u.pathname.endsWith(".txt")) {
      res.status(400).json({ error: `url must be a NovelHub chapter file on ${TEXT_HOST}` }); return;
    }
    try {
      let text = textCache.get(u.href);
      if (text === undefined) {
        const r = await fetch(u.href);
        if (!r.ok) throw new UpstreamError(`Chapter fetch failed (${r.status})`, r.status === 404 ? 404 : 502);
        text = await r.text();
        textCache.set(u.href, text);
      }
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      ok(res, { title: lines[0] ?? null, paragraphs: lines.slice(1), words: text.split(/\s+/).filter(Boolean).length });
    } catch (e) { fail(res, e); }
  });
}
