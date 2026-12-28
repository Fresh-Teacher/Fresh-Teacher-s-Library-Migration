/** Reelplexi connection, adapted from Fast Movies lib/reelplexi.ts and lib/catalog-sync.ts.
 * Uses the key created for this client (Cloudflare secret CATALOG_API_KEY) and always identifies itself as this
 * client's own Studio address, never as another website. The key never leaves the server. */
import { catalogKey, type Env } from "./env";
import type { Manager } from "./auth";
import { audit, fail, getSetting, j, matchKey, now, readJson, setSetting, str } from "./util";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- provider answers have no fixed shape
type Raw = any;
const s = (v: unknown) =>
  typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
const list = (b: any): Raw[] =>
  Array.isArray(b)
    ? b
    : Array.isArray(b?.data)
      ? b.data
      : Array.isArray(b?.movies)
        ? b.movies
        : Array.isArray(b?.results)
          ? b.results
          : Array.isArray(b?.data?.movies)
            ? b.data.movies
            : [];
const one = (b: any): Raw => (b?.data && !Array.isArray(b.data) ? b.data : b?.movie || b);
export const connected = (env: Env) => !!catalogKey(env);

export function normalize(m: Raw) {
  const id = s(m?.id ?? m?.movie_id),
    title = s(m?.title ?? m?.name);
  if (!id || !title || !/^[\w-]{1,80}$/.test(id)) return null;
  const y = Number(m.year ?? String(m.release_date || "").slice(0, 4)),
    mins = Number(m.duration_mins ?? m.runtime ?? m.duration);
  const genres = (
    Array.isArray(m.genres)
      ? m.genres
      : typeof m.genres === "string"
        ? m.genres.split(",")
        : m.genre
          ? [m.genre]
          : []
  )
    .map((g: any) => s(typeof g === "object" ? g?.name : g))
    .filter(Boolean)
    .slice(0, 6);
  const poster = s(m.poster_url || m.poster || m.image);
  return {
    id,
    title: title.slice(0, 160),
    year: y >= 1900 && y <= 2100 ? y : null,
    minutes: mins > 0 && mins < 1000 ? Math.round(mins) : null,
    language: s(m.language ?? m.original_language).slice(0, 40),
    genres,
    vj: s(typeof m.vj === "object" ? m.vj?.name : (m.vj ?? m.vj_name)).slice(0, 80),
    tmdbId: s(m.tmdb_id) || null,
    description: s(m.description ?? m.overview ?? m.synopsis).slice(0, 2000),
    poster: /^https:\/\//.test(poster) ? poster.slice(0, 800) : "",
  };
}
const origin = async (env: Env) => await getSetting(env, "studio_origin");
async function call(env: Env, path: string): Promise<any> {
  const key = catalogKey(env);
  if (!key)
    throw Object.assign(
      Error("Reelplexi is not connected yet. Add the CATALOG_API_KEY secret in Cloudflare."),
      { status: 503 },
    );
  const site = await origin(env);
  const res = await fetch(
    (env.CATALOG_API_BASE || "https://api.reelplexi.com/v1").replace(/\/$/, "") + path,
    {
      headers: {
        authorization: `Bearer ${key}`,
        accept: "application/json",
        ...(site ? { origin: site, referer: `${site}/` } : {}),
      },
    },
  );
  const body = await res.json().catch(() => ({}));
  if (!res.ok)
    throw Object.assign(
      Error(
        res.status === 401
          ? "Reelplexi refused the API key. Check the CATALOG_API_KEY secret."
          : res.status === 403
            ? `Reelplexi says this key or plan does not allow it. Check that ${site || "the Studio address"} is the allowed website for this key.`
            : res.status === 429
              ? "The Reelplexi monthly request limit is used up"
              : res.status === 404
                ? "Not found on Reelplexi"
                : `Reelplexi answered ${res.status}`,
      ),
      { status: res.status },
    );
  return body;
}

export type Sync = {
  status: "idle" | "running" | "paused" | "completed" | "error";
  mode: "pages" | "ids";
  page: number;
  nextId: number;
  imported: number;
  total: number | null;
  lastError: string;
  updatedAt: number;
  lockUntil: number;
  lastCheck: number;
};
const blank: Sync = {
  status: "idle",
  mode: "pages",
  page: 1,
  nextId: 0,
  imported: 0,
  total: null,
  lastError: "",
  updatedAt: 0,
  lockUntil: 0,
  lastCheck: 0,
};
const SIZE = 25;
export async function syncState(env: Env): Promise<Sync> {
  try {
    return { ...blank, ...JSON.parse((await getSetting(env, "sync")) || "{}") };
  } catch {
    return blank;
  }
}
const save = (env: Env, x: Sync) =>
  setSetting(env, "sync", JSON.stringify({ ...x, updatedAt: now() }));
async function store(env: Env, raws: Raw[]) {
  const items = raws
      .map(normalize)
      .filter((x): x is NonNullable<ReturnType<typeof normalize>> => !!x),
    at = now();
  if (!items.length) return { ids: [] as string[], added: 0 };
  const before = (
    await env.DB.prepare(
      `SELECT provider_id FROM catalog_items WHERE provider_id IN (${items.map(() => "?").join(",")})`,
    )
      .bind(...items.map((i) => i.id))
      .all<{ provider_id: string }>()
  ).results.length;
  await env.DB.batch(
    items.map((i) =>
      env.DB.prepare(
        `INSERT INTO catalog_items(provider_id,title,year,minutes,language,genres,description,poster_url,vj,tmdb_id,match_key,first_seen_at,synced_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(provider_id) DO UPDATE SET title=excluded.title,year=excluded.year,minutes=COALESCE(excluded.minutes,minutes),description=CASE WHEN excluded.description='' THEN description ELSE excluded.description END,poster_url=CASE WHEN excluded.poster_url='' THEN poster_url ELSE excluded.poster_url END,vj=CASE WHEN excluded.vj='' THEN vj ELSE excluded.vj END,match_key=excluded.match_key,synced_at=excluded.synced_at`,
      ).bind(
        i.id,
        i.title,
        i.year,
        i.minutes,
        i.language,
        JSON.stringify(i.genres),
        i.description,
        i.poster,
        i.vj,
        i.tmdbId,
        matchKey(i.title, i.year),
        at,
        at,
      ),
    ),
  );
  return { ids: items.map((i) => i.id), added: new Set(items.map((i) => i.id)).size - before };
}
/** One import step: a page of 25 movies, or 10 single movies when the provider's page list breaks (as it did for Fast Movies). */
export async function syncStep(env: Env): Promise<Sync> {
  const raw = await getSetting(env, "sync"),
    st = await syncState(env);
  if (st.status !== "running" || st.lockUntil > now()) return st;
  const lock = JSON.stringify({ ...st, lockUntil: now() + 90_000 });
  if (
    !(
      await env.DB.prepare("UPDATE settings SET value=?,updated_at=? WHERE key='sync' AND value=?")
        .bind(lock, now(), raw)
        .run()
    ).meta.changes
  )
    return syncState(env);
  let next: Sync = { ...st, lockUntil: 0, lastError: "" };
  try {
    if (st.mode === "ids") {
      let id = st.nextId;
      const got: Raw[] = [];
      for (let n = 0; n < 10 && id >= 1; n++, id--) {
        if (
          await env.DB.prepare("SELECT 1 FROM catalog_items WHERE provider_id=?")
            .bind(String(id))
            .first()
        )
          continue;
        try {
          got.push(one(await call(env, `/movies/${id}`)));
        } catch (e) {
          if ((e as { status?: number }).status !== 404) throw e;
        }
      }
      const r = await store(env, got);
      next = {
        ...next,
        nextId: id,
        imported: st.imported + r.added,
        status: id < 1 ? "completed" : "running",
        lastCheck: now(),
      };
    } else {
      let body: any,
        fault: Error | null = null;
      try {
        body = await call(env, `/movies?page=${st.page}&per_page=${SIZE}`);
      } catch (e) {
        fault = e as Error;
        if (st.page === 1 || Number((e as { status?: number }).status) < 500) throw e;
      }
      const p = body?.pagination || body?.meta?.pagination || body?.meta || {},
        records = fault ? [] : list(body);
      const total = Number(p.total ?? p.total_count ?? body?.total) || st.total,
        pages =
          Number(p.total_pages ?? p.last_page ?? body?.total_pages) ||
          (total ? Math.ceil(total / SIZE) : null);
      const r = await store(env, records);
      const repeated =
        st.page > 1 &&
        records.length > 0 &&
        r.added === 0 &&
        !!pages &&
        st.page < pages &&
        st.imported < (total || 0) &&
        st.imported > 0 &&
        st.imported <= SIZE;
      if (fault || repeated || (!records.length && pages && st.page <= pages)) {
        const low =
          Number(
            (
              await env.DB.prepare(
                "SELECT MIN(CAST(provider_id AS INTEGER)) n FROM catalog_items",
              ).first<{ n: number }>()
            )?.n,
          ) || 0;
        if (low < 2) throw fault || Error("Reelplexi returned no movies for this page");
        next = { ...next, mode: "ids", nextId: low - 1, total };
      } else
        next = {
          ...next,
          page: st.page + 1,
          total,
          imported: st.imported + r.added,
          lastCheck: now(),
          status: (pages ? st.page >= pages : records.length < SIZE) ? "completed" : "running",
        };
    }
  } catch (e) {
    const status = Number((e as { status?: number }).status);
    next = {
      ...st,
      lockUntil: 0,
      status: status >= 500 || !status ? "paused" : "error",
      lastError: String((e as Error).message).slice(0, 300),
    };
  }
  const latest = await syncState(env);
  if (latest.status !== "running") {
    await save(env, { ...latest, lockUntil: 0 });
    return latest;
  }
  await save(env, next);
  return next;
}
/** Keeps the import moving: called while an admin has the Studio open and by visits to the website. A lock prevents double work. */
export async function advance(env: Env) {
  if (!connected(env)) return;
  const st = await syncState(env);
  if (st.status === "running") {
    // About 20 seconds of work per visit: Cloudflare ends background work after 30.
    for (const until = now() + 20_000; now() < until; ) {
      const before = await syncState(env);
      if (before.lockUntil > now() || (await syncStep(env)).status !== "running") break;
    }
    return;
  }
  // A provider outage pauses the import; try again after 15 minutes.
  if (st.status === "paused" && st.lastError && now() - st.updatedAt > 15 * 60_000) {
    await save(env, { ...st, status: "running", lastError: "" });
    return;
  }
  // Afterwards: look for new movies every 6 hours (two requests).
  if (st.status === "completed" && now() - st.lastCheck > 6 * 3600_000) {
    try {
      let added = 0;
      for (const page of [1, 2]) {
        const r = await store(env, list(await call(env, `/movies?page=${page}&per_page=${SIZE}`)));
        added += r.added;
        if (!r.added) break;
      }
      await save(env, { ...st, imported: st.imported + added, lastCheck: now(), lastError: "" });
    } catch (e) {
      await save(env, {
        ...st,
        lastCheck: now(),
        lastError: String((e as Error).message).slice(0, 300),
      });
    }
  }
}
export async function streamLink(
  env: Env,
  id: string,
): Promise<{ url: string; hls: boolean } | { error: string }> {
  try {
    const b = one(await call(env, `/stream/movie/${encodeURIComponent(id)}`)),
      url = s(b?.stream_url || b?.url);
    if (!/^https:\/\//i.test(url)) return { error: "Reelplexi returned no video for this movie" };
    if (url.includes(catalogKey(env)) || /[?&](?:api_key|key)=/i.test(url))
      return { error: "The video link contained the API key, so it was refused" };
    return { url, hls: /\.m3u8(\?|$)/i.test(url) || /mpegurl/i.test(s(b.type || b.format)) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
export async function apiMovies(env: Env, r: Request, me: Manager): Promise<Response> {
  if (r.method === "GET") {
    const q = new URL(r.url).searchParams,
      page = Math.max(1, Math.min(2000, Number(q.get("page")) || 1)),
      term = (q.get("q") || "").trim().slice(0, 80),
      like = `%${term.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
    const where = term ? "WHERE title LIKE ? ESCAPE '\\' OR vj LIKE ? ESCAPE '\\'" : "",
      args = term ? [like, like] : [];
    const [rows, n] = await env.DB.batch([
      env.DB.prepare(
        `SELECT provider_id AS id,title,year,vj,poster_url,hidden,first_seen_at FROM catalog_items ${where} ORDER BY year DESC, first_seen_at DESC, provider_id DESC LIMIT 48 OFFSET ?`,
      ).bind(...args, (page - 1) * 48),
      env.DB.prepare(`SELECT COUNT(*) n FROM catalog_items ${where}`).bind(...args),
    ]);
    return j({
      connected: connected(env),
      shown: (await getSetting(env, "api_public")) === "1",
      sync: await syncState(env),
      movies: rows!.results,
      found: Number((n!.results[0] as { n: number })?.n) || 0,
      page,
    });
  }
  const b = await readJson(r),
    action = str(b, "action", 20);
  if (action === "hide" || action === "show") {
    await env.DB.prepare("UPDATE catalog_items SET hidden=? WHERE provider_id=?")
      .bind(action === "hide" ? 1 : 0, str(b, "id", 80))
      .run();
    return j({ ok: true });
  }
  if (me.role !== "owner") return fail("Only an owner can change the API connection.", 403);
  if (action === "public") {
    await setSetting(env, "api_public", b["on"] === true ? "1" : "0");
    await audit(
      env,
      me.email,
      b["on"] === true ? "api_movies_shown" : "api_movies_hidden",
      "setting",
      "api_public",
    );
    return j({ ok: true });
  }
  // Reelplexi checks the website address of each key: this is always the Studio's own real address.
  await setSetting(env, "studio_origin", new URL(r.url).origin);
  if (!connected(env))
    return fail(
      "Reelplexi is not connected yet. Add the CATALOG_API_KEY secret in Cloudflare.",
      503,
    );
  if (action === "test") {
    try {
      const m = list(await call(env, "/movies?page=1&per_page=1"));
      return m.length
        ? j({ ok: true, sample: normalize(m[0])?.title || "" })
        : fail("Connected, but Reelplexi returned no movies", 502);
    } catch (e) {
      return fail((e as Error).message, 502);
    }
  }
  const st = await syncState(env);
  if (action === "start") {
    if (st.status !== "completed")
      await save(env, { ...st, status: "running", lastError: "", lockUntil: 0 });
    return j({ sync: await syncStep(env) });
  }
  if (action === "pause") {
    await save(env, { ...st, status: "paused", lastError: "", lockUntil: 0 });
    return j({ sync: await syncState(env) });
  }
  return fail("Unknown action");
}
