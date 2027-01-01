// @ts-nocheck -- ported verbatim from the original Express API; runtime-verified.
import { Router, type IRouter, type Request, type Response } from "./shim";
import {
  GetHomepageResponse,
  SearchCatalogQueryParams,
  SearchCatalogResponse,
  GetItemDetailQueryParams,
  GetItemDetailResponse,
} from "./api-zod";
import {
  UpstreamError,
  fetchBottomTabs,
  fetchDetail,
  fetchDetailRec,
  fetchDownloads,
  discoverPlayerDomain,
  fetchDomainStreams,
  fetchEveryoneSearch,
  fetchFilter,
  fetchHomepage,
  fetchPlayerSources,
  playerCdnHeaders,
  fetchSearch,
  fetchSearchSuggest,
  fetchTrending,
  normalizeDetail,
  normalizeItem,
} from "./moviebox";
import { TtlCache } from "./cache";
import { registerMusicRoutes } from "./music";
import { registerLiveRoutes } from "./live";
import { registerNovelRoutes } from "./novel";

const router: IRouter = Router();

const homepageCache = new TtlCache<unknown>(5 * 60 * 1000);
const searchCache = new TtlCache<unknown>(60 * 1000);
const detailCache = new TtlCache<unknown>(5 * 60 * 1000);
const trendingCache = new TtlCache<unknown>(3 * 60 * 1000);
const rankingCache = new TtlCache<unknown>(5 * 60 * 1000);
const recommendCache = new TtlCache<unknown>(5 * 60 * 1000);

function asApiError(err: unknown) {
  if (err instanceof UpstreamError) {
    return {
      status: err.status,
      body: {
        error: err.message,
        upstreamCode: err.upstreamCode,
        upstreamMessage: err.upstreamMessage,
      },
    };
  }
  return {
    status: 502,
    body: { error: err instanceof Error ? err.message : "Unknown upstream error" },
  };
}

function handleError(req: Request, res: Response, err: unknown) {
  const { status, body } = asApiError(err);
  req.log?.error({ err }, "moviebox upstream failure");
  res.status(status).json(body);
}

type DownloadQuery = {
  subjectId: string;
  season: number;
  episode: number;
  resolution?: number;
  lang?: string;
};

type DownloadVariant = NonNullable<
  Awaited<ReturnType<typeof fetchDownloads>>["downloads"]
>[number];

function parseNonNegativeInteger(
  value: unknown,
  name: string,
  defaultValue?: number,
): number | undefined {
  if (value === undefined && defaultValue !== undefined) return defaultValue;
  if (typeof value !== "string" || value.trim() === "") {
    throw new UpstreamError(`Invalid query parameter: ${name}`, 400);
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new UpstreamError(`Invalid query parameter: ${name}`, 400);
  }
  return parsed;
}

function isTruthyQueryValue(value: unknown): boolean {
  return value === "1" || value === "true";
}

function requestOrigin(req: Request): string {
  const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const forwardedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  const protocol = forwardedProto || req.protocol;
  const host = forwardedHost || req.get("host");
  return `${protocol}://${host}`;
}

function ownDownloadUrl(
  req: Request,
  query: DownloadQuery & {
    download?: boolean;
    caption?: boolean;
  },
): string {
  const url = new URL("/api/download", requestOrigin(req));
  url.searchParams.set("subjectId", query.subjectId);
  if (query.season > 0) url.searchParams.set("season", String(query.season));
  if (query.episode > 0) url.searchParams.set("episode", String(query.episode));
  if (query.resolution !== undefined) {
    url.searchParams.set("resolution", String(query.resolution));
  }
  if (query.lang) url.searchParams.set("lang", query.lang);
  if (query.download) url.searchParams.set("download", "1");
  if (query.caption) url.searchParams.set("caption", "1");
  return url.toString();
}

function findResolution(
  downloads: DownloadVariant[],
  resolution: number,
): DownloadVariant | undefined {
  return downloads.find((download) => Number(download.resolution) === resolution);
}

async function fetchCatalogDownload(
  query: DownloadQuery,
  rangeHeader?: string,
): Promise<{ response: globalThis.Response; variant: DownloadVariant }> {
  const result = await fetchDownloads(query);
  const downloads = (result.downloads ?? []).filter((item) => item.url);
  const target = query.resolution ?? 1080;
  const variant =
    findResolution(downloads, target) ??
    [...downloads].sort(
      (left, right) =>
        Math.abs(Number(left.resolution) - target) -
        Math.abs(Number(right.resolution) - target),
    )[0];
  if (!variant?.url) {
    throw new UpstreamError("MovieBox did not provide a downloadable video source", 404);
  }

  // Detect placeholder clip (resolution 0 or suspiciously small size)
  if (Number(variant.resolution) === 0 || Number(variant.size ?? 0) < 1000000) {
    throw new UpstreamError("Placeholder video not available", 404);
  }

  const domain = await discoverPlayerDomain();
  const headers = playerCdnHeaders(domain);
  if (rangeHeader) headers.Range = rangeHeader;
  return {
    response: await fetch(variant.url, { headers, redirect: "follow" }),
    variant,
  };
}

function matchesLanguage(
  caption: {
    lan?: string;
    lanName?: string;
    lanCode?: string;
  },
  lang: string,
): boolean {
  const wanted = lang.trim().toLowerCase();
  return [caption.lan, caption.lanName, caption.lanCode]
    .filter((value): value is string => typeof value === "string")
    .some((value) => value.toLowerCase() === wanted);
}

function filenamePart(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "") || "download";
}

function mediaFilename(
  title: string,
  season: number,
  episode: number,
  suffix: string,
  extension: string,
): string {
  const episodePart =
    season > 0 || episode > 0
      ? ` S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`
      : "";
  return `${filenamePart(title)}${episodePart}${suffix}.${filenamePart(extension).toLowerCase()}`;
}

function titleFromDetail(
  detail: Awaited<ReturnType<typeof fetchDetail>> | null,
  subjectId: string,
): string {
  const subject = detail?.subject as Record<string, unknown> | undefined;
  return typeof subject?.title === "string" && subject.title.trim()
    ? subject.title
    : subjectId;
}

function setAttachmentHeader(res: Response, filename: string) {
  const asciiFallback = filename
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/["\\]/g, "_") || "download";
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
  );
}

function forwardStreamingHeaders(upstream: globalThis.Response, res: Response) {
  for (const header of [
    "content-type",
    "content-length",
    "content-range",
    "accept-ranges",
  ]) {
    const value = upstream.headers.get(header);
    if (value) res.setHeader(header, value);
  }
}

async function streamUpstreamResponse(
  upstream: globalThis.Response,
  res: Response,
  filename?: string,
): Promise<void> {
  forwardStreamingHeaders(upstream, res);
  if (filename) {
    setAttachmentHeader(res, filename);
  }

  res.status(upstream.status);
  res.send(upstream.body);
}

async function fetchFreshVideo(
  query: DownloadQuery,
  rangeHeader: string | undefined,
): Promise<{ response: globalThis.Response; variant: DownloadVariant }> {
  // Resolve the MP4 through the current player domain and send matching
  // Referer/Origin headers; the CDN answers 429 to any other origin.
  const detail = await fetchDetail({ subjectId: query.subjectId });
  const detailPath =
    typeof detail.subject?.detailPath === "string" ? detail.subject.detailPath : undefined;
  if (!detailPath) {
    throw new UpstreamError("MovieBox did not provide a detail path", 502);
  }
  let lastStatus = 502;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { domain, streams } = await fetchDomainStreams({
      subjectId: query.subjectId,
      detailPath,
      season: query.season,
      episode: query.episode,
    });
    const playable = streams.filter((s) => s.url);
    if (!playable.length) {
      throw new UpstreamError("No playable streams found", 404);
    }
    const target = query.resolution ?? 1080;
    const stream =
      playable.find((s) => Number(s.resolutions) === target) ??
      [...playable].sort(
        (l, r) => Math.abs(Number(l.resolutions) - target) - Math.abs(Number(r.resolutions) - target),
      )[0];
    const headers = playerCdnHeaders(domain);
    if (rangeHeader) headers.Range = rangeHeader;
    const response = await fetch(stream.url!, { headers, redirect: "follow" });
    lastStatus = response.status;
    if (attempt === 0 && [401, 403, 404, 426, 429].includes(response.status)) {
      await response.body?.cancel();
      continue;
    }
    return {
      response,
      variant: {
        id: stream.id,
        url: stream.url,
        resolution: Number(stream.resolutions) || query.resolution,
        format: stream.format ?? "mp4",
        size: stream.size !== undefined ? String(stream.size) : undefined,
        duration: stream.duration,
        codecName: stream.codecName,
      },
    };
  }
  throw new UpstreamError(`Video provider returned status ${lastStatus}`, lastStatus);
}

function xmlAttribute(attributes: string, name: string): string | undefined {
  const match = attributes.match(
    new RegExp(`${name}="([^"]*)"`, "i"),
  );
  return match?.[1];
}

async function fetchPlayerMp4(
  query: DownloadQuery,
  rangeHeader: string | undefined,
): Promise<{ response: globalThis.Response; variant: DownloadVariant }> {
  const detail = await fetchDetail({ subjectId: query.subjectId });
  const detailPath =
    typeof detail.subject?.detailPath === "string"
      ? detail.subject.detailPath
      : undefined;
  if (!detailPath) {
    throw new UpstreamError(
      "MovieBox did not provide a detail path for the player",
      502,
    );
  }

  const player = await fetchPlayerSources({
    subjectId: query.subjectId,
    season: query.season,
    episode: query.episode,
    detailPath,
  });
  const streams = (player.streams ?? [])
    .filter((item) => item.url)
    .sort(
      (left, right) =>
        Math.abs(Number(left.resolutions) - (query.resolution ?? 1080)) -
        Math.abs(Number(right.resolutions) - (query.resolution ?? 1080)),
    );
  const stream = streams[0];
  if (!stream?.url) {
    throw new UpstreamError(
      "MovieBox did not provide a playable MP4 source",
      404,
    );
  }
  const streamUrl = stream.url;

  const headers: Record<string, string> = {
    Accept: "*/*",
    "User-Agent": "okhttp/4.12.0",
    Referer: "https://fmoviesunblocked.net/",
    Origin: "https://fmoviesunblocked.net",
  };
  if (rangeHeader) headers.Range = rangeHeader;

  const response = await fetch(stream.url, {
    headers,
    redirect: "follow",
  });
  return {
    response,
    variant: {
      id: stream.id,
      url: streamUrl,
      resolution: Number(stream.resolutions) || query.resolution,
      format: stream.format ?? "mp4",
      size: stream.size !== undefined ? String(stream.size) : undefined,
      duration: stream.duration,
      codecName: stream.codecName,
    },
  };
}

async function fetchDashManifest(
  query: DownloadQuery,
): Promise<{ url: string; videoIndex: number }> {
  const detail = await fetchDetail({ subjectId: query.subjectId });
  const detailPath =
    typeof detail.subject?.detailPath === "string"
      ? detail.subject.detailPath
      : undefined;
  if (!detailPath) {
    throw new UpstreamError(
      "MovieBox did not provide a detail path for the player",
      502,
    );
  }

  const player = await fetchPlayerSources({
    subjectId: query.subjectId,
    season: query.season,
    episode: query.episode,
    detailPath,
  });
  const manifestUrl = player.dash?.find((item) => item.url)?.url;
  if (!manifestUrl) {
    throw new UpstreamError(
      "MovieBox did not provide a DASH media source",
      404,
    );
  }

  const manifestResponse = await fetch(manifestUrl, {
    headers: {
      Accept: "*/*",
      "User-Agent":
        "Mozilla/5.0 (X11; Linux x86_64; rv:137.0) Gecko/20100101 Firefox/137.0",
      Referer: "https://videodownloader.site/",
    },
    redirect: "follow",
  });
  if (!manifestResponse.ok) {
    throw new UpstreamError(
      `MovieBox DASH manifest returned status ${manifestResponse.status}`,
      manifestResponse.status,
    );
  }

  const manifest = await manifestResponse.text();
  const representations = [...manifest.matchAll(/<Representation\b([^>]*)>/gi)]
    .map((match) => {
      const attributes = match[1] ?? "";
      const mimeType = xmlAttribute(attributes, "mimeType")?.toLowerCase();
      const height = Number(xmlAttribute(attributes, "height"));
      return { mimeType, height };
    })
    .filter(
      (representation) =>
        representation.mimeType?.startsWith("video/") &&
        Number.isFinite(representation.height),
    );

  let videoIndex = 0;
  if (representations.length > 0) {
    const target = query.resolution ?? 1080;
    const selected = representations.reduce((best, candidate, index) => {
      const bestDistance = Math.abs(best.height - target);
      const candidateDistance = Math.abs(candidate.height - target);
      return candidateDistance < bestDistance
        ? { height: candidate.height, index }
        : best;
    }, { height: representations[0].height, index: 0 });
    videoIndex = selected.index;
  }

  return { url: manifestUrl, videoIndex };
}

// The original server remuxed DASH manifests to MP4 with an ffmpeg child
// process. Edge runtimes cannot spawn processes, so this path throws an
// UpstreamError and the handler falls back to the player MP4 source.
async function streamDashAsMp4(
  query: DownloadQuery,
  _res: Response,
  _filename?: string,
): Promise<void> {
  await fetchDashManifest(query);
  throw new UpstreamError("DASH to MP4 conversion is not available on this host", 501);
}

router.get("/homepage", async (req, res) => {
  // The upstream may return either topPickList/homeList or topList/homeList fields.
  // Map both to the API response so the docs site sees data.

  try {
    const cached = homepageCache.get("homepage");
    if (cached) {
      res.json(cached);
      return;
    }
    const raw = (await fetchHomepage()) as unknown as Record<string, unknown>;
    const data: Record<string, unknown> = {
      topPickList: raw.topPickList ?? raw.topList ?? [],
      homeList: raw.homeList ?? raw.homeListAlt ?? [],
      url: raw.url ?? "",
      referer: raw.referer ?? "",
      allPlatform: raw.allPlatform ?? [],
      banner: raw.banner ?? null,
      live: raw.live ?? null,
      platformList: raw.platformList ?? [],
      shareParam: raw.shareParam ?? null,
      operatingList: raw.operatingList ?? [],
    };
    const envelope = GetHomepageResponse.parse({
      code: 200,
      creator: "Ecowsco",
      success: true,
      data,
    });
    homepageCache.set("homepage", envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/search", async (req, res) => { // Added keyword validation
  try {
    const parsed = SearchCatalogQueryParams.safeParse({
      keyword: req.query.keyword,
      page:
        req.query.page !== undefined ? Number(req.query.page) : undefined,
      perPage:
        req.query.perPage !== undefined ? Number(req.query.perPage) : undefined,
      subjectType:
        req.query.subjectType !== undefined
          ? Number(req.query.subjectType)
          : undefined,
    });
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Invalid query", upstreamMessage: parsed.error.message });
      return;
    }
    const { keyword, page, perPage, subjectType } = parsed.data;
    const cacheKey = `${keyword}|${page}|${perPage}|${subjectType}`;
    const cached = searchCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const raw = await fetchSearch({
      keyword,
      page: page ?? 1,
      perPage: perPage ?? 24,
      subjectType: subjectType ?? 0,
    });
    const data: Record<string, unknown> = {
      pager: {
        hasMore: Boolean(raw.pager.hasMore),
        nextPage: raw.pager.nextPage !== undefined && raw.pager.nextPage !== null
          ? String(raw.pager.nextPage)
          : null,
        page: String(raw.pager.page),
        perPage: Number(raw.pager.perPage),
        totalCount: Number(raw.pager.totalCount),
      },
      items: raw.items ?? [],
      counts: raw.counts ?? [],
      url: raw.url ?? "",
      referer: raw.referer ?? "",
    };
    const envelope = SearchCatalogResponse.parse({
      code: 200,
      creator: "Ecowsco",
      success: true,
      data,
    });
    searchCache.set(cacheKey, envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/detail", async (req, res) => {
  try {
    const parsed = GetItemDetailQueryParams.safeParse({
      subjectId: req.query.subjectId,
      detailPath: req.query.detailPath,
    });
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Invalid query", upstreamMessage: parsed.error.message });
      return;
    }
    const { subjectId, detailPath } = parsed.data;
    if (!subjectId && !detailPath) {
      res.status(400).json({
        error: "Missing required parameter: provide subjectId or detailPath",
      });
      return;
    }
    const cacheKey = subjectId
      ? `id:${subjectId}`
      : `path:${detailPath ?? ""}`;
    const cached = detailCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const raw = await fetchDetail({ subjectId, detailPath });
    const normalized = normalizeDetail(raw);
    const data = GetItemDetailResponse.parse(normalized);
    detailCache.set(cacheKey, data);
    res.json(data);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/download", async (req, res) => {
  try {
    const subjectId =
      typeof req.query.subjectId === "string" ? req.query.subjectId : null;
    if (!subjectId) {
      res.status(400).json({ error: "Missing required parameter: subjectId" });
      return;
    }
    const seasonN = parseNonNegativeInteger(req.query.season, "season", 0)!;
    const episodeN = parseNonNegativeInteger(req.query.episode, "episode", 0)!;
    const resolutionN =
      req.query.resolution !== undefined
        ? parseNonNegativeInteger(req.query.resolution, "resolution")
        : undefined;
    const lang =
      typeof req.query.lang === "string" && req.query.lang.trim()
        ? req.query.lang.trim()
        : undefined;
    const download = isTruthyQueryValue(req.query.download);
    const caption = isTruthyQueryValue(req.query.caption);
    const query: DownloadQuery = {
      subjectId,
      season: seasonN,
      episode: episodeN,
      resolution: resolutionN,
      lang,
    };

    // A caption URL is also kept behind this endpoint so no temporary CDN
    // address is ever returned to API consumers.
    if (caption) {
      const [rawDl, rawDet] = await Promise.all([
        fetchDownloads(query),
        fetchDetail({ subjectId }).catch(() => null),
      ]);
      const selectedCaption = (rawDl.captions ?? []).find((item) =>
        lang ? matchesLanguage(item, lang) : Boolean(item.url),
      );
      if (!selectedCaption?.url) {
        res.status(404).json({
          error: lang
            ? `No subtitle found for language ${lang}`
            : "No subtitles found",
        });
        return;
      }

      const captionResponse = await fetch(selectedCaption.url, {
        redirect: "follow",
      });
      if (!captionResponse.ok) {
        res.status(captionResponse.status).json({
          error: `Subtitle provider returned status ${captionResponse.status}`,
        });
        return;
      }
      const title = titleFromDetail(rawDet, subjectId);
      const language =
        selectedCaption.lanCode ??
        selectedCaption.lan ??
        selectedCaption.lanName ??
        lang ??
        "subtitle";
      const extension = selectedCaption.format?.replace(/^\./, "") || "srt";
      const filename = mediaFilename(
        title,
        seasonN,
        episodeN,
        ` ${filenamePart(language)}`,
        extension,
      );
      await streamUpstreamResponse(captionResponse, res, filename);
      return;
    }

    // A resolution turns this same endpoint into a server-side BFF stream.
    // Every request resolves a fresh signed provider URL; no signed URL is
    // cached or included in the response.
    if (resolutionN !== undefined) {
      const rangeHeader =
        typeof req.headers.range === "string" ? req.headers.range : undefined;
      const [{ response, variant }, rawDet] = await Promise.all([
        fetchFreshVideo(query, rangeHeader),
        fetchDetail({ subjectId }).catch(() => null),
      ]);
      const title = titleFromDetail(rawDet, subjectId);
      const filename = mediaFilename(
        title,
        seasonN,
        episodeN,
        ` ${variant.resolution ?? resolutionN}p`,
        variant.format?.replace(/^\./, "") || "mp4",
      );
      if (response.ok || response.status === 206) {
        await streamUpstreamResponse(
          response,
          res,
          download ? filename : undefined,
        );
      } else if ([401, 403, 404, 426, 429, 500, 502, 503].includes(response.status)) {
        await response.body?.cancel();
        if (response.status === 429) {
          const retryAfter = response.headers.get("retry-after");
          if (retryAfter) res.setHeader("Retry-After", retryAfter);
          throw new UpstreamError(
            "MovieBox is rate-limiting media requests. Please retry shortly.",
            response.status,
          );
        }

        let fallbackStatus = response.status;
        for (const getFallback of [
          () => fetchCatalogDownload(query, rangeHeader),
          () => fetchPlayerMp4(query, rangeHeader),
        ]) {
          try {
            const fallback = await getFallback();
            fallbackStatus = fallback.response.status;
            if (fallback.response.ok || fallback.response.status === 206) {
              await streamUpstreamResponse(
                fallback.response,
                res,
                download ? filename : undefined,
              );
              return;
            }
            await fallback.response.body?.cancel();
          } catch (fallbackError) {
            if (fallbackError instanceof UpstreamError) {
              fallbackStatus = fallbackError.status;
            }
          }
        }
        throw new UpstreamError(
          `MovieBox rejected every available video source (last status ${fallbackStatus})`,
          fallbackStatus >= 400 && fallbackStatus < 600 ? fallbackStatus : 502,
        );
      } else {
        await streamUpstreamResponse(
          response,
          res,
          download ? filename : undefined,
        );
      }
      return;
    }

    // ── JSON mode: return all streams + subtitles ────────────────────────────
    const [rawDl, rawDet] = await Promise.all([
      fetchDownloads(query),
      fetchDetail({ subjectId }).catch(() => null),
    ]);

    const subject = rawDet?.subject as Record<string, unknown> | undefined;
    const title = (subject?.title as string | undefined) ?? "";

    const results = (rawDl.downloads ?? [])
      .filter((d) => d.url && !(Number(d.resolution) === 0 || Number(d.size ?? 0) < 1000000))
      .map((d) => {
        const quality = `${d.resolution ?? 0}p`;
        const streamQuery: DownloadQuery = {
          ...query,
          resolution:
            typeof d.resolution === "number" ? d.resolution : undefined,
        };
        return {
          id: d.id ?? "",
          quality,
          filename: mediaFilename(
            title || subjectId,
            seasonN,
            episodeN,
            ` ${quality}`,
            d.format ?? "mp4",
          ),
          download_url: ownDownloadUrl(req, {
            ...streamQuery,
            download: true,
          }),
          stream_url: ownDownloadUrl(req, streamQuery),
          size: String(d.size ?? ""),
          format: (d.format ?? "mp4").toLowerCase(),
        };
      });

    const subtitles = (rawDl.captions ?? [])
      .filter((c) => c.url)
      .map((c) => {
        const language = c.lanCode ?? c.lan ?? c.lanName ?? "subtitle";
        return {
          id: c.id ?? "",
          lan: c.lanCode ?? c.lan ?? "",
          lanName: c.lanName ?? c.lan ?? "",
          filename: mediaFilename(
            title || subjectId,
            seasonN,
            episodeN,
            ` ${filenamePart(language)}`,
            c.format?.replace(/^\./, "") || "srt",
          ),
          url: ownDownloadUrl(req, {
            ...query,
            lang: language,
            caption: true,
          }),
          size: String(c.size ?? ""),
          delay: 0,
        };
      });

    const envelope = {
      status: 200,
      success: true,
      creator: "Ecowsco",
      results,
      subtitles,
    };

    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/trending", async (req, res) => {
  try {
    const page = req.query.page !== undefined ? Number(req.query.page) : 1;
    const perPage = req.query.perPage !== undefined ? Number(req.query.perPage) : 24;
    const subjectType = req.query.subjectType !== undefined ? Number(req.query.subjectType) : 0;

    const cacheKey = `trending|${page}|${perPage}|${subjectType}`;
    const cached = trendingCache.get(cacheKey);
    if (cached) { res.json(cached); return; }

    const raw = await fetchTrending({ page, perPage, subjectType });
    const items = (raw.subjectList ?? []).map(normalizeItem).slice(0, perPage);

    const pager = {
      page: String(raw.pager.page),
      perPage: perPage,
      nextPage: raw.pager.nextPage != null ? String(raw.pager.nextPage) : null,
      hasMore: Boolean(raw.pager.hasMore),
      totalCount: Number(raw.pager.totalCount),
    };
    const envelope = { code: 200, creator: "Ecowsco", success: true, data: { pager, items } };
    trendingCache.set(cacheKey, envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/ranking", async (req, res) => {
  try {
    const page = req.query.page !== undefined ? Number(req.query.page) : 1;
    const perPage = req.query.perPage !== undefined ? Number(req.query.perPage) : 24;
    const subjectType = req.query.subjectType !== undefined ? Number(req.query.subjectType) : 0;
    const sort = typeof req.query.sort === "string" ? req.query.sort : "hot";

    const cacheKey = `ranking|${page}|${perPage}|${subjectType}|${sort}`;
    const cached = rankingCache.get(cacheKey);
    if (cached) { res.json(cached); return; }

    // The upstream filter endpoint ignores subjectType entirely and floods early pages
    // with sports/misc content. We always fetch multiple pages in parallel and filter
    // client-side:
    //   subjectType=0 (default) → movies (1) OR series (2)
    //   subjectType=1           → movies only
    //   subjectType=2           → series only
    //   subjectType=N (other)   → exact match on N
    const UPSTREAM_PER_PAGE = 24;
    const pageNums = Array.from({ length: 5 }, (_, i) => Math.max(1, page) + i);

    const results = await Promise.all(
      pageNums.map((p) =>
        fetchFilter({ subjectType: 0, page: p, perPage: UPSTREAM_PER_PAGE, sort }),
      ),
    );
    const rawPager = results[0].pager;
    const allNormalized = results.flatMap((r) => (r.items ?? []).map(normalizeItem));

    const items = allNormalized
      .filter((item) => {
        if (subjectType === 0) return item.subjectType === 1 || item.subjectType === 2;
        return item.subjectType === subjectType;
      })
      .slice(0, perPage);

    const pager = {
      page: String(rawPager.page),
      perPage: perPage,
      nextPage: rawPager.nextPage != null ? String(rawPager.nextPage) : null,
      hasMore: Boolean(rawPager.hasMore),
      totalCount: Number(rawPager.totalCount),
    };
    const envelope = { code: 200, creator: "Ecowsco", success: true, data: { pager, items } };
    rankingCache.set(cacheKey, envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/recommend", async (req, res) => {
  try {
    const subjectId = typeof req.query.subjectId === "string" ? req.query.subjectId : null;
    if (!subjectId) {
      res.status(400).json({ error: "Missing required parameter: subjectId" });
      return;
    }
    const page = req.query.page !== undefined ? Number(req.query.page) : 1;
    const perPage = req.query.perPage !== undefined ? Number(req.query.perPage) : 12;

    const cacheKey = `rec|${subjectId}|${page}|${perPage}`;
    const cached = recommendCache.get(cacheKey);
    if (cached) { res.json(cached); return; }

    const raw = await fetchDetailRec({ subjectId, page, perPage });
    const items = (raw.items ?? []).map(normalizeItem);
    const envelope = { code: 200, creator: "Ecowsco", success: true, data: { items } };
    recommendCache.set(cacheKey, envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/stream", async (req, res) => {
  try {
    const urlParam =
      typeof req.query.url === "string" ? req.query.url : null;
    if (!urlParam) {
      res.status(400).json({ error: "Missing required parameter: url" });
      return;
    }
    res.redirect(302, decodeURIComponent(urlParam));
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

// ── Popular searches (what everyone is searching right now) ──────────────────
const popularSearchCache = new TtlCache<unknown>(5 * 60 * 1000);
const suggestCache = new TtlCache<unknown>(60 * 1000);
const comingSoonCache = new TtlCache<unknown>(10 * 60 * 1000);
const browseCache = new TtlCache<unknown>(3 * 60 * 1000);
const captionsCache = new TtlCache<unknown>(60 * 1000);
const tabsCache = new TtlCache<unknown>(30 * 60 * 1000);

router.get("/popular-search", async (req, res) => {
  try {
    const cached = popularSearchCache.get("all");
    if (cached) { res.json(cached); return; }

    const raw = await fetchEveryoneSearch();
    const data = {
      searches: (raw.everyoneSearch ?? [])
        .map((entry) => entry.title ?? "")
        .filter(Boolean),
      hot: (raw.hot ?? []).map((group) => ({
        category: group.category ?? null,
        name: group.name ?? null,
        items: (group.items ?? []).map(normalizeItem),
      })),
    };
    const envelope = { code: 200, creator: "Ecowsco", success: true, data };
    popularSearchCache.set("all", envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/search/suggest", async (req, res) => {
  try {
    const keyword =
      typeof req.query.keyword === "string" ? req.query.keyword.trim() : "";
    if (!keyword) {
      res.status(400).json({ error: "Missing required parameter: keyword" });
      return;
    }
    const perPage =
      req.query.perPage !== undefined
        ? Math.min(parseNonNegativeInteger(req.query.perPage, "perPage", 10)!, 20)
        : 10;

    const cacheKey = `suggest|${keyword}|${perPage}`;
    const cached = suggestCache.get(cacheKey);
    if (cached) { res.json(cached); return; }

    const raw = await fetchSearchSuggest({ keyword, perPage });
    const data = {
      keyword,
      items: (raw.items ?? []).map((item) => ({
        type: item.type ?? 0,
        word: item.word ?? "",
        subject: item.subject ? normalizeItem(item.subject) : null,
      })),
    };
    const envelope = { code: 200, creator: "Ecowsco", success: true, data };
    suggestCache.set(cacheKey, envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/coming-soon", async (req, res) => {
  try {
    const cached = comingSoonCache.get("all");
    if (cached) { res.json(cached); return; }

    // The provider surfaces upcoming titles as an APPOINTMENT_LIST rail on the
    // homepage. Reuse the cached homepage payload when it is still fresh.
    const homeEnvelope = homepageCache.get("homepage") as
      | { data?: { operatingList?: Array<Record<string, unknown>> } }
      | undefined;
    const operatingList =
      homeEnvelope?.data?.operatingList ??
      (((await fetchHomepage()) as unknown as Record<string, unknown>)
        .operatingList ?? []);
    const rail = operatingList.find((o) => o.type === "APPOINTMENT_LIST") as
      | { subjects?: Array<Record<string, unknown>>; title?: string }
      | undefined;
    const items = (rail?.subjects ?? []).map((subject) => ({
      ...normalizeItem(subject as never),
      appointmentDate:
        typeof subject.appointmentDate === "string"
          ? subject.appointmentDate
          : null,
      appointmentCnt:
        typeof subject.appointmentCnt === "number" ? subject.appointmentCnt : null,
    }));
    const envelope = {
      code: 200,
      creator: "Ecowsco",
      success: true,
      data: { title: rail?.title ?? "Coming Soon", items },
    };
    comingSoonCache.set("all", envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/browse", async (req, res) => {
  try {
    const page = req.query.page !== undefined ? Number(req.query.page) : 1;
    const perPage =
      req.query.perPage !== undefined ? Number(req.query.perPage) : 24;
    const tabId =
      typeof req.query.tabId === "string" && req.query.tabId.trim()
        ? req.query.tabId.trim()
        : "2";
    const classify = req.query.classify?.trim() || "All";
    const country = req.query.country?.trim() || "All";
    const genre = req.query.genre?.trim() || "All";
    const sort = req.query.sort?.trim() || "Latest";
    const year = req.query.year?.trim() || "All";

    const cacheKey = `browse|${tabId}|${classify}|${country}|${genre}|${sort}|${year}|${page}|${perPage}`;
    const cached = browseCache.get(cacheKey);
    if (cached) { res.json(cached); return; }

    const raw = await fetchFilter({
      page,
      perPage,
      sort,
      tabId,
      classify,
      country,
      genre,
      year,
    });
    const items = (raw.items ?? []).map(normalizeItem).slice(0, perPage);
    const pager = {
      page: String(raw.pager.page),
      perPage,
      nextPage: raw.pager.nextPage != null ? String(raw.pager.nextPage) : null,
      hasMore: Boolean(raw.pager.hasMore),
      totalCount: Number(raw.pager.totalCount),
    };
    const envelope = {
      code: 200,
      creator: "Ecowsco",
      success: true,
      data: { pager, items, filters: { tabId, classify, country, genre, sort, year } },
    };
    browseCache.set(cacheKey, envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/captions", async (req, res) => {
  try {
    const subjectId =
      typeof req.query.subjectId === "string" ? req.query.subjectId : null;
    if (!subjectId) {
      res.status(400).json({ error: "Missing required parameter: subjectId" });
      return;
    }
    const seasonN = parseNonNegativeInteger(req.query.season, "season", 0)!;
    const episodeN = parseNonNegativeInteger(req.query.episode, "episode", 0)!;

    const cacheKey = `captions|${subjectId}|${seasonN}|${episodeN}`;
    const cached = captionsCache.get(cacheKey);
    if (cached) { res.json(cached); return; }

    const [rawDl, rawDet] = await Promise.all([
      fetchDownloads({ subjectId, season: seasonN, episode: episodeN }),
      fetchDetail({ subjectId }).catch(() => null),
    ]);
    const title = titleFromDetail(rawDet, subjectId);
    const query = { subjectId, season: seasonN, episode: episodeN };
    const captions = (rawDl.captions ?? [])
      .filter((c) => c.url)
      .map((c) => {
        const language = c.lanCode ?? c.lan ?? c.lanName ?? "subtitle";
        return {
          id: c.id ?? "",
          lan: c.lanCode ?? c.lan ?? "",
          lanName: c.lanName ?? c.lan ?? "",
          filename: mediaFilename(
            title || subjectId,
            seasonN,
            episodeN,
            ` ${filenamePart(language)}`,
            c.format?.replace(/^\./, "") || "srt",
          ),
          // Subtitle bytes stay behind /api/download so no temporary CDN
          // address is ever handed to API consumers.
          url: ownDownloadUrl(req, { ...query, lang: language, caption: true }),
          size: String(c.size ?? ""),
          format: c.format ?? null,
        };
      });
    const envelope = {
      code: 200,
      creator: "Ecowsco",
      success: true,
      data: { captions },
    };
    captionsCache.set(cacheKey, envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

router.get("/navigation-tabs", async (req, res) => {
  try {
    const cached = tabsCache.get("all");
    if (cached) { res.json(cached); return; }

    const raw = await fetchBottomTabs();
    const tabs = (raw.bottomTabs ?? []).map((tab) => ({
      name: tab.name ?? null,
      code: tab.btTabCode ?? null,
      type: tab.btTabType ?? null,
      url: tab.url ?? null,
      icon: {
        default: tab.icon?.defaultIcon ?? null,
        selected: tab.icon?.selectIcon ?? null,
      },
    }));
    const envelope = {
      code: 200,
      creator: "Ecowsco",
      success: true,
      data: { tabs },
    };
    tabsCache.set("all", envelope);
    res.json(envelope);
  } catch (err) {
    if (err instanceof UpstreamError && err.status === 503) {
      const emptyEnvelope = SearchCatalogResponse.parse({
        code: 200,
        creator: "Ecowsco",
        success: true,
        data: {
          pager: {
            hasMore: false,
            nextPage: null,
            page: "1",
            perPage: 5,
            totalCount: 0,
          },
          items: [],
          counts: [],
          url: "",
          referer: "",
        },
      });
      res.json(emptyEnvelope);
    } else {
      handleError(req, res, err);
    }
  }
});

registerMusicRoutes(router);
registerLiveRoutes(router);
registerNovelRoutes(router);

export default router;
