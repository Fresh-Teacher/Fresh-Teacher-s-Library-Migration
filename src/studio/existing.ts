/** Reads the public movie list already on his website. Read-only: the Studio has no way to change these files. */
const RAW =
  "https://raw.githubusercontent.com/Fresh-Teacher/fresh-teacher.github.io/main/src/data/freshflix/";
export type Existing = {
  title: string;
  year?: number;
  vj: string;
  kind: "Movie" | "Non-translated" | "Series";
  cover: boolean;
  episodes?: number;
};
export async function loadExisting(): Promise<{
  rows: Existing[];
  counts: { movies: number; nonTranslated: number; series: number; episodes: number };
}> {
  const get = async (f: string) => {
    const r = await fetch(RAW + f);
    if (!r.ok) throw Error("His movie list could not be read right now. Please try again.");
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
      title: String(x.title),
      year: x.year,
      vj: String(x.vj || ""),
      kind: "Movie" as const,
      cover: !!(x.poster || x.thumbnail),
    })),
    ...n.map((x) => ({
      title: String(x.title),
      year: x.year,
      vj: "",
      kind: "Non-translated" as const,
      cover: !!(x.poster || x.thumbnail),
    })),
    ...s.map((x) => ({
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
