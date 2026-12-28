import { later, studioEnv, type Env } from "./env";
import { currentManager, publicAuth, team } from "./auth";
import { poster, publish, servePoster, serveVideo, titles, upload, vjs } from "./movies";
import { adminMedia, advance, apiMovies, connected, syncState } from "./reelplexi";
import { apiMedia } from "./public-movies";
import { collect, dayOf, report, siteOrigins, tidy } from "./traffic";
import { crossSite, fail, getSetting, int, j, now, readJson, setSetting } from "./util";

/** What the website reads: only movies that were published in the Studio. */
async function publicApi(env: Env, r: Request, url: URL): Promise<Response | null> {
  const p = url.pathname;
  if (p === "/api/public/studio/tick" && r.method === "POST") {
    await tidy(env);
    await advance(env);
    return j({ ok: true });
  }
  if (p === "/api/public/studio/event" && r.method === "POST") return collect(env, r);
  if (
    p.startsWith("/api/public/studio/media/posters/") &&
    (r.method === "GET" || r.method === "HEAD")
  )
    return servePoster(env, p.slice("/api/public/studio/media/posters/".length));
  const video = /^\/api\/public\/studio\/video\/([0-9a-f-]{36})$/i.exec(p);
  if (video && (r.method === "GET" || r.method === "HEAD")) {
    const t = await env.DB.prepare("SELECT video_uid FROM titles WHERE id=? AND status='published'")
      .bind(video[1])
      .first<{ video_uid: string }>();
    return t
      ? serveVideo(env, r, t.video_uid.slice(3), true)
      : new Response("Not found", { status: 404 });
  }
  if (!p.startsWith("/api/public/studio/")) return null;
  // Temporary: shows how Reelplexi answers a browser on this website. Remove once playing is confirmed.
  if (p === "/api/public/studio/playcheck") return playCheck();
  const media = await apiMedia(env, r, p);
  if (media) return media;
  const o = r.headers.get("origin") || "",
    ok = siteOrigins(env, r).includes(o),
    cors: Record<string, string> = ok
      ? { "Access-Control-Allow-Origin": o, Vary: "Origin" }
      : { Vary: "Origin" };
  if (r.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        "Access-Control-Allow-Methods": "GET",
        "Access-Control-Max-Age": "86400",
      },
    });
  if (r.method !== "GET") return fail("Not found", 404);
  if (p === "/api/public/studio/movies") {
    const own = (
      await env.DB.prepare(
        "SELECT t.id,t.title,t.kind,t.genre,t.synopsis,t.year,t.minutes,t.rating,t.language,t.poster_url,t.featured,t.published_at,v.name AS vj FROM titles t LEFT JOIN vjs v ON v.id=t.vj_id WHERE t.status='published' ORDER BY t.published_at DESC LIMIT 1000",
      ).all<Record<string, unknown>>()
    ).results.map((t) => ({
      ...t,
      poster_url: t["poster_url"] ? url.origin + t["poster_url"] : "",
      video: `${url.origin}/api/public/studio/video/${t["id"]}`,
    }));
    return j({ movies: own }, 200, { ...cors, "Cache-Control": "public, max-age=60" });
  }
  return fail("Not found", 404);
}

function playCheck(): Response {
  const html = `<!doctype html><meta charset=utf-8><title>Play check</title><body><pre id=o></pre>
<p><a id=n href="/api/public/studio/play/movie/4.mp4">open video</a> <a id=e href="/api/public/studio/play/tv/1/1/1.mp4">open episode</a></p><div id=v></div>
<script>
const o=document.getElementById('o'),log=(...a)=>o.textContent+=a.join(' ')+'\\n';
const hide=t=>t.replace(/eyJ[\\w.-]+/g,'[token]').replace(/sk_live_\\w+/g,'[key]').slice(0,300);
const one=(n,opt)=>fetch('/api/public/studio/play/movie/4.mp4',{headers:{Range:'bytes=0-200'},...opt}).then(async r=>{const b=await r.clone().arrayBuffer().catch(()=>new ArrayBuffer(0));log(n,r.status,r.headers.get('content-type'),new URL(r.url).host,r.ok?[...new Uint8Array(b).slice(0,12)].map(x=>x.toString(16)).join(' '):hide(new TextDecoder().decode(b)))}).catch(e=>log(n,'blocked',e.message));
const vid=(n,set)=>new Promise(d=>{const v=document.createElement('video');v.muted=true;v.width=300;v.controls=true;set(v);v.onloadedmetadata=()=>{log(n,'OPENED',v.videoWidth+'x'+v.videoHeight,Math.round(v.duration)+'s');v.play()};v.onplaying=()=>{log(n,'PLAYING');d()};v.onerror=()=>{log(n,'ERROR',v.error.code,hide(v.error.message));d()};setTimeout(()=>{log(n,'state',v.readyState,v.networkState);d()},25000);v.src='/api/public/studio/play/movie/4.mp4';document.getElementById('v').append(v)});
(async()=>{log(location.origin,document.referrer);await one('fetch',{});await one('fetch-noref',{referrerPolicy:'no-referrer'});await vid('video',()=>{});await vid('video-cors',v=>v.crossOrigin='anonymous');log('DONE')})();
</script>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

async function overview(env: Env, r: Request): Promise<Response> {
  later(
    r,
    tidy(env).then(() => advance(env)),
  );
  const today = dayOf(now());
  const [own, api, traffic, log, series] = await env.DB.batch([
    env.DB.prepare(
      "SELECT COUNT(*) total,COALESCE(SUM(status='published'),0) published,COALESCE(SUM(file_bytes),0) bytes FROM titles",
    ),
    env.DB.prepare("SELECT COUNT(*) total,COALESCE(SUM(hidden),0) hidden FROM catalog_items"),
    env.DB.prepare(
      "SELECT COUNT(DISTINCT visitor) visitors,COALESCE(SUM(type='view'),0) views,COALESCE(SUM(type='play'),0) plays,COALESCE(SUM(type IN ('link','download')),0) links,COALESCE(SUM(type='fail'),0) fails FROM events WHERE day=?",
    ).bind(today),
    env.DB.prepare(
      "SELECT actor,action,detail,created_at FROM audit_logs ORDER BY created_at DESC LIMIT 8",
    ),
    env.DB.prepare("SELECT COUNT(*) n FROM catalog_series"),
  ]);
  let existing = null;
  try {
    existing = JSON.parse((await getSetting(env, "existing")) || "null");
  } catch {
    /* not counted yet */
  }
  return j({
    own: own!.results[0],
    api: {
      ...(api!.results[0] as object),
      series: Number((series!.results[0] as { n: number }).n),
      connected: connected(env),
      shown: (await getSetting(env, "api_public")) === "1",
      sync: await syncState(env),
    },
    today: traffic!.results[0],
    existing,
    activity: log!.results,
  });
}

/** Every Studio address, inside the website's own app. */
export async function handleStudio(r: Request): Promise<Response> {
  const env = studioEnv(r);
  if (!env) return fail("The Studio is not connected on this address.", 503);
  const url = new URL(r.url),
    p = url.pathname;
  try {
    const open = await publicApi(env, r, url);
    if (open) return open;
    const auth = await publicAuth(env, r, p);
    if (auth) return auth;
    if (!p.startsWith("/api/studio/")) return fail("Not found", 404);
    if (r.method !== "GET" && r.method !== "HEAD" && crossSite(r))
      return fail("Invalid request origin", 403);
    const me = await currentManager(env, r);
    if (!me) return fail("Studio sign-in required.", 401);
    const route = p.slice(12);
    if (route === "overview") return overview(env, r);
    if (route === "titles") return titles(env, r, me);
    if (route === "publish" && r.method === "POST") return publish(env, r, me);
    if (route === "upload") return upload(env, r, me);
    if (route === "poster" && r.method === "POST") return poster(env, r, me);
    if (route === "vjs") return vjs(env, r, me);
    if (route === "api-media" && r.method === "GET") return adminMedia(env, r);
    if (route === "api-movies") return apiMovies(env, r, me);
    if (route === "traffic") return report(env, r);
    if (route === "team") return team(env, r, me);
    if (route === "preview" && (r.method === "GET" || r.method === "HEAD")) {
      const t = await env.DB.prepare("SELECT video_uid FROM titles WHERE id=?")
        .bind(url.searchParams.get("id") || "")
        .first<{ video_uid: string }>();
      return t?.video_uid.startsWith("r2:")
        ? serveVideo(env, r, t.video_uid.slice(3), false)
        : fail("No video yet", 404);
    }
    // The count of movies already on his website. The browser reads his public list; this only remembers the totals.
    if (route === "existing" && r.method === "POST") {
      const b = await readJson(r, 4096),
        n = (k: string) => int(b, k, 0, 0, 1_000_000);
      await setSetting(
        env,
        "existing",
        JSON.stringify({
          movies: n("movies"),
          nonTranslated: n("nonTranslated"),
          series: n("series"),
          episodes: n("episodes"),
          at: now(),
        }),
      );
      return j({ ok: true });
    }
    return fail("Not found", 404);
  } catch (e) {
    console.error(
      JSON.stringify({
        event: "request_failed",
        path: p,
        error: e instanceof Error ? e.message : String(e),
      }),
    );
    return fail("Something went wrong. Please try again.", 500);
  }
}
