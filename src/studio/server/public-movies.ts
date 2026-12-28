/** Published Studio movies, in the exact shape Fresh TV's own pages already use.
 * They are added beside the bundled catalogue; nothing in that catalogue is changed. */
import { STUDIO_CATEGORY } from "@/lib/freshflix/categories";
import type { MediaCardData, MediaDetail } from "@/lib/freshflix/movie-catalog";
import { FEED_PAGE_SIZE } from "@/lib/freshflix/feed-config";
import { hasLocalSeries } from "@/lib/freshflix/luganda-series";
import { studioEnv, type Env } from "./env";
import { connected, details, episodes, freshLink, hostedPlayer, onSite } from "./reelplexi";
import { fail, getSetting, withinLimit } from "./util";

// Bundled movies use ids down to about -4.3 billion and TMDB uses positive ids, so these two ranges are free.
const OWN = 10_000_000_000,
  API = 20_000_000_000;
type Own = {
  n: number;
  id: string;
  title: string;
  genre: string;
  synopsis: string;
  year: number;
  minutes: number;
  poster_url: string;
  vj: string | null;
};
type Api = {
  n: number;
  provider_id: string;
  title: string;
  year: number | null;
  minutes: number | null;
  genres: string;
  description: string;
  poster_url: string;
  vj: string;
  stream_type: string;
};
type Show = Omit<Api, "minutes"> & { seasons: number | null; episodes_at: number };
const OWN_SQL =
  "SELECT t.rowid AS n,t.id,t.title,t.genre,t.synopsis,t.year,t.minutes,t.poster_url,v.name AS vj FROM titles t LEFT JOIN vjs v ON v.id=t.vj_id WHERE t.status='published'";
const API_SQL =
  "SELECT rowid AS n,provider_id,title,year,minutes,genres,description,poster_url,vj,stream_type FROM catalog_items WHERE hidden=0 AND on_site=0 AND match_key NOT IN (SELECT match_key FROM titles WHERE status='published')";
const SHOW_SQL =
  "SELECT rowid AS n,provider_id,title,year,seasons,genres,description,poster_url,vj,stream_type,episodes_at FROM catalog_series WHERE hidden=0 AND on_site=0";
const runtime = (m: number | null) =>
  m ? (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`) : "";
const card = (
  id: number,
  t: { title: string; year: number | null; poster_url: string; vj: string | null },
  overview: string,
  kind: "movie" | "tv" = "movie",
): MediaCardData => {
  const vj = t.vj && !/^non.?translated$/i.test(t.vj) ? t.vj : null;
  return {
    id,
    kind,
    title: t.title,
    poster: t.poster_url || null,
    backdrop: t.poster_url || null,
    year: String(t.year || ""),
    rating: 0,
    overview,
    badge: vj ? "translated" : "non-translated",
    cardVj: vj,
    ...(vj ? { lugandaVj: vj } : {}),
  };
};
const ownCard = (t: Own) => card(-(OWN + t.n), t, t.synopsis),
  apiCard = (t: Api) => card(-(API + t.n), t, t.description),
  showCard = (t: Show) => card(-(API + t.n), t, t.description, "tv");
/** A title his catalogue already has is not offered a second time (also when he added it after the import). */
const isNew = (t: Api) => !onSite(t),
  isNewShow = (t: Show) => !hasLocalSeries(t.title);
const apiShown = async (env: Env) =>
  connected(env) && (await getSetting(env, "api_public")) === "1";
async function safely<T>(fallback: T, run: (env: Env) => Promise<T>): Promise<T> {
  const env = studioEnv();
  if (!env) return fallback;
  // The website must keep working even if the Studio's database has a problem.
  try {
    return await run(env);
  } catch (e) {
    console.error(
      JSON.stringify({
        event: "studio_movies_failed",
        error: e instanceof Error ? e.message : String(e),
      }),
    );
    return fallback;
  }
}
export const isStudioMovie = (id: number) => id <= -OWN;

export const studioRows = () =>
  safely<{ title: string; items: MediaCardData[] }[]>([], async (env) => {
    const own = (
      await env.DB.prepare(
        `${OWN_SQL} ORDER BY t.featured DESC,t.published_at DESC LIMIT 20`,
      ).all<Own>()
    ).results;
    const api = (await apiShown(env))
      ? (
          await env.DB.prepare(
            `${API_SQL} ORDER BY year DESC,first_seen_at DESC LIMIT 60`,
          ).all<Api>()
        ).results
          .filter(isNew)
          .slice(0, 20)
      : [];
    const shows = (await apiShown(env))
      ? (
          await env.DB.prepare(
            `${SHOW_SQL} ORDER BY year DESC,first_seen_at DESC LIMIT 40`,
          ).all<Show>()
        ).results
          .filter(isNewShow)
          .slice(0, 20)
      : [];
    return [
      { title: "New on Fresh TV", items: own.map(ownCard) },
      { title: STUDIO_CATEGORY.title, items: api.map(apiCard) },
      { title: "More new series", items: shows.map(showCard) },
    ].filter((r) => r.items.length);
  });
export const studioSearch = (query: string) =>
  safely<MediaCardData[]>([], async (env) => {
    const q = query.trim().slice(0, 80);
    if (q.length < 2) return [];
    const like = `%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
    const own = (
      await env.DB.prepare(
        `${OWN_SQL} AND (t.title LIKE ? ESCAPE '\\' OR v.name LIKE ? ESCAPE '\\') ORDER BY t.published_at DESC LIMIT 24`,
      )
        .bind(like, like)
        .all<Own>()
    ).results;
    const api = (await apiShown(env))
      ? (
          await env.DB.prepare(
            `${API_SQL} AND (title LIKE ? ESCAPE '\\' OR vj LIKE ? ESCAPE '\\') ORDER BY year DESC LIMIT 40`,
          )
            .bind(like, like)
            .all<Api>()
        ).results
          .filter(isNew)
          .slice(0, 24)
      : [];
    const shows = (await apiShown(env))
      ? (
          await env.DB.prepare(
            `${SHOW_SQL} AND (title LIKE ? ESCAPE '\\' OR vj LIKE ? ESCAPE '\\') ORDER BY year DESC LIMIT 24`,
          )
            .bind(like, like)
            .all<Show>()
        ).results.filter(isNewShow)
      : [];
    return [...own.map(ownCard), ...api.map(apiCard), ...shows.map(showCard)];
  });
/** Every series from the API, for his Luganda Series page. */
export const studioSeries = () =>
  safely<MediaCardData[]>([], async (env) =>
    (await apiShown(env))
      ? (
          await env.DB.prepare(`${SHOW_SQL} ORDER BY year DESC,title LIMIT 5000`).all<Show>()
        ).results
          .filter(isNewShow)
          // The list shows only covers and names, so the long descriptions stay out of the page.
          .map((t) => ({ ...showCard(t), overview: "" }))
      : [],
  );
/** All API movies, page by page, on their own category page. */
export const studioCategory = (page: number) =>
  safely(null, async (env) => {
    if (!(await apiShown(env))) return null;
    const [rows, n] = await env.DB.batch([
      env.DB.prepare(
        `${API_SQL} ORDER BY year DESC,first_seen_at DESC,rowid LIMIT ? OFFSET ?`,
      ).bind(FEED_PAGE_SIZE, (page - 1) * FEED_PAGE_SIZE),
      env.DB.prepare(`SELECT COUNT(*) n FROM (${API_SQL})`),
    ]);
    const total = Number((n!.results[0] as { n: number }).n);
    return {
      slug: STUDIO_CATEGORY.slug,
      title: STUDIO_CATEGORY.title,
      description: STUDIO_CATEGORY.description,
      total,
      items: (rows!.results as Api[]).filter(isNew).map(apiCard),
      nextPage: page * FEED_PAGE_SIZE < total ? page + 1 : null,
    };
  });
/** "m3u8" or "mp4": his player chooses by the ending. Asked once per title, then remembered. */
async function ending(env: Env, table: string, t: Api | Show, path: string) {
  if (hostedPlayer(env, path)) return "player";
  if (t.stream_type) return t.stream_type;
  const link = await freshLink(env, path, "stream");
  if ("error" in link) return null;
  const type = link.hls ? "m3u8" : "mp4";
  await env.DB.prepare(`UPDATE ${table} SET stream_type=? WHERE provider_id=?`)
    .bind(type, t.provider_id)
    .run();
  return type;
}
const MEDIA = "/api/public/studio";
/** Play and download addresses for API titles. Each press gets a fresh link from Reelplexi; the key stays on the server. */
export async function apiMedia(env: Env, r: Request, path: string): Promise<Response | null> {
  const m =
    /^\/(play|player|download)\/(?:movie\/(\d{1,10})|tv\/(\d{1,10})\/(\d{1,3})\/(\d{1,4}))(?:\.(?:m3u8|mp4))?$/.exec(
      path.slice(MEDIA.length),
    );
  if (!m) return null;
  if (r.method !== "GET" && r.method !== "HEAD") return fail("Not found", 404);
  if (!(await apiShown(env))) return fail("Not found", 404);
  if (
    !(await withinLimit(env, "media", r.headers.get("cf-connecting-ip") || "local", 600, 3600_000))
  )
    return fail("Too many requests. Please try again later.", 429);
  const t = await env.DB.prepare(m[2] ? `${API_SQL} AND rowid=?` : `${SHOW_SQL} AND rowid=?`)
    .bind(Number(m[2] || m[3]))
    .first<Api | Show>();
  if (!t) return fail("Not found", 404);
  const id = encodeURIComponent(t.provider_id),
    title = m[2] ? `movie/${id}` : `tv/${id}/${Number(m[4])}/${Number(m[5])}`;
  if (m[1] === "player") {
    const url = hostedPlayer(env, title);
    return url
      ? new Response(null, {
          status: 302,
          headers: {
            Location: url,
            "Cache-Control": "no-store",
            "Referrer-Policy": "strict-origin-when-cross-origin",
          },
        })
      : fail("This title cannot be played right now.", 502);
  }
  let link = await freshLink(env, title, m[1] === "play" ? "stream" : "download");
  if (m[1] === "download" && "error" in link) {
    // Without a download link, a plain video file can still be saved from the player's address.
    const s = await freshLink(env, title, "stream");
    if ("url" in s && !s.hls) link = s;
  }
  if ("error" in link) {
    console.error(JSON.stringify({ event: "api_media_failed", title, error: link.error }));
    return m[1] === "play"
      ? fail("This title cannot be played right now.", 502)
      : new Response("This download is not available right now. You can still watch it online.", {
          status: 502,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
        });
  }
  return new Response(null, {
    status: 302,
    headers: { Location: link.url, "Cache-Control": "private, max-age=600" },
  });
}
async function showDetail(env: Env, id: number): Promise<MediaDetail> {
  const t = (await apiShown(env))
    ? await env.DB.prepare(`${SHOW_SQL} AND rowid=?`)
        .bind(-id - API)
        .first<Show>()
    : null;
  if (!t) throw new Error("Movie or series is unavailable");
  const all = await episodes(env, t),
    first = all[0],
    type = first
      ? await ending(
          env,
          "catalog_series",
          t,
          `tv/${encodeURIComponent(t.provider_id)}/${first.season}/${first.episode}`,
        )
      : null;
  const seasons = [...new Set(all.map((e) => e.season))].map((season) => {
    const have = new Set(all.filter((e) => e.season === season).map((e) => e.episode)),
      episodes = Math.max(...have);
    const address = (what: string, end: string) =>
      Array.from({ length: episodes }, (_, i) =>
        type && have.has(i + 1) ? `${MEDIA}/${what}/tv/${t.n}/${season}/${i + 1}${end}` : "",
      );
    return {
      season,
      episodes,
      urls: type === "player" ? address("player", "") : address("play", `.${type}`),
      downloads: address("download", ""),
    };
  });
  const near = async (where: string, ...args: string[]) =>
    (
      await env.DB.prepare(`${SHOW_SQL} AND ${where} ORDER BY year DESC LIMIT 14`)
        .bind(...args)
        .all<Show>()
    ).results
      .filter(isNewShow)
      .map((x) => ({ ...showCard(x), overview: "" }));
  const more = t.description ? null : await details(env, "series", t.provider_id).catch(() => null);
  const c = showCard({ ...t, description: more?.description || t.description });
  return {
    ...c,
    genres: JSON.parse(t.genres) as string[],
    runtime: "",
    tagline: "",
    trailerKey: null,
    cast: [],
    similar: [],
    series: {
      show: {
        title: t.title,
        vj: c.cardVj ?? "",
        slug: `studio-${t.n}`,
        thumbnail: t.poster_url || null,
        template: "",
        seasons,
      },
      more: c.cardVj ? await near("vj=? AND provider_id<>?", t.vj, t.provider_id) : [],
      others: await near("vj<>? AND provider_id<>?", t.vj, t.provider_id),
    },
  };
}
export async function studioDetail(
  id: number,
  kind: "movie" | "tv" = "movie",
): Promise<MediaDetail> {
  const env = studioEnv(),
    gone = () => new Error("Movie or series is unavailable");
  if (!env) throw gone();
  if (kind === "tv") return showDetail(env, id);
  if (id <= -API) {
    const t = (await apiShown(env))
      ? await env.DB.prepare(`${API_SQL} AND rowid=?`)
          .bind(-id - API)
          .first<Api>()
      : null;
    if (!t) throw gone();
    const type = await ending(
        env,
        "catalog_items",
        t,
        `movie/${encodeURIComponent(t.provider_id)}`,
      ),
      more = t.description ? null : await details(env, "movies", t.provider_id).catch(() => null),
      c = apiCard({ ...t, description: more?.description || t.description });
    return {
      ...c,
      genres: JSON.parse(t.genres) as string[],
      runtime: runtime(t.minutes ?? more?.minutes ?? null),
      tagline: "",
      trailerKey: null,
      cast: [],
      similar: [],
      streams: type
        ? [
            {
              vj: c.cardVj ?? "",
              href:
                type === "player"
                  ? `${MEDIA}/player/movie/${t.n}`
                  : `${MEDIA}/play/movie/${t.n}.${type}`,
              download: `${MEDIA}/download/movie/${t.n}`,
            },
          ]
        : [],
      streamsTranslated: !!c.cardVj,
    };
  }
  const t = await env.DB.prepare(`${OWN_SQL} AND t.rowid=?`)
    .bind(-id - OWN)
    .first<Own>();
  if (!t) throw gone();
  return {
    ...ownCard(t),
    genres: [t.genre],
    runtime: runtime(t.minutes),
    tagline: "",
    trailerKey: null,
    cast: [],
    similar: [],
    streams: [{ vj: t.vj ?? "", href: `/api/public/studio/video/${t.id}` }],
    streamsTranslated: !!t.vj,
  };
}
