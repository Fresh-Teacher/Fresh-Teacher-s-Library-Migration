/** Reads the public movie list already on his website. The files are only read. How a title is shown can be
 * changed from the Studio; that is saved in the Studio's own database. */
import { movieKey, seriesKey } from "./site-key";
const RAW =
  "https://raw.githubusercontent.com/Fresh-Teacher/fresh-teacher.github.io/main/src/data/freshflix/";
export type Existing = {
  key: string;
  /** The video link, for movies. */
  href?: string;
  poster?: string;
  title: string;
  year?: number;
  vj: string;
  kind: "Movie" | "Non-translated" | "Series";
  cover: boolean;
  episodes?: number;
};
const picture = (x: any) => {
  const p = String(x.poster || "");
  if (/^\/[\w-]+\.(jpg|png)$/i.test(p)) return `https://image.tmdb.org/t/p/w185${p}`;
  const t = String(x.thumbnail || "");
  return /^(https:\/\/|\/)/.test(t) ? t : "";
};
export async function loadExisting(): Promise<{
  rows: Existing[];
  counts: { movies: number; nonTranslated: number; series: number; episodes: number };
}> {
  const get = async (f: string) => {
    const r = await fetch(RAW + f);
    if (!r.ok) throw Error("The movie list could not be read right now. Please try again.");
    return r.json() as Promise<any[]>;
  };
  const [m, n, s] = await Promise.all([
    get("luganda-movies.json"),
    get("non-translated-movies.json"),
    get("luganda-series.json"),
  ]);
  const eps = (x: any) =>
    (x.seasons || []).reduce((a: number, y: any) => a + (Number(y.episodes) || 0), 0);
  const rows: Existing[] = [
    ...m.map((x) => ({
      key: movieKey(String(x.title), x.year, String(x.vj || "")),
      href: String(x.href || ""),
      poster: picture(x),
      title: String(x.title),
      year: x.year,
      vj: String(x.vj || ""),
      kind: "Movie" as const,
      cover: !!(x.poster || x.thumbnail),
    })),
    ...n.map((x) => ({
      key: movieKey(String(x.title), x.year),
      href: String(x.href || ""),
      poster: picture(x),
      title: String(x.title),
      year: x.year,
      vj: "",
      kind: "Non-translated" as const,
      cover: !!(x.poster || x.thumbnail),
    })),
    ...s.map((x) => ({
      key: seriesKey(String(x.slug)),
      poster: picture(x),
      title: String(x.title),
      vj: String(x.vj || ""),
      kind: "Series" as const,
      cover: !!x.thumbnail,
      episodes: eps(x),
    })),
  ];
  return {
    rows,
    counts: {
      movies: m.length,
      nonTranslated: n.length,
      series: s.length,
      episodes: s.reduce((a, x) => a + eps(x), 0),
    },
  };
}
