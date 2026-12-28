import { describe, expect, it, vi } from "vitest";
import { requestPlayerGrant } from "@/studio/server/reelplexi-player";

const opts = {
  apiBase: "https://api.reelplexi.com/v1",
  key: "test-secret-only",
  site: "https://studio.example",
  path: "movie/123",
};

describe("Studio signed player", () => {
  it("requests a fresh signed movie embed with the key only in server headers", async () => {
    const url = "https://api.reelplexi.com/v1/embed/movie/123?token=mock-signed";
    const fetcher = vi.fn(async () => Response.json({ embed_url: url }));
    expect(await requestPlayerGrant({ ...opts, fetcher })).toEqual({ url });
    expect(await requestPlayerGrant({ ...opts, fetcher })).toEqual({ url });
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [endpoint, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit];
    expect(endpoint.searchParams.get("content_id")).toBe("123");
    expect(endpoint.searchParams.get("content_type")).toBe("movie");
    expect(endpoint.href).not.toContain(opts.key);
    expect(new Headers(init.headers).get("X-API-Key")).toBe(opts.key);
    expect(new Headers(init.headers).get("Origin")).toBe(opts.site);
    expect(init.method).toBe("POST");
  });

  it("preserves the selected season and episode in the signed request", async () => {
    const url = "https://api.reelplexi.com/v1/embed/tv/456/2/3?token=mock-signed";
    const fetcher = vi.fn(async () => Response.json({ data: { embed_url: url } }));
    expect(await requestPlayerGrant({ ...opts, path: "tv/456/2/3", fetcher })).toEqual({ url });
    const [endpoint] = fetcher.mock.calls[0] as unknown as [URL];
    expect(endpoint.searchParams.get("content_type")).toBe("tv");
    expect(endpoint.searchParams.get("season")).toBe("2");
    expect(endpoint.searchParams.get("episode")).toBe("3");
  });

  it.each([
    "https://wrong.example/v1/embed/movie/123?token=abc",
    "https://api.reelplexi.com/v1/embed/movie/999?token=abc",
    "https://api.reelplexi.com/v1/embed/movie/123?key=test-secret-only",
    "https://api.reelplexi.com/v1/embed/movie/123?token=abc&key=test-secret-only",
    "https://api.reelplexi.com/v1/embed/movie/123",
  ])("rejects unsafe or incorrect embed URL %s", async (embed_url) => {
    const fetcher = vi.fn(async () => Response.json({ embed_url }));
    expect(await requestPlayerGrant({ ...opts, fetcher })).toHaveProperty("error");
  });

  it("reports a denied plan/domain without returning provider credentials", async () => {
    const fetcher = vi.fn(async () => Response.json({ error: opts.key }, { status: 403 }));
    const result = await requestPlayerGrant({ ...opts, fetcher });
    expect(result).toHaveProperty("error");
    expect(JSON.stringify(result)).not.toContain(opts.key);
  });
});
