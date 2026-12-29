/** Interpret only signed direct-video fields returned by the provider's stream endpoint.
 * Never substitute a download URL, an embed URL, another account, or another domain. */
type RecordValue = Record<string, unknown>;
export type DirectLink = { url: string; hls: boolean } | { error: string };
const object = (v: unknown): RecordValue => v && typeof v === "object" && !Array.isArray(v) ? v as RecordValue : {};
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
export function parseDirectStream(payload: unknown, catalogKey: string): DirectLink {
  const root = object(payload), data = object(root.data);
  const candidates = [data.stream_url, data.streamUrl, root.stream_url, root.streamUrl, data.url, root.url];
  const url = candidates.map(text).find(Boolean) || "";
  if (!url) return { error: "Reelplexi returned no direct stream URL. Confirm direct streaming is included in this account." };
  let parsed: URL;
  try { parsed = new URL(url); } catch { return { error: "Reelplexi returned an invalid direct video address." }; }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return { error: "Reelplexi returned an unsupported direct video address." };
  let decodedPath = parsed.pathname;
  try { decodedPath = decodeURIComponent(parsed.pathname); } catch { /* Keep the original path. */ }
  if (/(?:^|\/)embed(?:\/|$)/i.test(decodedPath)) return { error: "Reelplexi returned an embedded player rather than a direct video address." };
  const keyExposed = !!catalogKey && (url.includes(catalogKey) || decodedPath.includes(catalogKey) || Array.from(parsed.searchParams.values()).some(v => v.includes(catalogKey)));
  if (keyExposed || Array.from(parsed.searchParams.keys()).some(k => /^(?:api_key|key)$/i.test(k))) return { error: "The direct link contained an API key, so it was refused." };
  const info = [data.type, data.format, data.mime_type, data.content_type, root.type, root.format, root.mime_type, root.content_type].map(text).join(" ");
  return { url, hls: data.hls === true || root.hls === true || /\.m3u8$/i.test(parsed.pathname) || /mpegurl|\bhls\b/i.test(info) };
}
