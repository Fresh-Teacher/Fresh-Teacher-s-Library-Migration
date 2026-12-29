import { afterEach, describe, expect, it, vi } from "vitest";
import { probeStreamHeaders } from "@/studio/playback-report";
describe("owner stream header probe",()=>{
 afterEach(()=>vi.unstubAllGlobals());
 it("makes a HEAD request with no attached credentials or media body",async()=>{
  const fetchMock=vi.fn(async()=>new Response(null,{status:200,headers:{"content-type":"video/mp4","accept-ranges":"bytes"}}));
  vi.stubGlobal("fetch",fetchMock);
  expect(await probeStreamHeaders("https://media.example/demo?token=test")).toBe("HEAD HTTP 200; type: video/mp4; byte ranges: Supported");
  expect(fetchMock).toHaveBeenCalledWith(expect.any(String),expect.objectContaining({method:"HEAD",credentials:"omit",mode:"cors"}));
 });
 it("does not confuse blocked CORS with a provider rejection",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>{throw new TypeError("Failed to fetch")}));
  expect(await probeStreamHeaders("https://media.example/demo?token=test")).toBe("HEAD not observable (network or CORS restriction)");
 });
});
