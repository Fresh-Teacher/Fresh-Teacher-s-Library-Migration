/** Obtain an official short-lived Reelplexi embed grant without putting an API key in the browser. */
export type PlayerGrant = { url: string } | { error: string };

export async function requestPlayerGrant({
  apiBase,
  key,
  site,
  path,
  fetcher = fetch,
}: {
  apiBase: string;
  key: string;
  site: string;
  path: string;
  fetcher?: typeof fetch;
}): Promise<PlayerGrant> {
  const match = /^(?:movie\/([\w-]{1,80})|tv\/([\w-]{1,80})\/(\d{1,3})\/(\d{1,4}))$/.exec(path);
  if (!match || !key) return { error: "The Reelplexi player is not configured for this title." };
  let base: URL;
  try {
    base = new URL(apiBase);
  } catch {
    return { error: "The Reelplexi API address is invalid." };
  }
  if (base.protocol !== "https:" || base.username || base.password)
    return { error: "The Reelplexi API must use HTTPS." };
  const endpoint = new URL(`${apiBase.replace(/\/$/, "")}/embed/token`);
  endpoint.searchParams.set("content_id", match[1] || match[2]!);
  endpoint.searchParams.set("content_type", match[1] ? "movie" : "tv");
  if (match[2]) {
    endpoint.searchParams.set("season", match[3]!);
    endpoint.searchParams.set("episode", match[4]!);
  }
  try {
    const res = await fetcher(endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        "X-API-Key": key,
        Accept: "application/json",
        ...(site ? { Origin: site, Referer: `${site}/` } : {}),
      },
    });
    if (!res.ok) {
      const reason =
        res.status === 401 ? "The Reelplexi API key was refused."
        : res.status === 403 ? "Reelplexi denied the player request. Check the allowed website and plan."
        : res.status === 404 ? "Reelplexi could not find this title or player endpoint."
        : res.status === 429 ? "Reelplexi's API limit has been reached."
        : `Reelplexi returned HTTP ${res.status} while creating the player.`;
      return { error: reason };
    }
    const body = (await res.json()) as {
      embed_url?: string;
      data?: { embed_url?: string };
    };
    const raw = body.data?.embed_url || body.embed_url;
    if (typeof raw !== "string") return { error: "Reelplexi did not return a signed player URL." };
    const url = new URL(raw);
    const expected = `${base.pathname.replace(/\/$/, "")}/embed/${path}`;
    // Never accept a different title, an untrusted destination or a URL containing a long-lived key.
    if (
      url.origin !== base.origin || url.pathname !== expected || url.username || url.password ||
      !url.searchParams.get("token") || url.searchParams.has("key") ||
      url.searchParams.has("api_key") || raw.includes(key)
    ) return { error: "Reelplexi returned an invalid or unsupported signed player URL." };
    // The signed URL is returned unchanged; the caller must use it immediately and never persist it.
    return { url: raw };
  } catch {
    return { error: "Could not create the Reelplexi player. Please retry." };
  }
}
