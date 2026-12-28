/** Published Studio movies, in the exact shape Fresh TV's own pages already use.
 * They are added beside the bundled catalogue; nothing in that catalogue is changed. */
import type { MediaCardData, MediaDetail } from "@/lib/freshflix/movie-catalog";
import { findLugandaStreams, findNonTranslatedStreams } from "@/lib/freshflix/luganda-movies";
import { studioEnv, type Env } from "./env";
import { connected, streamLink } from "./reelplexi";
import { getSetting } from "./util";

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
};
const OWN_SQL =
  "SELECT t.rowid AS n,t.id,t.title,t.genre,t.synopsis,t.year,t.minutes,t.poster_url,v.name AS vj FROM titles t LEFT JOIN vjs v ON v.id=t.vj_id WHERE t.status='published'";
const API_SQL =
  "SELECT rowid AS n,provider_id,title,year,minutes,genres,description,poster_url,vj FROM catalog_items WHERE hidden=0 AND match_key NOT IN (SELECT match_key FROM titles WHERE status='published')";
const runtime = (m: number | null) =>
  m ? (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`) : "";
const card = (
  id: number,
  t: { title: string; year: number | null; poster_url: string; vj: string | null },
  overview: string,
): MediaCardData => {
  const vj = t.vj && !/^non.?translated$/i.test(t.vj) ? t.vj : null;
  return {
    id,
    kind: "movie",
    title: t.title,
    poster: t.poster_url || null,
    backdrop: t.poster_url || null,
    year: String(t.year || ""),
    rating: 0,
    overview,
    badge: vj ? "translated" : "non-translated",
    cardVj: vj,
  };
};
const ownCard = (t: Own) => card(-(OWN + t.n), t, t.synopsis),
  apiCard = (t: Api) => card(-(API + t.n), t, t.description);
/** A movie his catalogue already has is not offered a second time. */
const isNew = (t: Api) =>
  !findLugandaStreams(t.title, t.year).length && !findNonTranslatedStreams(t.title, t.year).length;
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
    return [
      { title: "New on Fresh TV", items: own.map(ownCard) },
      { title: "More new movies", items: api.map(apiCard) },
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
    return [...own.map(ownCard), ...api.map(apiCard)];
  });
export async function studioDetail(id: number): Promise<MediaDetail> {
  const env = studioEnv(),
    gone = () => new Error("Movie or series is unavailable");
  if (!env) throw gone();
  if (id <= -API) {
    const t = (await apiShown(env))
      ? await env.DB.prepare(`${API_SQL} AND rowid=?`)
          .bind(-id - API)
          .first<Api>()
      : null;
    if (!t) throw gone();
    const link = await streamLink(env, t.provider_id),
      c = apiCard(t);
    return {
      ...c,
      genres: JSON.parse(t.genres) as string[],
      runtime: runtime(t.minutes),
      tagline: "",
      trailerKey: null,
      cast: [],
      similar: [],
      streams: "url" in link ? [{ vj: c.cardVj ?? "", href: link.url }] : [],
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
