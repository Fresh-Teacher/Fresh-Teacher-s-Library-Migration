import { createServerFn } from "@tanstack/react-start";
import * as catalog from "./movie-catalog";
import { STUDIO_CATEGORY } from "./categories";
import { isStudioMovie, studioCategory, studioDetail, studioRows, studioSearch, studioSeries } from "@/studio/server/public-movies";

export type { MediaKind, MediaCardData, MediaDetail } from "./movie-catalog";

type DataOf<F> = F extends (input: { data: infer I }) => unknown ? I : never;
// The catalog validates its own input; these wrappers only cross the network boundary.
const pass = <F,>() => (d: unknown) => d as DataOf<F>;

export const getHome = createServerFn({ method: "GET" }).handler(async () => {
  // Movies published in the Studio come first; the bundled shelves follow unchanged.
  const [home, studio] = await Promise.all([catalog.getHome(), studioRows()]);
  return studio.length ? { ...home, rows: [...studio, ...home.rows] } : home;
});
export const getHomeMore = createServerFn({ method: "GET" }).handler(() => catalog.getHomeMore());
export const getExplorePage = createServerFn({ method: "GET" })
  .inputValidator(pass<typeof catalog.getExplorePage>())
  .handler(({ data }) => catalog.getExplorePage({ data }));
export const getVjMoviesPage = createServerFn({ method: "GET" })
  .inputValidator(pass<typeof catalog.getVjMoviesPage>())
  .handler(({ data }) => catalog.getVjMoviesPage({ data }));
export const getCategoryPage = createServerFn({ method: "GET" })
  .inputValidator(pass<typeof catalog.getCategoryPage>())
  .handler(({ data }) => data.slug === STUDIO_CATEGORY.slug ? studioCategory(data.page) : catalog.getCategoryPage({ data }));
export const searchMedia = createServerFn({ method: "GET" })
  .inputValidator(pass<typeof catalog.searchMedia>())
  .handler(async ({ data }) => {
    const [studio, found] = await Promise.all([studioSearch(data.q), catalog.searchMedia({ data })]);
    return [...studio, ...found];
  });
export const getDetail = createServerFn({ method: "GET" })
  .inputValidator(pass<typeof catalog.getDetail>())
  .handler(({ data }) => isStudioMovie(data.id) ? studioDetail(data.id, data.kind) : catalog.getDetail({ data }));
export const getLocalDetail = createServerFn({ method: "GET" })
  .inputValidator(pass<typeof catalog.getLocalDetail>())
  .handler(({ data }) => isStudioMovie(data.id) ? studioDetail(data.id) : catalog.getLocalDetail({ data }));
export const searchLocalCatalog = createServerFn({ method: "GET" })
  .inputValidator(pass<typeof catalog.searchLocalCatalog>())
  .handler(async ({ data }) => {
    const [studio, found] = await Promise.all([studioSearch(data.q), catalog.searchLocalCatalog({ data })]);
    return { ...found, cards: [...studio, ...found.cards] };
  });
export const getSeriesList = createServerFn({ method: "GET" }).handler(async () => {
  const [his, studio] = await Promise.all([catalog.getSeriesList(), studioSeries()]);
  return [...his, ...studio];
});
