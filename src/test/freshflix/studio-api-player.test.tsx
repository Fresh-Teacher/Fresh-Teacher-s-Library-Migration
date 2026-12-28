import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiPlayer } from "@/studio/ApiPlayer";
import { api, ApiError } from "@/studio/api";

vi.mock("@/studio/api", async (original) => ({
  ...(await original<typeof import("@/studio/api")>()),
  api: vi.fn(),
}));

const movie = { kind: "movies", id: "123", title: "Demo title", note: "" } as const;
const requests = vi.mocked(api);
describe("Studio direct-first playback", () => {
  beforeEach(() => {
    requests.mockReset();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  it("requests direct video before an official player and falls back if the direct request fails", async () => {
    requests.mockRejectedValueOnce(new Error("Stream unavailable"));
    requests.mockResolvedValueOnce({ player: "https://provider.example/embed/movie/123?token=test" });
    render(<ApiPlayer m={movie} close={() => {}} />);
    await waitFor(() => expect(screen.getByTitle(movie.title)).toBeInTheDocument());
    expect(requests).toHaveBeenCalledTimes(2);
    expect(requests.mock.calls[0]?.[0]).toContain("what=stream");
    expect(requests.mock.calls[1]?.[0]).toContain("what=player");
    expect(screen.getByText("Direct video: Stream unavailable")).toBeInTheDocument();
  });
  it("uses a direct video without requesting an iframe when a playable link is returned", async () => {
    requests.mockResolvedValueOnce({ url: "https://provider.example/demo.mp4", hls: false });
    render(<ApiPlayer m={movie} close={() => {}} />);
    await waitFor(() => expect(document.querySelector("video")?.src).toBe("https://provider.example/demo.mp4"));
    expect(requests).toHaveBeenCalledTimes(1);
    expect(screen.queryByTitle(movie.title)).not.toBeInTheDocument();
  });
  it("does not try another playback method when the Studio session is expired", async () => {
    requests.mockRejectedValueOnce(new ApiError("Studio sign-in required.", 401));
    render(<ApiPlayer m={movie} close={() => {}} />);
    await screen.findByText("Studio sign-in required.");
    expect(requests).toHaveBeenCalledTimes(1);
  });
});
