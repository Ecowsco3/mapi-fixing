import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Activity,
  Check,
  ChevronRight,
  Clapperboard,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Film,
  Flame,
  Globe,
  Layers,
  ListOrdered,
  PlayCircle,
  Search,
  Server,
  Sparkles,
  Tv,
  Zap,
  CalendarClock,
  Compass,
  LayoutList,
  Languages,
  SearchCheck,
  Type,
  Music,
  Users,
  Trophy,
} from "lucide-react";

const MUSIC_GENRE_OPTIONS = ["Pop", "Afrobeats", "Afropop", "Afrofusion", "Amapiano", "Gospel", "Hip Hop & Rap", "R&B", "Rock", "K-Pop", "Reggae", "Dancehall", "Bongo Flava", "Electronic", "Bollywood", "Punjabi", "Latin", "Indie", "Jazz", "Country", "Folk", "Classical", "Dangdut", "Nursery Rhymes"];
const MUSIC_COUNTRY_OPTIONS = ["Nigeria", "Kenya", "South Africa", "Ghana", "United States", "Korea", "India", "Indonesia", "Philippines", "Spain", "Canada", "Pakistan", "Bangladesh", "Jamaica", "France"];
const VIBE_OPTIONS = ["party", "chill", "workout", "worship", "kids", "throwback"];
const MOOD_OPTIONS = ["happy", "romantic", "energetic", "calm", "uplifting"];
const AUDIO_OPTIONS = ["english", "naija", "swahili", "zulu", "korean", "hindi", "spanish", "indonesian"];
const SPORT_OPTIONS = ["football", "basketball", "cricket"];
const MATCH_STATUS_OPTIONS = ["live", "upcoming", "ended", "all"];

type ParamSpec = {
  options?: string[];
  optionsFrom?: "live-leagues";
  name: string;
  required?: boolean;
  type: string;
  description: string;
  defaultValue?: string;
  placeholder?: string;
  example?: string;
};

type Endpoint = {
  id: string;
  method: "GET";
  path: string;
  title: string;
  shortLabel: string;
  description: string;
  icon: typeof Film;
  tag: string;
  accent: string;
  params: ParamSpec[];
  example: string;
};

const API_BASE = (() => {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return `${base}/api`;
})();

type LiveLeague = { id: string; name: string; sport: string };

// Which competitions are on the live feed changes week to week, so the docs
// dropdowns read the list from /api/live/leagues instead of hard-coding names.
// One request is shared by every card that asks for it.
let liveLeaguesPromise: Promise<LiveLeague[]> | null = null;

function loadLiveLeagues() {
  if (!liveLeaguesPromise) {
    liveLeaguesPromise = fetch(`${API_BASE}/live/leagues`, { redirect: "manual" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const items = d?.data?.items;
        return Array.isArray(items)
          ? items.map((i: { id: string; name: string; sport?: string }) => ({
              id: String(i.id),
              name: String(i.name),
              sport: String(i.sport ?? ""),
            }))
          : [];
      })
      .catch(() => []);
  }
  return liveLeaguesPromise;
}

function useLiveLeagues(enabled: boolean) {
  const [leagues, setLeagues] = useState<LiveLeague[]>([]);
  const [loading, setLoading] = useState(enabled);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadLiveLeagues().then((rows) => {
      if (!alive) return;
      setLeagues(rows);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return { leagues, loading };
}

// Upstream subject ids are ephemeral: a title can be dropped from the catalog,
// after which /api/detail answers 404 "subject not found". A hardcoded example
// id therefore rots and makes the endpoint look broken, so we resolve a real,
// currently-live id from /api/trending once and share it with every card.
// This is only the fallback baked into the docs; it is replaced at runtime.
const SAMPLE_SUBJECT_PLACEHOLDER = "5154075108704669480";

// /api/stream takes a URL-encoded URL, so its example carries the placeholder
// percent-encoded rather than raw.
const SAMPLE_SUBJECT_ENCODED = encodeURIComponent(SAMPLE_SUBJECT_PLACEHOLDER);

const hasPlaceholder = (s: string | undefined) =>
  !!s && (s.includes(SAMPLE_SUBJECT_PLACEHOLDER) || s.includes(SAMPLE_SUBJECT_ENCODED));

/** Replace the placeholder id, preserving whatever encoding the value used. */
const withLiveSubject = (value: string, id: string) => {
  if (!hasPlaceholder(value)) return value;
  const rawSwap = value.split(SAMPLE_SUBJECT_PLACEHOLDER).join(id);
  return rawSwap.split(SAMPLE_SUBJECT_ENCODED).join(encodeURIComponent(id));
};

let sampleSubjectIdPromise: Promise<string | null> | null = null;

function loadSampleSubjectId() {
  if (!sampleSubjectIdPromise) {
    sampleSubjectIdPromise = fetch(`${API_BASE}/trending?page=1&perPage=1`, {
      redirect: "manual",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const items = d?.data?.items;
        const id = Array.isArray(items) && items[0] ? items[0]?.subjectId : null;
        return id ? String(id) : null;
      })
      .catch(() => null);
  }
  return sampleSubjectIdPromise;
}

function useSampleSubjectId(enabled: boolean) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadSampleSubjectId().then((v) => {
      if (alive) setId(v);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return id;
}

function toAbsolute(pathOrUrl: string) {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "";
  return `${origin}${pathOrUrl}`;
}

const ENDPOINTS: Endpoint[] = [
  {
    id: "homepage",
    method: "GET",
    path: "/api/homepage",
    title: "Homepage feed",
    shortLabel: "Homepage",
    description:
      "Curated banners, rails and platform metadata used to power a movie discovery home screen.",
    icon: Layers,
    tag: "catalog",
    accent: "#3b82f6",
    params: [],
    example: `${API_BASE}/homepage`,
  },
  {
    id: "search",
    method: "GET",
    path: "/api/search",
    title: "Search the catalog",
    shortLabel: "Search",
    description:
      "Search across movies, TV series, anime, music, and education titles with pagination.",
    icon: Search,
    tag: "search",
    accent: "#8b5cf6",
    params: [
      {
        name: "keyword",
        required: true,
        type: "string",
        description: "Search query",
        example: "avatar",
        placeholder: "avatar",
      },
      {
        name: "page",
        type: "integer",
        description: "Page number (≥ 1)",
        defaultValue: "1",
      },
      {
        name: "perPage",
        type: "integer",
        description: "Results per page (1–60)",
        defaultValue: "12",
      },
      {
        name: "subjectType",
        type: "integer",
        description: "0 = All, 1 = Movies, 2 = TV Series, 3 = Music, 4 = Anime, 6 = Education",
        defaultValue: "0",
      },
    ],
    example: `${API_BASE}/search?keyword=avatar&perPage=12`,
  },
  {
    id: "detail",
    method: "GET",
    path: "/api/detail",
    title: "Title details",
    shortLabel: "Detail",
    description:
      "Full metadata for a title — synopsis, cast, seasons, episodes, related titles.",
    icon: Film,
    tag: "detail",
    accent: "#f59e0b",
    params: [
      {
        name: "subjectId",
        required: true,
        type: "string",
        description: "ID of the movie / series (from /homepage or /search).",
        example: "5154075108704669480",
      },
    ],
    example: `${API_BASE}/detail?subjectId=5154075108704669480`,
  },
  {
    id: "download",
    method: "GET",
    path: "/api/download",
    title: "Stream & Download",
    shortLabel: "Download",
    description:
      "All available MP4 qualities (360p–1080p), each with a download_url and stream_url, plus a subtitles array of .srt tracks.",
    icon: Download,
    tag: "download",
    accent: "#10b981",
    params: [
      {
        name: "subjectId",
        required: true,
        type: "string",
        description: "ID of the movie / series",
        example: "5154075108704669480",
      },
      {
        name: "season",
        type: "integer",
        description: "Season number (TV). 0 for movies.",
        defaultValue: "0",
      },
      {
        name: "episode",
        type: "integer",
        description: "Episode number (TV). 0 for movies.",
        defaultValue: "0",
      },
    ],
    example: `${API_BASE}/download?subjectId=5154075108704669480`,
  },
  {
    id: "stream",
    method: "GET",
    path: "/api/stream",
    title: "Playable stream link",
    shortLabel: "Stream",
    description:
      "Point it at a stream_url from /api/download and it sends your player straight to the file with a 302 redirect — handy when a video host blocks direct links.",
    icon: ExternalLink,
    tag: "playback",
    accent: "#0ea5e9",
    params: [
      {
        name: "url",
        required: true,
        type: "string",
        description:
          "URL-encoded video address, usually a stream_url returned by /api/download.",
        example: "%2Fapi%2Fdownload%3FsubjectId%3D5154075108704669480%26resolution%3D720",
      },
    ],
    example: `${API_BASE}/stream?url=${encodeURIComponent(
      `${API_BASE}/download?subjectId=5154075108704669480&resolution=720`,
    )}`,
  },
  {
    id: "trending",
    method: "GET",
    path: "/api/trending",
    title: "Trending titles",
    shortLabel: "Trending",
    description:
      "What's trending right now — a paginated list of titles with cover art, ratings, and metadata.",
    icon: Flame,
    tag: "trending",
    accent: "#f43f5e",
    params: [
      {
        name: "page",
        type: "integer",
        description: "Page number (≥ 1)",
        defaultValue: "1",
      },
      {
        name: "perPage",
        type: "integer",
        description: "Results per page (1–60)",
        defaultValue: "12",
      },
      {
        name: "subjectType",
        type: "integer",
        description: "0 = All, 1 = Movies, 2 = TV Series, 3 = Music, 4 = Anime, 6 = Education",
        defaultValue: "0",
      },
    ],
    example: `${API_BASE}/trending?perPage=12`,
  },
  {
    id: "ranking",
    method: "GET",
    path: "/api/ranking",
    title: "Ranked catalog",
    shortLabel: "Ranking",
    description:
      "Browse the catalog ranked by hottest, newest, highest-rated, most-viewed, or most-downloaded. Scope by content type with subjectType.",
    icon: ListOrdered,
    tag: "ranking",
    accent: "#f97316",
    params: [
      {
        name: "sort",
        type: "string",
        description: "hot | new | rate | view | download",
        defaultValue: "hot",
        placeholder: "hot",
      },
      {
        name: "subjectType",
        type: "integer",
        description: "0 = All, 1 = Movies, 2 = TV Series, 3 = Music, 4 = Anime, 6 = Education",
        defaultValue: "0",
      },
      {
        name: "page",
        type: "integer",
        description: "Page number (≥ 1)",
        defaultValue: "1",
      },
      {
        name: "perPage",
        type: "integer",
        description: "Results per page (1–60)",
        defaultValue: "12",
      },
    ],
    example: `${API_BASE}/ranking?sort=hot&perPage=12`,
  },
  {
    id: "recommend",
    method: "GET",
    path: "/api/recommend",
    title: "Recommendations",
    shortLabel: "Recommend",
    description:
      "Titles similar to a given movie or series. Pass a subjectId to receive a curated list of related recommendations.",
    icon: Sparkles,
    tag: "recommend",
    accent: "#06b6d4",
    params: [
      {
        name: "subjectId",
        required: true,
        type: "string",
        description: "ID of the title (from /search or /detail)",
        example: "5154075108704669480",
      },
      {
        name: "page",
        type: "integer",
        description: "Page number (≥ 1)",
        defaultValue: "1",
      },
      {
        name: "perPage",
        type: "integer",
        description: "Results per page (1–60)",
        defaultValue: "12",
      },
    ],
    example: `${API_BASE}/recommend?subjectId=5154075108704669480`,
  },
  {
    id: "browse",
    method: "GET",
    path: "/api/browse",
    title: "Browse the catalog",
    shortLabel: "Browse",
    description:
      "Filter the catalog by category tab, country, genre, dub classification and release year, with pagination.",
    icon: Compass,
    tag: "catalog",
    accent: "#14b8a6",
    params: [
      {
        name: "tabId",
        type: "string",
        description: "Category tab: 2 = Movies, 5 = TV Series",
        defaultValue: "2",
      },
      {
        name: "classify",
        type: "string",
        description: 'Dub classification, e.g. "Hindi dub", or All',
        defaultValue: "All",
      },
      {
        name: "country",
        type: "string",
        description: 'Country filter, e.g. "United States", "India", "Korea", or All',
        defaultValue: "All",
      },
      {
        name: "genre",
        type: "string",
        description: 'Genre filter, e.g. "Action", or All',
        defaultValue: "All",
      },
      {
        name: "sort",
        type: "string",
        description: "Sort order, e.g. Latest or Hot",
        defaultValue: "Latest",
      },
      {
        name: "year",
        type: "string",
        description: "Release year, or All",
        defaultValue: "All",
      },
      {
        name: "page",
        type: "integer",
        description: "Page number (≥ 1)",
        defaultValue: "1",
      },
      {
        name: "perPage",
        type: "integer",
        description: "Results per page (1–60)",
        defaultValue: "24",
      },
    ],
    example: `${API_BASE}/browse?country=India`,
  },
  {
    id: "coming-soon",
    method: "GET",
    path: "/api/coming-soon",
    title: "Coming soon",
    shortLabel: "Coming Soon",
    description:
      "Upcoming titles announced on the provider's Coming Soon shelf, with appointment dates and reminder counts.",
    icon: CalendarClock,
    tag: "catalog",
    accent: "#eab308",
    params: [],
    example: `${API_BASE}/coming-soon`,
  },
  {
    id: "popular-search",
    method: "GET",
    path: "/api/popular-search",
    title: "Popular searches",
    shortLabel: "Popular Search",
    description:
      "What everyone is searching right now, plus the provider's hot search categories with featured titles.",
    icon: SearchCheck,
    tag: "search",
    accent: "#ec4899",
    params: [],
    example: `${API_BASE}/popular-search`,
  },
  {
    id: "search-suggest",
    method: "GET",
    path: "/api/search/suggest",
    title: "Search suggestions",
    shortLabel: "Suggest",
    description:
      "Live autocomplete suggestions for a partially typed search keyword.",
    icon: Type,
    tag: "search",
    accent: "#a855f7",
    params: [
      {
        name: "keyword",
        required: true,
        type: "string",
        description: "Partially typed search query",
        example: "inc",
        placeholder: "inc",
      },
      {
        name: "perPage",
        type: "integer",
        description: "Max suggestions (1–20)",
        defaultValue: "10",
      },
    ],
    example: `${API_BASE}/search/suggest?keyword=inc`,
  },
  {
    id: "captions",
    method: "GET",
    path: "/api/captions",
    title: "Subtitle tracks",
    shortLabel: "Captions",
    description:
      "All subtitle tracks available for a title or episode, each with a proxied download URL.",
    icon: Languages,
    tag: "download",
    accent: "#22c55e",
    params: [
      {
        name: "subjectId",
        required: true,
        type: "string",
        description: "ID of the movie / series",
        example: "5154075108704669480",
      },
      {
        name: "season",
        type: "integer",
        description: "Season number (TV). 0 for movies.",
        defaultValue: "0",
      },
      {
        name: "episode",
        type: "integer",
        description: "Episode number (TV). 0 for movies.",
        defaultValue: "0",
      },
    ],
    example: `${API_BASE}/captions?subjectId=5154075108704669480`,
  },
  {
    id: "navigation-tabs",
    method: "GET",
    path: "/api/navigation-tabs",
    title: "Navigation tabs",
    shortLabel: "Nav Tabs",
    description:
      "The provider's bottom navigation tabs — Home, Movie, TV and more — with icons, for building app chrome.",
    icon: LayoutList,
    tag: "catalog",
    accent: "#0ea5e9",
    params: [],
    example: `${API_BASE}/navigation-tabs`,
  },
  {
    id: 'music',
    method: "GET",
    path: '/api/music',
    title: 'Music — combined filter',
    shortLabel: 'Music',
    description: 'One endpoint for everything: stack genre, country, year, vibe, mood, audio and sort, or pass q to search.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'q', type: "string", description: 'Keyword search (other filters narrow the results)', placeholder: 'burna boy' },
      { name: 'genre', type: "string", description: 'Genre', options: MUSIC_GENRE_OPTIONS },
      { name: 'country', type: "string", description: 'Country', options: MUSIC_COUNTRY_OPTIONS },
      { name: 'year', type: "string", description: 'Release year (YYYY)', example: '2025' },
      { name: 'vibe', type: "string", description: 'Vibe preset', options: VIBE_OPTIONS },
      { name: 'mood', type: "string", description: 'Mood preset', options: MOOD_OPTIONS },
      { name: 'audio', type: "string", description: 'Language preset', options: AUDIO_OPTIONS },
      { name: 'sort', type: "string", description: 'for-you, trending, latest, top-rated', defaultValue: 'for-you' },
      { name: 'page', type: "string", description: 'Page number', defaultValue: '1' },
      { name: 'perPage', type: "string", description: 'Results per page (1–50)', defaultValue: '20' }],
    example: `${API_BASE}/music?vibe=party&country=Nigeria`,
  },
  {
    id: 'music-search',
    method: "GET",
    path: '/api/music/search',
    title: 'Music search',
    shortLabel: 'Music Search',
    description: 'Search songs, artists and mixes.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'q', type: "string", description: 'Keyword', example: 'burna boy', required: true },
      { name: 'page', type: "string", description: 'Page number', defaultValue: '1' },
      { name: 'perPage', type: "string", description: 'Results per page (1–50)', defaultValue: '20' }],
    example: `${API_BASE}/music/search?q=burna%20boy`,
  },
  {
    id: 'music-homepage',
    method: "GET",
    path: '/api/music/homepage',
    title: 'Music homepage',
    shortLabel: 'Music Home',
    description: 'Ready-made rails: trending, new releases, top rated and popular genres.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [],
    example: `${API_BASE}/music/homepage`,
  },
  {
    id: 'music-categories',
    method: "GET",
    path: '/api/music/categories',
    title: 'Music categories',
    shortLabel: 'Categories',
    description: 'Genre tiles with cover art, plus vibe, mood and audio presets.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [],
    example: `${API_BASE}/music/categories`,
  },
  {
    id: 'music-filters',
    method: "GET",
    path: '/api/music/filters',
    title: 'Music filter options',
    shortLabel: 'Filters',
    description: 'Every allowed value for the combined filter, with examples.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [],
    example: `${API_BASE}/music/filters`,
  },
  {
    id: 'music-genre',
    method: "GET",
    path: '/api/music/genre',
    title: 'Music by genre',
    shortLabel: 'Genre',
    description: 'Tracks in one genre. Omit name to list genres.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'name', type: "string", description: 'Genre', example: 'Amapiano', options: MUSIC_GENRE_OPTIONS },
      { name: 'page', type: "string", description: 'Page number', defaultValue: '1' },
      { name: 'perPage', type: "string", description: 'Results per page (1–50)', defaultValue: '20' }],
    example: `${API_BASE}/music/genre?name=Amapiano`,
  },
  {
    id: 'music-vibe',
    method: "GET",
    path: '/api/music/vibe',
    title: 'Music by vibe',
    shortLabel: 'Vibe',
    description: 'Curated vibe presets. Omit name to list vibes.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'name', type: "string", description: 'Vibe', example: 'party', options: VIBE_OPTIONS },
      { name: 'page', type: "string", description: 'Page number', defaultValue: '1' },
      { name: 'perPage', type: "string", description: 'Results per page (1–50)', defaultValue: '20' }],
    example: `${API_BASE}/music/vibe?name=party`,
  },
  {
    id: 'music-mood',
    method: "GET",
    path: '/api/music/mood',
    title: 'Music by mood',
    shortLabel: 'Mood',
    description: 'Curated mood presets. Omit name to list moods.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'name', type: "string", description: 'Mood', example: 'romantic', options: MOOD_OPTIONS },
      { name: 'page', type: "string", description: 'Page number', defaultValue: '1' },
      { name: 'perPage', type: "string", description: 'Results per page (1–50)', defaultValue: '20' }],
    example: `${API_BASE}/music/mood?name=romantic`,
  },
  {
    id: 'music-audio',
    method: "GET",
    path: '/api/music/audio',
    title: 'Music by language',
    shortLabel: 'Audio',
    description: 'Language/region presets. Omit name to list them.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'name', type: "string", description: 'Audio', example: 'korean', options: AUDIO_OPTIONS },
      { name: 'page', type: "string", description: 'Page number', defaultValue: '1' },
      { name: 'perPage', type: "string", description: 'Results per page (1–50)', defaultValue: '20' }],
    example: `${API_BASE}/music/audio?name=korean`,
  },
  {
    id: 'music-country',
    method: "GET",
    path: '/api/music/country',
    title: 'Music by country',
    shortLabel: 'Country',
    description: 'Tracks from one country. Omit name to list countries.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'name', type: "string", description: 'Country', example: 'Ghana', options: MUSIC_COUNTRY_OPTIONS },
      { name: 'page', type: "string", description: 'Page number', defaultValue: '1' },
      { name: 'perPage', type: "string", description: 'Results per page (1–50)', defaultValue: '20' }],
    example: `${API_BASE}/music/country?name=Ghana`,
  },
  {
    id: 'music-sort',
    method: "GET",
    path: '/api/music/sort',
    title: 'Music sorted',
    shortLabel: 'Sort',
    description: 'All music in one order. Omit by to list sorts.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'by', type: "string", description: 'for-you, trending, latest, top-rated', example: 'latest' },
      { name: 'page', type: "string", description: 'Page number', defaultValue: '1' },
      { name: 'perPage', type: "string", description: 'Results per page (1–50)', defaultValue: '20' }],
    example: `${API_BASE}/music/sort?by=latest`,
  },
  {
    id: 'music-list',
    method: "GET",
    path: '/api/music/list',
    title: 'Music list',
    shortLabel: 'List',
    description: 'Same as /api/music — a paged list with any filters.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'genre', type: "string", description: 'Genre', example: 'Gospel', options: MUSIC_GENRE_OPTIONS },
      { name: 'country', type: "string", description: 'Country', example: 'Kenya', options: MUSIC_COUNTRY_OPTIONS },
      { name: 'page', type: "string", description: 'Page number', defaultValue: '1' },
      { name: 'perPage', type: "string", description: 'Results per page (1–50)', defaultValue: '20' }],
    example: `${API_BASE}/music/list?genre=Gospel&country=Kenya`,
  },
  {
    id: 'music-detail',
    method: "GET",
    path: '/api/music/detail',
    title: 'Track detail',
    shortLabel: 'Track',
    description: 'Track info, artists, available qualities and related tracks.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'id', type: "string", description: 'Track id', example: '858551617661060080', required: true }],
    example: `${API_BASE}/music/detail?id=858551617661060080`,
  },
  {
    id: 'music-play',
    method: "GET",
    path: '/api/music/play',
    title: 'Play a track',
    shortLabel: 'Play',
    description: 'Stream and download links for a track.',
    icon: Music,
    tag: 'music',
    accent: "#ec4899",
    params: [{ name: 'id', type: "string", description: 'Track id', example: '858551617661060080', required: true }],
    example: `${API_BASE}/music/play?id=858551617661060080`,
  },
  {
    id: 'staff-detail',
    method: "GET",
    path: '/api/staff/detail',
    title: 'Artist / cast profile',
    shortLabel: 'Staff',
    description: 'Name, photo, roles, top genres and best-known works.',
    icon: Users,
    tag: 'staff',
    accent: "#ec4899",
    params: [{ name: 'id', type: "string", description: 'Staff id', example: '4288890567964118096', required: true }],
    example: `${API_BASE}/staff/detail?id=4288890567964118096`,
  },
  {
    id: 'staff-works',
    method: "GET",
    path: '/api/staff/works',
    title: 'Artist / cast works',
    shortLabel: 'Works',
    description: 'Everything a person appears in, paged.',
    icon: Users,
    tag: 'staff',
    accent: "#ec4899",
    params: [{ name: 'id', type: "string", description: 'Staff id', example: '4288890567964118096', required: true },
      { name: 'page', type: "string", description: 'Page', defaultValue: '1' },
      { name: 'perPage', type: "string", description: '1–20', defaultValue: '20' }],
    example: `${API_BASE}/staff/works?id=4288890567964118096`,
  },
  {
    id: 'staff-related',
    method: "GET",
    path: '/api/staff/related',
    title: 'Related people',
    shortLabel: 'Related',
    description: 'People who share the most works with this person.',
    icon: Users,
    tag: 'staff',
    accent: "#ec4899",
    params: [{ name: 'id', type: "string", description: 'Staff id', example: '4288890567964118096', required: true },
      { name: 'limit', type: "string", description: '1–50', defaultValue: '20' }],
    example: `${API_BASE}/staff/related?id=4288890567964118096`,
  },
  {
    id: 'live',
    method: "GET",
    path: '/api/live',
    title: 'Live matches',
    shortLabel: 'Live',
    description: 'Football, basketball and cricket fixtures with live scores, filtered by sport, league or status.',
    icon: Trophy,
    tag: 'live',
    accent: "#22c55e",
    params: [{ name: 'sport', type: "string", description: 'Sport', options: SPORT_OPTIONS },
      { name: 'status', type: "string", description: 'live, upcoming, ended or all', options: MATCH_STATUS_OPTIONS },
      { name: 'league', type: "string", description: 'Competition on the live feed', optionsFrom: "live-leagues" },
      { name: 'leagueId', type: "string", description: 'League id from /api/live/leagues', example: '4663840386660596064' }],
    example: `${API_BASE}/live?sport=football&status=all`,
  },
  {
    id: 'live-schedule',
    method: "GET",
    path: '/api/live/schedule',
    title: 'Match schedule',
    shortLabel: 'Schedule',
    description: 'Upcoming and live matches grouped by day (UTC), so you can render a fixture calendar.',
    icon: CalendarClock,
    tag: 'live',
    accent: "#22c55e",
    params: [{ name: 'sport', type: "string", description: 'Sport', options: SPORT_OPTIONS },
      { name: 'date', type: "string", description: 'Only this day (YYYY-MM-DD)', example: '2026-10-31' },
      { name: 'league', type: "string", description: 'Competition on the live feed', optionsFrom: "live-leagues" },
      { name: 'includeEnded', type: "string", description: 'true to include finished matches', example: 'true' }],
    example: `${API_BASE}/live/schedule?sport=basketball`,
  },
  {
    id: 'live-leagues',
    method: "GET",
    path: '/api/live/leagues',
    title: 'Live leagues',
    shortLabel: 'Leagues',
    description: 'Competitions on the live feed, with the ids the other match endpoints accept.',
    icon: Trophy,
    tag: 'live',
    accent: "#22c55e",
    params: [{ name: 'sport', type: "string", description: 'Sport — omit for all three', options: SPORT_OPTIONS }],
    example: `${API_BASE}/live/leagues?sport=football`,
  },
  {
    id: 'live-stream',
    method: "GET",
    path: '/api/live/stream',
    title: 'Match stream',
    shortLabel: 'Stream',
    description: 'Watch links, replays and highlights for one match. Returns available false until a stream is published.',
    icon: PlayCircle,
    tag: 'live',
    accent: "#22c55e",
    params: [{ name: 'id', type: "string", description: 'Match id from /api/live', example: '3112459799116538920', required: true }],
    example: `${API_BASE}/live/stream?id=3112459799116538920`,
  },
  {
    id: 'novel-home',
    method: "GET",
    path: '/api/novel/home',
    title: 'Novel home',
    shortLabel: 'Novel home',
    description: 'Curated NovelHub rows such as Best Novels.',
    icon: PlayCircle,
    tag: 'novel',
    accent: "#f59e0b",
    params: [],
    example: `${API_BASE}/novel/home`,
  },
  {
    id: 'novel-trending',
    method: "GET",
    path: '/api/novel/trending',
    title: 'Trending novels',
    shortLabel: 'Trending',
    description: 'Hot-search novels right now.',
    icon: PlayCircle,
    tag: 'novel',
    accent: "#f59e0b",
    params: [{ name: 'page', type: "number", description: 'Page number', example: '1' },
      { name: 'perPage', type: "number", description: 'Results per page (max 50)', example: '20' }],
    example: `${API_BASE}/novel/trending?perPage=10`,
  },
  {
    id: 'novel-search',
    method: "GET",
    path: '/api/novel/search',
    title: 'Search novels',
    shortLabel: 'Novel search',
    description: 'Find novels by title or keyword.',
    icon: PlayCircle,
    tag: 'novel',
    accent: "#f59e0b",
    params: [{ name: 'keyword', type: "string", description: 'Search text', example: 'love', required: true },
      { name: 'page', type: "number", description: 'Page number', example: '1' },
      { name: 'perPage', type: "number", description: 'Results per page (max 50)', example: '20' }],
    example: `${API_BASE}/novel/search?keyword=love`,
  },
  {
    id: 'novel-genres',
    method: "GET",
    path: '/api/novel/genres',
    title: 'Novel genres',
    shortLabel: 'Genres',
    description: 'All NovelHub genres with their ids.',
    icon: PlayCircle,
    tag: 'novel',
    accent: "#f59e0b",
    params: [],
    example: `${API_BASE}/novel/genres`,
  },
  {
    id: 'novel-genre',
    method: "GET",
    path: '/api/novel/genre',
    title: 'Novels by genre',
    shortLabel: 'By genre',
    description: 'Novels in one genre. Get ids from /api/novel/genres.',
    icon: PlayCircle,
    tag: 'novel',
    accent: "#f59e0b",
    params: [{ name: 'genreId', type: "string", description: 'Genre id', example: '1014', required: true },
      { name: 'page', type: "number", description: 'Page number', example: '1' },
      { name: 'perPage', type: "number", description: 'Results per page (max 50)', example: '20' }],
    example: `${API_BASE}/novel/genre?genreId=1014`,
  },
  {
    id: 'novel-chapters',
    method: "GET",
    path: '/api/novel/chapters',
    title: 'Novel chapters',
    shortLabel: 'Chapters',
    description: 'Chapter list for a novel, with a ready-made read link per chapter.',
    icon: PlayCircle,
    tag: 'novel',
    accent: "#f59e0b",
    params: [{ name: 'novelId', type: "string", description: 'Novel id from search or home', example: '9218209302018770296', required: true },
      { name: 'page', type: "number", description: 'Page number', example: '1' },
      { name: 'perPage', type: "number", description: 'Chapters per page (max 100)', example: '50' }],
    example: `${API_BASE}/novel/chapters?novelId=9218209302018770296`,
  },
  {
    id: 'novel-read',
    method: "GET",
    path: '/api/novel/read',
    title: 'Read chapter',
    shortLabel: 'Read',
    description: 'Chapter text split into paragraphs. Use the read link from /api/novel/chapters.',
    icon: PlayCircle,
    tag: 'novel',
    accent: "#f59e0b",
    params: [{ name: 'url', type: "string", description: 'Chapter file url from /api/novel/chapters', example: 'https://nacdn.novelhubapp.com/novel/92/18/9218209302018770296/chapters/3e7667b30cdb7a65aa1a582005950ab0.txt', required: true }],
    example: `${API_BASE}/novel/read?url=https%3A%2F%2Fnacdn.novelhubapp.com%2Fnovel%2F92%2F18%2F9218209302018770296%2Fchapters%2F3e7667b30cdb7a65aa1a582005950ab0.txt`,
  },
];

function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch { /* noop */ }
      }}
      data-testid={`button-copy-${label.toLowerCase().replace(/\s+/g, "-")}`}
    >
      {copied ? <><Check className="size-3.5" />Copied</> : <><Copy className="size-3.5" />{label}</>}
    </Button>
  );
}

function CopyIconButton({ value, testId }: { value: string; testId: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-7 text-muted-foreground hover:text-foreground"
      title={copied ? "Copied" : "Copy"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch { /* noop */ }
      }}
      data-testid={testId}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </Button>
  );
}

function Terminal({
  code,
  lang = "js",
  testId,
}: {
  code: string;
  lang?: string;
  testId: string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex items-center gap-1.5 border-b border-border bg-muted px-4 py-2.5">
        <span className="size-3 rounded-full bg-red-500/70" />
        <span className="size-3 rounded-full bg-yellow-500/70" />
        <span className="size-3 rounded-full bg-green-500/70" />
        <span className="ml-3 flex-1 font-mono text-[11px] text-muted-foreground">{lang}</span>
        <CopyIconButton value={code} testId={testId} />
      </div>
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words bg-card p-4 font-mono text-xs leading-relaxed text-foreground/90">
        {code}
      </pre>
    </div>
  );
}

function MethodPill({ method }: { method: string }) {
  return (
    <span className="inline-flex items-center rounded px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-400 ring-1 ring-emerald-500/30 bg-emerald-500/10">
      {method}
    </span>
  );
}

function buildUrl(endpoint: Endpoint, values: Record<string, string>) {
  const usp = new URLSearchParams();
  for (const p of endpoint.params) {
    const v = values[p.name];
    if (v !== undefined && v !== "") usp.append(p.name, v);
  }
  const qs = usp.toString();
  const base = `${API_BASE}${endpoint.path.replace("/api", "")}`;
  return qs ? `${base}?${qs}` : base;
}

function EndpointCard({ endpoint }: { endpoint: Endpoint }) {
  const initial = useMemo(() => {
    const acc: Record<string, string> = {};
    for (const p of endpoint.params) {
      acc[p.name] = p.defaultValue ?? p.example ?? "";
    }
    return acc;
  }, [endpoint]);

  const [values, setValues] = useState<Record<string, string>>(initial);
  const [response, setResponse] = useState<string | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsLeagues = endpoint.params.some((p) => p.optionsFrom === "live-leagues");
  const { leagues, loading: leaguesLoading } = useLiveLeagues(needsLeagues);

  // Any card whose example is a catalog subject id needs a currently-live one,
  // otherwise "Try it" answers 404 "subject not found" through no fault of the
  // endpoint. Resolve once and swap it in.
  const needsSubject = endpoint.params.some((p) => hasPlaceholder(p.example));
  const liveSubjectId = useSampleSubjectId(needsSubject);

  // Swap the placeholder for the live id everywhere it appears — the form value
  // and the displayed request URL — without clobbering a value the user typed.
  useEffect(() => {
    if (!liveSubjectId) return;
    setValues((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const p of endpoint.params) {
        if (!hasPlaceholder(p.example)) continue;
        if (!next[p.name] || hasPlaceholder(next[p.name])) {
          const swapped = withLiveSubject(next[p.name], liveSubjectId);
          if (swapped !== next[p.name]) {
            next[p.name] = swapped;
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [liveSubjectId, endpoint]);

  const leagueChoices = (p: ParamSpec) =>
    p.optionsFrom === "live-leagues"
      ? leagues.filter((l) => !values["sport"] || l.sport === values["sport"])
      : null;

  // Switching sport drops a league that no longer belongs to it, so the request
  // URL can never hold a sport/league pair the API would return nothing for.
  const setValue = (p: ParamSpec, v: string) =>
    setValues((prev) => {
      const next = { ...prev, [p.name]: v };
      if (p.name === "sport") {
        for (const q of endpoint.params) {
          if (q.optionsFrom === "live-leagues" && next[q.name]) {
            const stillThere = leagues.some(
              (l) => l.name === next[q.name] && (!v || l.sport === v),
            );
            if (!stillThere) next[q.name] = "";
          }
        }
      }
      return next;
    });

  const url = buildUrl(endpoint, values);
  const Icon = endpoint.icon;

  const tryIt = async () => {
    setLoading(true);
    setError(null);
    setResponse(null);
    const started = performance.now();
    try {
      // The hosting layer can briefly answer 429 "Resource Exhausted" when taps
      // arrive close together; wait and retry instead of showing the error.
      let res = await fetch(url, { redirect: "manual" });
      for (let attempt = 0; res.status === 429 && attempt < 5; attempt++) {
        await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
        res = await fetch(url, { redirect: "manual" });
      }
      setStatus(res.status);
      setLatency(Math.round(performance.now() - started));
      // A redirect endpoint (/api/stream) comes back opaque to scripts, so the
      // panel would sit empty; explain the hop instead.
      if (res.type === "opaqueredirect" || res.status === 0) {
        setStatus(302);
        setResponse(
          "302 Redirect — the browser follows this straight to the video file.\nOpen the request URL directly to watch it.",
        );
        return;
      }
      const text = await res.text();
      try {
        setResponse(JSON.stringify(JSON.parse(text), null, 2));
      } catch {
        setResponse(text);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card
      className="overflow-hidden border-border bg-card"
      style={{ borderLeftWidth: 3, borderLeftColor: endpoint.accent }}
      id={endpoint.id}
      data-testid={`card-endpoint-${endpoint.id}`}
    >
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-start gap-3">
          <div
            className="flex size-10 shrink-0 items-center justify-center rounded-lg ring-1"
            style={{
              backgroundColor: `${endpoint.accent}18`,
              color: endpoint.accent,
              outline: `1px solid ${endpoint.accent}30`,
            }}
          >
            <Icon className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <span className="truncate">{endpoint.title}</span>
              <span
                className="rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide"
                style={{ backgroundColor: `${endpoint.accent}18`, color: endpoint.accent }}
              >
                {endpoint.tag}
              </span>
            </CardTitle>
            <CardDescription className="mt-1 text-sm leading-relaxed">
              {endpoint.description}
            </CardDescription>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 font-mono text-sm">
          <MethodPill method={endpoint.method} />
          <code className="flex-1 truncate text-foreground/90 text-xs">{endpoint.path}</code>
          <CopyButton value={endpoint.path} label="Path" />
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {endpoint.params.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {endpoint.params.map((p) => (
              <div key={p.name} className="space-y-1.5">
                <Label
                  htmlFor={`param-${endpoint.id}-${p.name}`}
                  className="flex flex-wrap items-center gap-1.5 text-xs"
                >
                  <code className="font-mono font-semibold text-foreground">{p.name}</code>
                  <span className="text-muted-foreground">{p.type}</span>
                  {p.required ? (
                    <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-destructive">
                      required
                    </span>
                  ) : null}
                </Label>
                {(() => {
                  const choices = leagueChoices(p);
                  if (choices) {
                    return (
                      <select
                        id={`param-${endpoint.id}-${p.name}`}
                        value={values[p.name] ?? ""}
                        onChange={(e) => setValue(p, e.target.value)}
                        className="h-8 w-full rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground"
                        data-testid={`input-${endpoint.id}-${p.name}`}
                      >
                        <option value="">Any</option>
                        {choices.map((l) => (
                          <option key={l.id} value={l.name}>
                            {l.name}
                          </option>
                        ))}
                        {choices.length === 0 && leaguesLoading ? (
                          <option value="__loading__" disabled>
                            loading leagues…
                          </option>
                        ) : null}
                      </select>
                    );
                  }
                  if (p.options) {
                    return (
                      <select
                        id={`param-${endpoint.id}-${p.name}`}
                        value={values[p.name] ?? ""}
                        onChange={(e) => setValue(p, e.target.value)}
                        className="h-8 w-full rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground"
                        data-testid={`input-${endpoint.id}-${p.name}`}
                      >
                        <option value="">Any</option>
                        {p.options.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    );
                  }
                  return (
                    <Input
                      id={`param-${endpoint.id}-${p.name}`}
                      value={values[p.name] ?? ""}
                      placeholder={p.placeholder ?? p.defaultValue ?? p.example ?? ""}
                      onChange={(e) => setValue(p, e.target.value)}
                      className="h-8 border-border bg-background font-mono text-xs"
                      data-testid={`input-${endpoint.id}-${p.name}`}
                    />
                  );
                })()}
                <p className="text-[11px] leading-snug text-muted-foreground">{p.description}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No parameters required.</p>
        )}

        <div className="space-y-1.5">
          <Label className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
            Request URL
          </Label>
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2">
            <code className="flex-1 break-all font-mono text-xs text-foreground/90">{url}</code>
            <CopyButton value={toAbsolute(url)} label="URL" />
          </div>
        </div>

        <Tabs defaultValue="response">
          <TabsList className="h-9 w-full bg-muted">
            <TabsTrigger value="response" className="text-xs" data-testid={`tab-response-${endpoint.id}`}>
              Response
            </TabsTrigger>
            <TabsTrigger value="curl" className="text-xs" data-testid={`tab-curl-${endpoint.id}`}>
              cURL
            </TabsTrigger>
            <TabsTrigger value="js" className="text-xs" data-testid={`tab-js-${endpoint.id}`}>
              JavaScript
            </TabsTrigger>
          </TabsList>

          <TabsContent value="response" className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={tryIt}
                disabled={loading}
                data-testid={`button-try-${endpoint.id}`}
              >
                <Zap className="size-3.5" />
                {loading ? "Sending…" : "Try it"}
              </Button>
              {status !== null ? (
                <Badge
                  variant="outline"
                  className={
                    status >= 200 && status < 300
                      ? "border-emerald-500/40 text-emerald-400"
                      : "border-destructive/40 text-destructive"
                  }
                >
                  {status}
                </Badge>
              ) : null}
              {latency !== null ? (
                <span className="text-xs tabular-nums text-muted-foreground">{latency} ms</span>
              ) : null}
              {response ? (
                <div className="ml-auto">
                  <CopyIconButton value={response} testId={`copy-response-${endpoint.id}`} />
                </div>
              ) : null}
            </div>
            <pre
              className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted p-4 font-mono text-xs leading-relaxed text-foreground/90"
              data-testid={`response-${endpoint.id}`}
            >
              {error ? `Error: ${error}` : response ?? '// Click "Try it" to see a live response.'}
            </pre>
          </TabsContent>

          <TabsContent value="curl" className="pt-1">
            <Terminal
              code={`curl "${toAbsolute(url)}"`}
              lang="bash"
              testId={`copy-curl-${endpoint.id}`}
            />
          </TabsContent>

          <TabsContent value="js" className="pt-1">
            <Terminal
              code={`const res = await fetch("${toAbsolute(url)}");\nconst data = await res.json();\nconsole.log(data);`}
              lang="javascript"
              testId={`copy-js-${endpoint.id}`}
            />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

function HealthBadge() {
  const [health, setHealth] = useState<"unknown" | "ok" | "down">("unknown");
  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/healthz`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => { if (!cancelled) setHealth(j?.status === "ok" ? "ok" : "down"); })
      .catch(() => { if (!cancelled) setHealth("down"); });
    return () => { cancelled = true; };
  }, []);

  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-xs text-muted-foreground">
      <span
        className={
          "size-2 rounded-full " +
          (health === "ok" ? "bg-emerald-400" : health === "down" ? "bg-destructive" : "bg-muted-foreground")
        }
      />
      API status:{" "}
      <span
        className={
          health === "ok" ? "font-medium text-emerald-400" :
          health === "down" ? "font-medium text-destructive" : ""
        }
      >
        {health === "ok" ? "operational" : health === "down" ? "unreachable" : "checking…"}
      </span>
    </span>
  );
}

function Header() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4">
        <a href="#top" onClick={close} className="flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 text-primary ring-1 ring-primary/25">
            <Clapperboard className="size-4" />
          </span>
          <span className="text-sm sm:text-base">
            ECOWSCO <span className="text-primary">MOVIES API</span>
          </span>
        </a>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <a href="#endpoints" className="transition-colors hover:text-foreground" data-testid="link-endpoints">Endpoints</a>
          <a href="#quickstart" className="transition-colors hover:text-foreground" data-testid="link-quickstart">Quickstart</a>
          <a href="#about" className="transition-colors hover:text-foreground" data-testid="link-about">About</a>
        </nav>

        <div className="flex items-center gap-2">
          <Button asChild size="sm" className="hidden md:inline-flex">
            <a href="#endpoints" data-testid="button-get-started">
              Get started <ChevronRight className="size-3.5" />
            </a>
          </Button>
          {/* Mobile hamburger */}
          <button
            className="flex size-9 items-center justify-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:text-foreground md:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? (
              <svg className="size-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="2" y1="2" x2="14" y2="14" /><line x1="14" y1="2" x2="2" y2="14" />
              </svg>
            ) : (
              <svg className="size-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="2" y1="4" x2="14" y2="4" /><line x1="2" y1="8" x2="14" y2="8" /><line x1="2" y1="12" x2="14" y2="12" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Mobile dropdown */}
      {open && (
        <div className="border-t border-border bg-background px-4 py-3 md:hidden">
          <nav className="flex flex-col gap-1">
            {[
              { href: "#endpoints", label: "Endpoints" },
              { href: "#quickstart", label: "Quickstart" },
              { href: "#about", label: "About" },
            ].map(({ href, label }) => (
              <a
                key={href}
                href={href}
                onClick={close}
                className="rounded-md px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {label}
              </a>
            ))}
            <a
              href="#endpoints"
              onClick={close}
              className="mt-2 flex items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2.5 text-sm font-semibold text-primary-foreground"
            >
              Get started <ChevronRight className="size-3.5" />
            </a>
          </nav>
        </div>
      )}
    </header>
  );
}

const HERO_STATS = [
  { value: "42", label: "Endpoints" },
  { value: "Free", label: "Forever" },
  { value: "No", label: "Auth needed" },
  { value: "JSON", label: "Always" },
] as const;

function Hero() {
  return (
    <section
      id="top"
      className="border-b border-border"
      style={{
        background: [
          "radial-gradient(60% 55% at 50% 0%, hsl(var(--primary) / 0.10) 0%, transparent 70%)",
          "radial-gradient(40% 40% at 85% 25%, hsl(0 75% 55% / 0.06) 0%, transparent 65%)",
          "radial-gradient(circle, rgba(255,255,255,0.035) 1px, transparent 1px)",
        ].join(", "),
        backgroundSize: "auto, auto, 24px 24px",
      }}
    >
      <div className="mx-auto w-full max-w-6xl px-4 pb-12 pt-14 sm:pb-20 sm:pt-24">
        <h1 className="max-w-3xl text-4xl font-bold leading-tight tracking-tight sm:text-5xl md:text-6xl">
          Build apps with<br />
          <span className="bg-gradient-to-r from-primary via-amber-300 to-primary bg-clip-text text-transparent">
            real movie data.
          </span>
        </h1>

        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground sm:text-xl">
          ECOWSCO MOVIES API gives you instant access to a massive catalog of
          movies and TV: search, metadata, streams, and downloads, through a
          clean REST interface. No keys, no setup, just{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-sm text-foreground/90">
            fetch()
          </code>{" "}
          and go.
        </p>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <Button asChild size="lg" className="w-full justify-center sm:w-auto" data-testid="button-explore">
            <a href="#endpoints">
              Explore endpoints <ChevronRight className="size-4" />
            </a>
          </Button>
          <Button asChild size="lg" variant="outline" className="w-full justify-center sm:w-auto" data-testid="button-quickstart">
            <a href="#quickstart">
              <Code2 className="size-4" /> Quickstart
            </a>
          </Button>
          <div className="flex justify-center sm:justify-start">
            <HealthBadge />
          </div>
        </div>

        <div className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4">
          {HERO_STATS.map(({ value, label }) => (
            <div key={label} className="flex flex-col items-center gap-1 bg-card px-4 py-6">
              <span className="text-3xl font-bold tabular-nums text-foreground">{value}</span>
              <span className="text-sm text-muted-foreground">{label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Quickstart() {
  const sample = `// Search the catalog and get the first result
const res = await fetch("${API_BASE}/search?keyword=avatar");
const { data } = await res.json();
const movie = data.items[0];

// Fetch all available streams + subtitles
const dl = await fetch(\`${API_BASE}/download?subjectId=\${movie.subjectId}\`);
const { data: streams } = await dl.json();
console.log(streams.results[0].stream_url);`;

  return (
    <section id="quickstart" className="border-b border-border">
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:py-16">
        <div className="mb-6 sm:mb-10">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">Quickstart</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
            Live in two requests.
          </h2>
          <p className="mt-2 max-w-xl text-base text-muted-foreground sm:text-lg">
            No SDK, no auth, no setup. Copy this into any JS console or server.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-5">
          <div className="md:col-span-3">
            <Terminal code={sample} lang="javascript" testId="copy-quickstart" />
          </div>

          <div className="md:col-span-2 flex flex-col gap-3">
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">Common flows</p>
            {[
              {
                icon: Layers,
                step: "1",
                title: "Discover",
                body: "Call /homepage or /trending for a ready-made discovery feed.",
              },
              {
                icon: Search,
                step: "2",
                title: "Find",
                body: "Use /search to locate a title and capture its subjectId.",
              },
              {
                icon: Film,
                step: "3",
                title: "Inspect",
                body: "Pull cast, seasons & episodes from /detail.",
              },
              {
                icon: PlayCircle,
                step: "4",
                title: "Play or save",
                body: "Resolve streams and .srt subtitles via /download.",
              },
            ].map(({ icon: Icon, step, title, body }) => (
              <div key={step} className="flex gap-3 rounded-lg border border-border bg-card p-4">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary text-xs font-bold ring-1 ring-primary/20">
                  {step}
                </div>
                <div>
                  <p className="text-sm font-semibold">{title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Endpoints() {
  return (
    <section id="endpoints" className="border-b border-border">
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:py-16">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-10">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">Reference</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">API endpoints</h2>
            <p className="mt-2 max-w-xl text-base text-muted-foreground sm:text-lg">
              Forty-two focused endpoints. All return JSON. Hit{" "}
              <span className="font-medium text-foreground">Try it</span> on any card to fire a
              live request from your browser.
            </p>
          </div>
        </div>

        <div className="mb-8 flex flex-wrap gap-2">
          {ENDPOINTS.map((e) => (
            <a
              key={e.id}
              href={`#${e.id}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs transition-colors hover:border-primary/40"
              style={{ "--accent": e.accent } as React.CSSProperties}
              data-testid={`chip-${e.id}`}
            >
              <e.icon className="size-3" style={{ color: e.accent }} />
              <span className="font-mono text-foreground/80">{e.path.replace("/api", "")}</span>
            </a>
          ))}
        </div>

        <div className="grid gap-6">
          {ENDPOINTS.map((e) => (
            <EndpointCard key={e.id} endpoint={e} />
          ))}
        </div>
      </div>
    </section>
  );
}

function About() {
  return (
    <section id="about" className="border-b border-border">
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:py-16">
        <div className="mb-6 sm:mb-10">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">About</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
            Built so others can build too.
          </h2>
          <p className="mt-2 max-w-xl text-base text-muted-foreground sm:text-lg">
            A lightweight, developer-friendly service that delivers normalized movie and TV data
            through a simple REST interface — so you can focus on your product, not the plumbing.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: Zap,
              title: "Cached for speed",
              body: "Responses are cached server-side with sensible TTLs so repeated requests stay snappy.",
              accent: "#f59e0b",
            },
            {
              icon: Server,
              title: "Stable JSON contract",
              body: "Every endpoint is described by an OpenAPI schema and validated with Zod before it leaves the server.",
              accent: "#3b82f6",
            },
            {
              icon: PlayCircle,
              title: "Stream or download",
              body: "List every quality and subtitle from /download, then hand a stream_url to /stream for a ready-to-play link.",
              accent: "#10b981",
            },
            {
              icon: Globe,
              title: "No keys, no auth",
              body: "All endpoints are public — no signup, no API key. Fair-use rate limits may be added later.",
              accent: "#8b5cf6",
            },
          ].map(({ icon: Icon, title, body, accent }) => (
            <div key={title} className="rounded-xl border border-border bg-card p-4 sm:p-5">
              <div
                className="mb-3 flex size-10 items-center justify-center rounded-lg ring-1"
                style={{ backgroundColor: `${accent}18`, color: accent, outline: `1px solid ${accent}30` }}
              >
                <Icon className="size-5" />
              </div>
              <h3 className="text-base font-semibold">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>

        <div className="mt-8 flex flex-col gap-4 rounded-xl border border-primary/20 bg-primary/5 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold">Ready to build?</p>
            <p className="text-sm text-muted-foreground">
              Start with <code className="font-mono text-foreground/90">/api/trending</code> or{" "}
              <code className="font-mono text-foreground/90">/api/search?keyword=...</code>
            </p>
          </div>
          <Button asChild className="w-full justify-center sm:w-auto">
            <a href="#endpoints">
              View all endpoints <ChevronRight className="size-4" />
            </a>
          </Button>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="bg-background">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-4 px-4 py-10 text-xs text-muted-foreground sm:flex-row sm:items-center">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-md bg-primary/15 text-primary">
            <Clapperboard className="size-3.5" />
          </span>
          <span className="font-medium text-foreground">ECOWSCO MOVIES API</span>
        </div>
        <p>Provided as-is for research and tinkering. Respect content rights in your region.</p>
      </div>
    </footer>
  );
}

export default function Landing() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <Header />
      <main>
        <Hero />
        <Quickstart />
        <Endpoints />
        <About />
      </main>
      <Footer />
    </div>
  );
}
