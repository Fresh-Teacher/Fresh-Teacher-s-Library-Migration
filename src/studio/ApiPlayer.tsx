import { useEffect, useRef, useState } from "react";
import { Download, LoaderCircle, Play, X } from "lucide-react";
import { api } from "./api";

export type Pick = { title: string; note: string } & (
  { kind: "movies" | "series"; id: string } | { kind: "upload"; id: string; file: string }
);
type Link = { url: string; hls: boolean };
type Episode = { season: number; episode: number; title: string };
const err = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const link = (what: "stream" | "download", path: string) =>
  api<Link>(`/api/studio/api-media?what=${what}&path=${encodeURIComponent(path)}`);
const length = (s: number) =>
  s >= 3600
    ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
    : `${Math.floor(s / 60)}m ${Math.floor(s % 60)}s`;
const save = (url: string, name = "") => {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
};
/** Starts a download and says so. Used by the button on each title. */
export async function startDownload(m: Pick) {
  if (m.kind === "upload") save(`/api/studio/preview?id=${m.id}`, m.file || `${m.title}.mp4`);
  else save((await link("download", `movie/${m.id}`)).url, `${m.title}.mp4`);
}

/** The Studio's own player for checking a title. It works even while API titles are hidden from customers. */
export function ApiPlayer({ m, close }: { m: Pick; close: () => void }) {
  const video = useRef<HTMLVideoElement>(null),
    [list, setList] = useState<Episode[] | null>(null),
    [at, setAt] = useState<Episode | null>(null),
    [src, setSrc] = useState<Link | null>(null),
    [hosted, setHosted] = useState(""),
    [direct, setDirect] = useState(false),
    [retry, setRetry] = useState(0),
    [state, setState] = useState("Getting the video link…"),
    [bad, setBad] = useState(false),
    [saving, setSaving] = useState("");
  const say = (text: string, failed = false) => {
    setState(text);
    setBad(failed);
  };
  const path =
    m.kind === "movies"
      ? `movie/${m.id}`
      : m.kind === "series" && at
        ? `tv/${m.id}/${at.season}/${at.episode}`
        : "";
  useEffect(() => {
    if (m.kind !== "series") return;
    let live = true;
    setList(null);
    setAt(null);
    say("Getting the episodes…");
    api<{ episodes: Episode[] }>(`/api/studio/api-media?series=${encodeURIComponent(m.id)}`)
      .then((d) => {
        if (!live) return;
        setList(d.episodes);
        if (d.episodes[0]) setAt(d.episodes[0]);
        else say("Reelplexi has no episodes for this series yet.", true);
      })
      .catch((e) => live && say(err(e), true));
    return () => { live = false; };
  }, [m.kind, m.id]);
  useEffect(() => {
    let live = true;
    setSrc(null);
    setHosted("");
    setSaving("");
    if (m.kind === "upload") {
      say("Loading the uploaded video…");
      setSrc({ url: `/api/studio/preview?id=${m.id}`, hls: false });
      return;
    }
    if (!path) return;
    say("Getting the video link…");
    void (async () => {
      const { player } = direct
        ? { player: "" }
        : await api<{ player: string }>(
            `/api/studio/api-media?what=player&path=${encodeURIComponent(path)}`,
          );
      if (!live) return;
      if (player) {
        setHosted(player);
        say("Signed player received. Press play inside the Reelplexi frame.");
        return;
      }
      const l = await link("stream", path);
      if (!live) return;
      say("Link received. Loading the video…");
      setSrc(l);
    })().catch((e) => live && say(err(e), true));
    return () => {
      live = false;
    };
  }, [m.kind, m.id, path, direct, retry]);
  useEffect(() => {
    const v = video.current;
    if (!v || !src) return;
    let stop = () => {},
      gone = false;
    const play = () => void v.play().catch(() => undefined);
    if (src.hls && !v.canPlayType("application/vnd.apple.mpegurl")) {
      void import("hls.js").then(({ default: Hls }) => {
        if (gone) return;
        if (!Hls.isSupported()) {
          say("This browser does not support HLS. Try the Reelplexi player.", true);
          return;
        }
        const h = new Hls();
        stop = () => h.destroy();
        h.on(Hls.Events.ERROR, (_, d) => {
          if (!gone && d.fatal) say("The video could not load. Try the Reelplexi player or retry.", true);
        });
        h.on(Hls.Events.MEDIA_ATTACHED, () => h.loadSource(src.url));
        h.on(Hls.Events.MANIFEST_PARSED, play);
        h.attachMedia(v);
      }).catch(() => !gone && say("Could not load the HLS player. Please retry.", true));
    } else {
      v.src = src.url;
      play();
    }
    return () => {
      gone = true;
      stop();
      v.removeAttribute("src");
      v.load();
    };
  }, [src]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [close]);
  const download = async () => {
    setSaving("Getting the download link…");
    try {
      if (m.kind === "upload") await startDownload(m);
      else
        save(
          (await link("download", path)).url,
          `${m.title}${at ? ` S${at.season}E${at.episode}` : ""}.mp4`,
        );
      setSaving("Download started. Check your browser's downloads.");
    } catch (e) {
      setSaving(`Download failed: ${err(e)}`);
    }
  };
  const seasons = [...new Set((list || []).map((e) => e.season))];
  return (
    <div className="fs-modal" role="dialog" aria-modal="true" aria-label={m.title} onClick={close}>
      <div onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <h2>{m.title}</h2>
            <small>{m.note}</small>
          </div>
          <button aria-label="Close player" onClick={close} autoFocus>
            <X size={20} />
          </button>
        </header>
        {hosted && (
          <iframe
            key={hosted}
            src={hosted}
            title={m.title}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )}
        <video
          hidden={!!hosted}
          ref={video}
          controls
          playsInline
          preload="auto"
          onCanPlay={(e) =>
            say(
              e.currentTarget.videoWidth
                ? `Ready${Number.isFinite(e.currentTarget.duration) ? `, ${length(e.currentTarget.duration)} long` : ""}. Press play.`
                : "This browser could not find a playable video picture. Try the Reelplexi player.",
              !e.currentTarget.videoWidth,
            )
          }
          onWaiting={() => say("Loading more of the video…")}
          onPlaying={() => say("Playing. It works.")}
          onError={() => {
            if (!src || !video.current?.error) return;
            say(
              video.current.error.code === 3 || video.current.error.code === 4
                ? "This device cannot decode the video format. Try the Reelplexi player."
                : "The video could not be opened. Retry for a fresh link or try the Reelplexi player.",
              true,
            );
          }}
        />
        <p className={bad ? "fs-error" : "fs-note"} role="status">
          {!bad && /…$/.test(state) && <LoaderCircle size={15} className="fs-spin" />} {state}
        </p>
        {!!list?.length && at && (
          <div className="fs-pick">
            <select
              aria-label="Season"
              value={at.season}
              onChange={(e) => setAt(list.find((x) => x.season === Number(e.target.value)) || at)}
            >
              {seasons.map((s) => (
                <option key={s} value={s}>
                  Season {s}
                </option>
              ))}
            </select>
            <select
              aria-label="Episode"
              value={at.episode}
              onChange={(e) =>
                setAt(
                  list.find(
                    (x) => x.season === at.season && x.episode === Number(e.target.value),
                  ) || at,
                )
              }
            >
              {list
                .filter((x) => x.season === at.season)
                .map((x) => (
                  <option key={x.episode} value={x.episode}>
                    Episode {x.episode}
                    {x.title ? `: ${x.title}` : ""}
                  </option>
                ))}
            </select>
          </div>
        )}
        <div className="fs-actions">
          {m.kind !== "upload" && !!path && (
            <button className="fm-secondary" onClick={() => setDirect(!direct)}>
              <Play size={16} /> {direct ? "Reelplexi player" : "Try direct video"}
            </button>
          )}
          <button
            className="fm-secondary"
            disabled={m.kind === "series" && !path}
            onClick={() => setRetry((n) => n + 1)}
          >
            Retry player
          </button>
          {src && !hosted && (
            <button className="fm-secondary" onClick={() => void video.current?.play().catch(() => undefined)}>
              <Play size={16} /> Play
            </button>
          )}
          <button
            className="fm-primary"
            disabled={m.kind === "series" && !at}
            onClick={() => void download()}
          >
            <Download size={16} /> Download
          </button>
        </div>
        {saving && (
          <p className={/^Download failed/.test(saving) ? "fs-error" : "fs-note"} role="status">
            {saving}
          </p>
        )}
      </div>
    </div>
  );
}
