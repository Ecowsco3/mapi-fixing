// @ts-nocheck -- loosely-shaped upstream payloads, matching catalog.ts; runtime-verified.
// Music + staff endpoints. Music lives on upstream channelId 6 (subjectType 6).
// Verified upstream filter fields: genre, country, year, sort. Vibe, mood and
// audio are NOT upstream fields — they are curated presets that expand into one
// or more verified genre/country queries.
import type { IRouter, Request, Response } from "./shim";
import {
  UpstreamError,
  fetchDetail,
  fetchDetailRec,
  fetchDomainStreams,
  getJson,
  postJson,
} from "./moviebox";
import { TtlCache } from "./cache";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- upstream payloads are loosely shaped
type Raw = any;
type Query = { genre?: string; country?: string; year?: string };

const MUSIC_CHANNEL = 6;
const CREATOR = "Ecowsco";

export const MUSIC_SORTS: Record<string, string> = {
  "for-you": "ForYou",
  trending: "Hottest",
  latest: "Latest",
  "top-rated": "Rating",
};

export const MUSIC_GENRES = [
  "Pop", "Afrobeats", "Afropop", "Afrofusion", "Amapiano", "Gospel", "Hip Hop & Rap",
  "R&B", "Rock", "K-Pop", "Reggae", "Dancehall", "Bongo Flava", "Electronic",
  "Bollywood", "Punjabi", "Latin", "Indie", "Jazz", "Country", "Folk", "Classical",
  "Dangdut", "Nursery Rhymes",
];

export const MUSIC_COUNTRIES = [
  "Nigeria", "Kenya", "South Africa", "Ghana", "United States", "Korea", "India",
  "Indonesia", "Philippines", "Spain", "Canada", "Pakistan", "Bangladesh", "Jamaica", "France",
];

type Preset = { label: string; description: string; queries: Query[] };

export const MUSIC_VIBES: Record<string, Preset> = {
  party: { label: "Party", description: "Dance-floor Afrobeats, Amapiano and Dancehall", queries: [{ genre: "Afrobeats" }, { genre: "Amapiano" }, { genre: "Dancehall" }] },
  chill: { label: "Chill", description: "Laid-back R&B, Afropop and Jazz", queries: [{ genre: "R&B" }, { genre: "Afropop" }, { genre: "Jazz" }] },
  workout: { label: "Workout", description: "High-energy Hip Hop, Rock and Electronic", queries: [{ genre: "Hip Hop & Rap" }, { genre: "Rock" }, { genre: "Electronic" }] },
  worship: { label: "Worship", description: "Gospel and praise music", queries: [{ genre: "Gospel" }] },
  kids: { label: "Kids", description: "Nursery rhymes and children's songs", queries: [{ genre: "Nursery Rhymes" }] },
  throwback: { label: "Throwback", description: "Older pop and R&B hits", queries: [{ genre: "Pop", year: "2010" }, { genre: "R&B", year: "2005" }] },
};

export const MUSIC_MOODS: Record<string, Preset> = {
  happy: { label: "Happy", description: "Bright Afropop and Pop", queries: [{ genre: "Afropop" }, { genre: "Pop" }] },
  romantic: { label: "Romantic", description: "Love songs from R&B and Afrofusion", queries: [{ genre: "R&B" }, { genre: "Afrofusion" }] },
  energetic: { label: "Energetic", description: "Hip Hop, Amapiano and Dancehall", queries: [{ genre: "Hip Hop & Rap" }, { genre: "Amapiano" }, { genre: "Dancehall" }] },
  calm: { label: "Calm", description: "Jazz, Classical and Folk", queries: [{ genre: "Jazz" }, { genre: "Classical" }, { genre: "Folk" }] },
  uplifting: { label: "Uplifting", description: "Gospel and Reggae", queries: [{ genre: "Gospel" }, { genre: "Reggae" }] },
};

export const MUSIC_AUDIO: Record<string, Preset> = {
  english: { label: "English", description: "Music from the US and Canada", queries: [{ country: "United States" }, { country: "Canada" }] },
  naija: { label: "Naija / Yoruba / Pidgin", description: "Music from Nigeria", queries: [{ country: "Nigeria" }] },
  swahili: { label: "Swahili", description: "Bongo Flava and Kenyan music", queries: [{ genre: "Bongo Flava" }, { country: "Kenya" }] },
  zulu: { label: "South African", description: "Amapiano and South African music", queries: [{ country: "South Africa" }] },
  korean: { label: "Korean", description: "K-Pop", queries: [{ genre: "K-Pop" }] },
  hindi: { label: "Hindi / Punjabi", description: "Bollywood and Punjabi", queries: [{ genre: "Bollywood" }, { genre: "Punjabi" }] },
  spanish: { label: "Spanish", description: "Latin music", queries: [{ genre: "Latin" }, { country: "Spain" }] },
  indonesian: { label: "Indonesian", description: "Dangdut and Indonesian music", queries: [{ country: "Indonesia" }] },
};

const listCache = new TtlCache<unknown>(3 * 60 * 1000);
const detailCache = new TtlCache<unknown>(5 * 60 * 1000);
const homeCache = new TtlCache<unknown>(5 * 60 * 1000);

// ── helpers ──────────────────────────────────────────────────────────────────
function origin(req: Request) {
  const proto = req.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.protocol;
  const host = req.get("x-forwarded-host")?.split(",")[0]?.trim() || req.get("host");
  return `${proto}://${host}`;
}

function ok(res: Response, data: unknown) {
  res.json({ code: 200, creator: CREATOR, success: true, data });
}

function fail(req: Request, res: Response, err: unknown) {
  const status = err instanceof UpstreamError ? err.status : 502;
  req.log?.error({ err }, "music endpoint failure");
  res.status(status).json({ error: err instanceof Error ? err.message : "Unknown error" });
}

function int(value: string | undefined, name: string, def: number, min = 1, max = 100) {
  if (value === undefined || value === "") return def;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new UpstreamError(`Invalid query parameter: ${name} (expected integer ${min}-${max})`, 400);
  }
  return n;
}

function str(v: string | undefined) {
  const s = v?.trim();
  return s ? s : undefined;
}

function key(s: string) {
  return s.trim().toLowerCase().replace(/\s+/g, "-");
}

function matchName(list: string[], value: string) {
  return list.find((x) => x.toLowerCase() === value.trim().toLowerCase()) ?? value.trim();
}

export function resolveSort(value?: string) {
  if (!value) return "ForYou";
  const k = key(value);
  if (MUSIC_SORTS[k]) return MUSIC_SORTS[k];
  const raw = Object.values(MUSIC_SORTS).find((v) => v.toLowerCase() === value.toLowerCase());
  if (raw) return raw;
  throw new UpstreamError(`Unknown sort "${value}". Use one of: ${Object.keys(MUSIC_SORTS).join(", ")}`, 400);
}

function formatDuration(sec?: number) {
  if (!sec || sec <= 0) return null;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? h + ":" : ""}${mm}:${String(s).padStart(2, "0")}`;
}

function artistsOf(item: Raw) {
  return ((item.staffList ?? []) as Raw[]).map((s) => ({
    id: s.staffId != null ? String(s.staffId) : null,
    name: s.name ?? null,
    role: s.character ?? null,
    avatar: s.avatarUrl || null,
  }));
}

export function normalizeTrack(item: Raw, base: string) {
  const id = String(item.subjectId);
  const genres = String(item.genre ?? "").split(",").map((g) => g.trim()).filter(Boolean);
  return {
    id,
    title: item.title ?? "",
    artists: artistsOf(item),
    genres,
    country: item.countryName || null,
    releaseDate: item.releaseDate || null,
    year: item.releaseDate ? Number(String(item.releaseDate).slice(0, 4)) || null : null,
    duration: item.duration ?? null,
    durationText: formatDuration(item.duration),
    cover: item.cover?.url
      ? { url: item.cover.url, width: item.cover.width ?? null, height: item.cover.height ?? null }
      : null,
    detailPath: item.detailPath ?? null,
    links: {
      detail: `${base}/api/music/detail?id=${id}`,
      play: `${base}/api/music/play?id=${id}`,
    },
  };
}

type Pager = { page: number; perPage: number; hasMore: boolean; totalCount: number | null };

async function filterOnce(q: Query & { sort: string; page: number; perPage: number }) {
  const raw = await postJson<Raw>("/wefeed-h5api-bff/subject/filter", {
    channelId: MUSIC_CHANNEL,
    page: q.page,
    perPage: q.perPage,
    sort: q.sort,
    ...(q.genre ? { genre: q.genre } : {}),
    ...(q.country ? { country: q.country } : {}),
    ...(q.year ? { year: q.year } : {}),
  });
  return { items: (raw.items ?? []) as Raw[], hasMore: Boolean(raw.pager?.hasMore), total: Number(raw.pager?.totalCount ?? 0) };
}

/** Runs one or more upstream queries, interleaves results and removes duplicates. */
async function runQueries(queries: Query[], opts: { sort: string; page: number; perPage: number; base: string }) {
  const each = Math.max(1, Math.ceil(opts.perPage / queries.length));
  const results = await Promise.all(queries.map((q) => filterOnce({ ...q, sort: opts.sort, page: opts.page, perPage: each })));
  const seen = new Set<string>();
  const items: Raw[] = [];
  for (let i = 0; i < each; i++) {
    for (const r of results) {
      const it = r.items[i];
      if (!it || it.subjectType !== MUSIC_CHANNEL) continue;
      const id = String(it.subjectId);
      if (seen.has(id)) continue;
      seen.add(id);
      items.push(it);
    }
  }
  const pager: Pager = {
    page: opts.page,
    perPage: opts.perPage,
    hasMore: results.some((r) => r.hasMore),
    totalCount: queries.length === 1 ? (results[0]?.total ?? null) : null,
  };
  return { pager, items: items.slice(0, opts.perPage).map((i) => normalizeTrack(i, opts.base)) };
}

async function searchMusic(keyword: string, page: number, perPage: number, base: string) {
  const raw = await postJson<Raw>("/wefeed-h5api-bff/subject/search", {
    keyword, page, perPage, subjectType: MUSIC_CHANNEL,
  });
  const items = ((raw.items ?? []) as Raw[]).filter((i) => i.subjectType === MUSIC_CHANNEL);
  const pager: Pager = { page, perPage, hasMore: Boolean(raw.pager?.hasMore), totalCount: Number(raw.pager?.totalCount ?? 0) };
  return { pager, items: items.map((i) => normalizeTrack(i, base)) };
}

function presetOrThrow(map: Record<string, Preset>, kind: string, value: string) {
  const p = map[key(value)];
  if (!p) throw new UpstreamError(`Unknown ${kind} "${value}". Use one of: ${Object.keys(map).join(", ")}`, 400);
  return p;
}

/** Combined filter: every parameter is optional and they stack. */
export async function combinedMusic(query: Raw, base: string) {
  const page = int(query.page, "page", 1, 1, 500);
  const perPage = int(query.perPage, "perPage", 20, 1, 50);
  const q = str(query.q) ?? str(query.keyword);
  const applied: Record<string, string | null> = {
    q: q ?? null, genre: null, country: null, year: null, vibe: null, mood: null, audio: null, sort: null,
  };
  if (q) {
    const data = await searchMusic(q, page, perPage, base);
    const g = str(query.genre)?.toLowerCase();
    const c = str(query.country)?.toLowerCase();
    if (g) applied.genre = matchName(MUSIC_GENRES, query.genre!);
    if (c) applied.country = matchName(MUSIC_COUNTRIES, query.country!);
    if (g || c) {
      data.items = data.items.filter((t: Raw) =>
        (!c || String(t.country ?? "").toLowerCase() === c) &&
        (!g || (t.genres as string[]).some((x) => x.toLowerCase().includes(g) || g.includes(x.toLowerCase()))));
      data.pager.totalCount = null;
    }
    return { ...data, applied };
  }
  const sort = resolveSort(str(query.sort));
  applied.sort = Object.keys(MUSIC_SORTS).find((k) => MUSIC_SORTS[k] === sort) ?? sort;

  const base0: Query = {};
  if (str(query.genre)) base0.genre = applied.genre = matchName(MUSIC_GENRES, query.genre!);
  if (str(query.country)) base0.country = applied.country = matchName(MUSIC_COUNTRIES, query.country!);
  if (str(query.year)) {
    if (!/^\d{4}$/.test(query.year!.trim())) throw new UpstreamError("Invalid query parameter: year (expected YYYY)", 400);
    base0.year = applied.year = query.year!.trim();
  }

  // Presets expand into several queries; explicit genre/country/year win.
  let queries: Query[] = [base0];
  for (const [kind, map] of [["vibe", MUSIC_VIBES], ["mood", MUSIC_MOODS], ["audio", MUSIC_AUDIO]] as const) {
    const v = str(query[kind]);
    if (!v) continue;
    const preset = presetOrThrow(map, kind, v);
    applied[kind] = key(v);
    const next: Query[] = [];
    for (const cur of queries) for (const pq of preset.queries) next.push({ ...pq, ...stripEmpty(cur) });
    queries = dedupeQueries(next).slice(0, 6);
  }
  const data = await runQueries(queries, { sort, page, perPage, base });
  return { ...data, applied };
}

function stripEmpty(q: Query): Query {
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v)) as Query;
}

function dedupeQueries(qs: Query[]) {
  const m = new Map<string, Query>();
  for (const q of qs) m.set(JSON.stringify([q.genre, q.country, q.year]), q);
  return [...m.values()];
}

function presetList(map: Record<string, Preset>, kind: string, base: string) {
  return Object.entries(map).map(([value, p]) => ({
    value, label: p.label, description: p.description, url: `${base}/api/music/${kind}?name=${value}`,
  }));
}

export function filterOptions(base: string) {
  return {
    genres: MUSIC_GENRES.map((g) => ({ value: g, url: `${base}/api/music/genre?name=${encodeURIComponent(g)}` })),
    countries: MUSIC_COUNTRIES.map((c) => ({ value: c, url: `${base}/api/music/country?name=${encodeURIComponent(c)}` })),
    vibes: presetList(MUSIC_VIBES, "vibe", base),
    moods: presetList(MUSIC_MOODS, "mood", base),
    audio: presetList(MUSIC_AUDIO, "audio", base),
    sorts: Object.entries(MUSIC_SORTS).map(([value]) => ({ value, url: `${base}/api/music/sort?by=${value}` })),
    years: { format: "YYYY", example: "2025" },
  };
}

async function mapLimit<T, R>(xs: T[], n: number, fn: (x: T) => Promise<R>) {
  const out: R[] = new Array(xs.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; out[k] = await fn(xs[k]); } }));
  return out;
}

function cached(cache: TtlCache<unknown>, k: string, fn: () => Promise<unknown>) {
  const hit = cache.get(k);
  if (hit) return Promise.resolve(hit);
  return fn().then((v) => (cache.set(k, v), v));
}

// ── routes ───────────────────────────────────────────────────────────────────
export function registerMusicRoutes(router: IRouter) {
  const list = (forced?: (q: Raw) => Raw) =>
    async (req: Request, res: Response) => {
      try {
        const query = forced ? forced(req.query) : req.query;
        const base = origin(req);
        const data = await cached(listCache, JSON.stringify(query), () => combinedMusic(query, base));
        ok(res, data);
      } catch (err) { fail(req, res, err); }
    };

  // The combined filter interface: /api/music?genre=&country=&year=&vibe=&mood=&audio=&sort=&q=
  router.get("/music", list());
  router.get("/music/list", list());

  router.get("/music/search", async (req, res) => {
    const q = str(req.query.q) ?? str(req.query.keyword);
    if (!q) { res.status(400).json({ error: "Missing required parameter: q" }); return; }
    return list((x) => ({ q, page: x.page, perPage: x.perPage }))(req, res);
  });

  const single = (kind: string, param: string, options: (base: string) => unknown) =>
    async (req: Request, res: Response) => {
      const value = str(req.query[param]);
      if (!value) { ok(res, { [kind]: null, options: options(origin(req)) }); return; }
      return list((x) => ({ ...x, [param]: undefined, [kind]: value }))(req, res);
    };
  router.get("/music/genre", single("genre", "name", (b) => filterOptions(b).genres));
  router.get("/music/country", single("country", "name", (b) => filterOptions(b).countries));
  router.get("/music/vibe", single("vibe", "name", (b) => filterOptions(b).vibes));
  router.get("/music/mood", single("mood", "name", (b) => filterOptions(b).moods));
  router.get("/music/audio", single("audio", "name", (b) => filterOptions(b).audio));
  router.get("/music/sort", single("sort", "by", (b) => filterOptions(b).sorts));

  router.get("/music/filters", async (req, res) => {
    const base = origin(req);
    ok(res, {
      endpoint: `${base}/api/music`,
      description: "All parameters are optional and can be combined. q switches to keyword search.",
      params: {
        q: "Keyword search (artist, song, album)",
        genre: "One of options.genres",
        country: "One of options.countries",
        year: "Release year, YYYY",
        vibe: "One of options.vibes",
        mood: "One of options.moods",
        audio: "Language/region, one of options.audio",
        sort: "One of options.sorts (default for-you)",
        page: "Page number, default 1",
        perPage: "1-50, default 20",
      },
      examples: [
        `${base}/api/music?genre=Afrobeats&sort=latest`,
        `${base}/api/music?vibe=party&country=Nigeria`,
        `${base}/api/music?mood=romantic&year=2024`,
        `${base}/api/music?q=burna%20boy`,
      ],
      options: filterOptions(base),
    });
  });

  router.get("/music/categories", async (req, res) => {
    try {
      const base = origin(req);
      const data = await cached(homeCache, "categories", async () => {
        const genres = await mapLimit(MUSIC_GENRES, 4, async (g) => {
          const r = await filterOnce({ genre: g, sort: "Hottest", page: 1, perPage: 1 }).catch(() => null);
          const top = r?.items[0];
          return { name: g, cover: top?.cover?.url ?? null, url: `${base}/api/music/genre?name=${encodeURIComponent(g)}` };
        });
        return {
          genres: genres.filter((g) => g.cover),
          vibes: presetList(MUSIC_VIBES, "vibe", base),
          moods: presetList(MUSIC_MOODS, "mood", base),
          audio: presetList(MUSIC_AUDIO, "audio", base),
        };
      });
      ok(res, data);
    } catch (err) { fail(req, res, err); }
  });

  router.get("/music/homepage", async (req, res) => {
    try {
      const base = origin(req);
      const rails: Array<{ title: string; query: Record<string, string> }> = [
        { title: "Trending now", query: { sort: "trending" } },
        { title: "New releases", query: { sort: "latest" } },
        { title: "Top rated", query: { sort: "top-rated" } },
        { title: "Afrobeats", query: { genre: "Afrobeats" } },
        { title: "Amapiano", query: { genre: "Amapiano" } },
        { title: "Hip Hop & Rap", query: { genre: "Hip Hop & Rap" } },
        { title: "Gospel", query: { genre: "Gospel" } },
        { title: "R&B", query: { genre: "R&B" } },
        { title: "K-Pop", query: { genre: "K-Pop" } },
      ];
      const data = await cached(homeCache, "home", async () => ({
        sections: await Promise.all(rails.map(async (r) => {
          const d = await combinedMusic({ ...r.query, perPage: "12" }, base).catch(() => null);
          const qs = new URLSearchParams(r.query).toString();
          return { title: r.title, more: `${base}/api/music?${qs}`, items: d?.items ?? [] };
        })),
      }));
      ok(res, data);
    } catch (err) { fail(req, res, err); }
  });

  router.get("/music/detail", async (req, res) => {
    try {
      const id = str(req.query.id) ?? str(req.query.subjectId);
      if (!id) { res.status(400).json({ error: "Missing required parameter: id" }); return; }
      const base = origin(req);
      const data = await cached(detailCache, `d:${id}`, async () => {
        const [raw, rec] = await Promise.all([
          fetchDetail({ subjectId: id }) as Promise<Raw>,
          (fetchDetailRec({ subjectId: id, perPage: 12 }) as Promise<Raw>).catch(() => ({ items: [] })),
        ]);
        const subject = raw.subject as Raw | undefined;
        if (!subject) throw new UpstreamError("Track not found", 404);
        if (subject.subjectType !== MUSIC_CHANNEL) throw new UpstreamError("This id is not a music title", 404);
        const track = normalizeTrack({ ...subject, staffList: raw.stars ?? subject.staffList }, base);
        const qualities = ((raw.resource?.seasons?.[0]?.resolutions ?? []) as Raw[]).map((r) => `${r.resolution}p`);
        return {
          ...track,
          description: subject.description || null,
          qualities,
          related: ((rec.items ?? []) as Raw[]).filter((i) => i.subjectType === MUSIC_CHANNEL).map((i) => normalizeTrack(i, base)),
        };
      });
      ok(res, data);
    } catch (err) { fail(req, res, err); }
  });

  router.get("/music/play", async (req, res) => {
    try {
      const id = str(req.query.id) ?? str(req.query.subjectId);
      if (!id) { res.status(400).json({ error: "Missing required parameter: id" }); return; }
      const base = origin(req);
      const raw = (await fetchDetail({ subjectId: id })) as Raw;
      const subject = raw.subject as Raw | undefined;
      if (!subject?.detailPath) throw new UpstreamError("Track not found", 404);
      const { streams } = await fetchDomainStreams({ subjectId: id, detailPath: subject.detailPath });
      const sources = (streams as Raw[]).filter((s) => s.url).map((s) => {
        const resolution = Number(s.resolutions) || null;
        const u = new URL(`${base}/api/download`);
        u.searchParams.set("subjectId", id);
        if (resolution) u.searchParams.set("resolution", String(resolution));
        const d = new URL(u); d.searchParams.set("download", "1");
        return {
          quality: resolution ? `${resolution}p` : "auto",
          format: String(s.format ?? "mp4").toLowerCase(),
          size: s.size != null ? Number(s.size) : null,
          duration: s.duration ?? null,
          stream_url: u.toString(),
          download_url: d.toString(),
        };
      });
      if (!sources.length) throw new UpstreamError("No playable sources found for this track", 404);
      ok(res, { id, title: subject.title ?? "", durationText: formatDuration(subject.duration), sources });
    } catch (err) { fail(req, res, err); }
  });

  // ── staff (artists, cast & crew) ───────────────────────────────────────────
  async function staffWorks(id: string, page: number, perPage: number) {
    return getJson<Raw>("/wefeed-h5api-bff/staff/subject-list", { staffId: id, page, perPage });
  }

  /** Listing rows carry no credits, so credits come from each work's detail. */
  async function creditsFor(items: Raw[], max: number) {
    const details = await Promise.all(items.slice(0, max).map((i) =>
      (fetchDetail({ subjectId: String(i.subjectId) }) as Promise<Raw>).catch(() => null)));
    return details.map((d) => ((d?.stars ?? []) as Raw[]));
  }

  function workItem(i: Raw, base: string) {
    const t = normalizeTrack(i, base);
    const isMusic = i.subjectType === MUSIC_CHANNEL;
    return {
      ...t,
      type: i.subjectType,
      links: isMusic ? t.links : { detail: `${base}/api/detail?subjectId=${t.id}`, play: `${base}/api/download?subjectId=${t.id}` },
    };
  }

  router.get("/staff/works", async (req, res) => {
    try {
      const id = str(req.query.id) ?? str(req.query.staffId);
      if (!id) { res.status(400).json({ error: "Missing required parameter: id" }); return; }
      const page = int(req.query.page, "page", 1, 1, 500);
      const perPage = int(req.query.perPage, "perPage", 20, 1, 20);
      const base = origin(req);
      const raw = await staffWorks(id, page, perPage);
      ok(res, {
        pager: { page, perPage, hasMore: Boolean(raw.pager?.hasMore), totalCount: Number(raw.pager?.totalCount ?? 0) },
        items: ((raw.items ?? []) as Raw[]).map((i) => workItem(i, base)),
      });
    } catch (err) { fail(req, res, err); }
  });

  router.get("/staff/detail", async (req, res) => {
    try {
      const id = str(req.query.id) ?? str(req.query.staffId);
      if (!id) { res.status(400).json({ error: "Missing required parameter: id" }); return; }
      const base = origin(req);
      const raw = await staffWorks(id, 1, 20);
      const items = (raw.items ?? []) as Raw[];
      const credits = (await creditsFor(items, 3)).flat().filter((s) => String(s.staffId) === id);
      if (!credits.length && !items.length) throw new UpstreamError("Staff member not found", 404);
      const first = credits[0] ?? {};
      const roles = [...new Set(credits.map((c) => c.character).filter(Boolean))];
      const genres = new Map<string, number>();
      for (const i of items) for (const g of String(i.genre ?? "").split(",")) if (g.trim()) genres.set(g.trim(), (genres.get(g.trim()) ?? 0) + 1);
      ok(res, {
        id,
        name: first.name ?? null,
        avatar: first.avatarUrl || null,
        roles,
        detailPath: first.detailPath ?? null,
        workCount: Number(raw.pager?.totalCount ?? items.length),
        topGenres: [...genres].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([g]) => g),
        knownFor: items.slice(0, 8).map((i) => workItem(i, base)),
        links: {
          works: `${base}/api/staff/works?id=${id}`,
          related: `${base}/api/staff/related?id=${id}`,
        },
      });
    } catch (err) { fail(req, res, err); }
  });

  router.get("/staff/related", async (req, res) => {
    try {
      const id = str(req.query.id) ?? str(req.query.staffId);
      if (!id) { res.status(400).json({ error: "Missing required parameter: id" }); return; }
      const limit = int(req.query.limit, "limit", 20, 1, 50);
      const base = origin(req);
      const raw = await staffWorks(id, 1, 20);
      const counts = new Map<string, { s: Raw; n: number }>();
      for (const stars of await creditsFor((raw.items ?? []) as Raw[], 12)) {
        for (const s of stars) {
          const sid = String(s.staffId ?? "");
          if (!sid || sid === id) continue;
          const cur = counts.get(sid);
          if (cur) cur.n += 1; else counts.set(sid, { s, n: 1 });
        }
      }
      const related = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, limit).map(({ s, n }) => ({
        id: String(s.staffId),
        name: s.name ?? null,
        role: s.character ?? null,
        avatar: s.avatarUrl || null,
        sharedWorks: n,
        links: { detail: `${base}/api/staff/detail?id=${s.staffId}` },
      }));
      ok(res, { id, related });
    } catch (err) { fail(req, res, err); }
  });
}
