// @ts-nocheck -- loosely-shaped upstream payloads, matching catalog.ts; runtime-verified.
// Live sports endpoints. Source: the same upstream that powers MovieBox's
// "Football Live" rows (sportsnow.top): /wefeed-h5api-bff/live/* and /sport/aggregate-v1.
// Upstream ignores sportType on match-list-v5 but honours leagueId, so sport
// filtering is done locally on each match's `type`.
import type { IRouter, Request, Response } from "./shim";
import { UpstreamError, getPublicJson as getJson } from "./moviebox";
import { TtlCache } from "./cache";

const CREATOR = "Ecowsco";
export const SPORTS = ["football", "basketball", "cricket"];
const cache = new TtlCache<unknown>(60_000);

const STATUS: Record<string, string> = {
  MatchLiving: "live",
  MatchNotStart: "upcoming",
  MatchEnded: "ended",
};

function str(v: unknown) {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" && s.trim() ? s.trim() : undefined;
}

function cached<T>(k: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(k);
  if (hit) return Promise.resolve(hit as T);
  return fn().then((v) => (cache.set(k, v), v));
}

function team(t) {
  if (!t) return null;
  return { id: t.id, name: t.name, short: t.abbreviation || null, logo: t.avatar || null, score: t.score ?? null };
}

export function normalizeMatch(m) {
  const start = Number(m.startTime) || 0;
  const end = Number(m.endTime) || 0;
  const status = STATUS[m.status] ?? (m.statusLive === 1 ? "live" : String(m.status || "unknown").toLowerCase());
  return {
    id: m.id ?? m.matchId,
    sport: String(m.type || m.team1?.type || "").toLowerCase() || null,
    league: m.league || null,
    leagueId: m.leagueId || null,
    season: m.season || null,
    round: m.matchRound || null,
    status,
    statusText: m.timeDesc || null,
    startTime: start ? new Date(start).toISOString() : null,
    endTime: end ? new Date(end).toISOString() : null,
    home: team(m.team1),
    away: team(m.team2),
    hasStream: Boolean(m.playPath || (m.playSource && m.playSource.length)),
  };
}

async function rawMatches(leagueId?: string) {
  return cached("list:" + (leagueId ?? ""), async () => {
    const [list, agg] = await Promise.all([
      getJson("/wefeed-h5api-bff/live/match-list-v5", { leagueId }).catch(() => null),
      leagueId ? null : getJson("/wefeed-h5api-bff/sport/aggregate-v1").catch(() => null),
    ]);
    const all = [...(list?.list ?? []), ...(agg?.matchList ?? [])];
    if (!list && !agg) throw new UpstreamError("Live sports feed unavailable", 502);
    const seen = new Map();
    for (const m of all) if (m?.id && !seen.has(m.id)) seen.set(m.id, m);
    return [...seen.values()];
  });
}

async function leagues(sport: string) {
  return cached("leagues:" + sport, async () => {
    const d = await getJson("/wefeed-h5api-bff/live/league-tab", { sportType: sport });
    return (d?.list ?? []).filter((l) => l.id && l.id !== "0").map((l) => ({ id: l.id, name: l.localName || l.name, sport }));
  });
}

async function filtered(req: Request) {
  const sport = str(req.query.sport)?.toLowerCase();
  const leagueId = str(req.query.leagueId) ?? str(req.query.league_id);
  const leagueName = str(req.query.league)?.toLowerCase();
  let raw = await rawMatches(leagueId);
  let list = raw.map(normalizeMatch);
  if (sport) list = list.filter((m) => m.sport === sport);
  if (leagueName) list = list.filter((m) => m.league?.toLowerCase().includes(leagueName));
  return { list, raw, sport, leagueId };
}

const ok = (res: Response, data: unknown) => res.json({ code: 200, creator: CREATOR, success: true, data });
function fail(req: Request, res: Response, err: unknown) {
  const status = err instanceof UpstreamError ? err.status : 502;
  res.status(status >= 400 ? status : 502).json({ code: status, creator: CREATOR, success: false, error: (err as Error)?.message ?? "Upstream error" });
}

const byStart = (a, b) => (a.startTime ?? "").localeCompare(b.startTime ?? "");

export function registerLiveRoutes(router: IRouter) {
  // /api/live?sport=&league=&leagueId=&status=live|upcoming|ended|all
  router.get("/live", async (req, res) => {
    try {
      const { list } = await filtered(req);
      const want = str(req.query.status)?.toLowerCase() ?? "all";
      const items = want === "all" ? list : list.filter((m) => m.status === want);
      const counts = { live: 0, upcoming: 0, ended: 0 };
      for (const m of list) if (m.status in counts) counts[m.status]++;
      ok(res, { total: items.length, counts, sports: SPORTS, items: items.sort(byStart) });
    } catch (err) { fail(req, res, err); }
  });

  // /api/live/schedule?sport=&league=&leagueId=&date=YYYY-MM-DD — upcoming & live matches grouped by day (UTC)
  router.get("/live/schedule", async (req, res) => {
    try {
      const { list } = await filtered(req);
      const date = str(req.query.date);
      const items = list
        .filter((m) => m.status !== "ended" || str(req.query.includeEnded) === "true")
        .filter((m) => !date || m.startTime?.startsWith(date))
        .sort(byStart);
      const days: Record<string, unknown[]> = {};
      for (const m of items) (days[m.startTime?.slice(0, 10) ?? "unknown"] ??= []).push(m);
      ok(res, { total: items.length, days: Object.entries(days).map(([date, matches]) => ({ date, matches })) });
    } catch (err) { fail(req, res, err); }
  });

  // /api/live/leagues?sport=football
  router.get("/live/leagues", async (req, res) => {
    try {
      const sport = str(req.query.sport)?.toLowerCase();
      if (sport && !SPORTS.includes(sport)) {
        res.status(400).json({ error: `Unknown sport. Use one of: ${SPORTS.join(", ")}` });
        return;
      }
      const lists = await Promise.all((sport ? [sport] : SPORTS).map((s) => leagues(s).catch(() => [])));
      const items = lists.flat();
      ok(res, { total: items.length, items });
    } catch (err) { fail(req, res, err); }
  });

  // /api/live/stream?id=<matchId>
  router.get("/live/stream", async (req, res) => {
    try {
      const id = str(req.query.id) ?? str(req.query.matchId);
      if (!id) { res.status(400).json({ error: "Missing required parameter: id" }); return; }
      let raw = (await rawMatches()).find((m) => m.id === id);
      if (!raw) {
        const ls = (await Promise.all(SPORTS.map((s) => leagues(s).catch(() => [])))).flat();
        for (const l of ls) {
          raw = (await rawMatches(l.id).catch(() => [])).find((m) => m.id === id);
          if (raw) break;
        }
      }
      if (!raw) { res.status(404).json({ error: "Match not found" }); return; }
      const sources = [];
      if (raw.playPath) sources.push({ title: "Main", type: "hls", url: raw.playPath });
      for (const s of raw.playSource ?? []) if (s?.path) sources.push({ title: s.title || "Channel", type: "embed", url: s.path });
      const media = (arr) => (arr ?? []).map((x) => ({ title: x.title || null, url: x.path || x.url, cover: x.cover?.url ?? null })).filter((x) => x.url);
      ok(res, {
        match: normalizeMatch(raw),
        available: sources.length > 0,
        sources,
        replay: media(raw.replay),
        highlights: media(raw.highlights),
        note: sources.length ? undefined : "No stream yet — streams usually appear shortly before kick-off.",
      });
    } catch (err) { fail(req, res, err); }
  });
}
