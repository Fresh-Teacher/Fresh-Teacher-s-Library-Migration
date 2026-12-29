import "./studio.css";
import "./fresh.css";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity,
  Clapperboard,
  CloudUpload,
  Download,
  Eye,
  Film,
  HardDrive,
  LayoutDashboard,
  Library,
  LogOut,
  Menu,
  Mic,
  MousePointerClick,
  Play,
  Plug,
  Plus,
  Search,
  Settings2,
  Trash2,
  TriangleAlert,
  Users,
} from "lucide-react";
import { api, date, num, size, time } from "./api";
import { ApiPlayer, startDownload, type Pick } from "./ApiPlayer";
import { loadExisting, type Existing } from "./existing";
import { TrafficPage } from "./Traffic";
import { blank, JobBar, toForm, UploadPage, useUploader, type Form } from "./Upload";
import { Empty, Field, Heading, Status, type Notify, type Title, type Vj } from "./ui";

type Me = { id: string; email: string; name: string; role: "owner" | "manager" };
type Sync = {
  status: string;
  mode: string;
  imported: number;
  total: number | null;
  lastError: string;
  lastCheck: number;
};
type Over = {
  own: { total: number; published: number; bytes: number };
  api: {
    total: number;
    hidden: number;
    series: number;
    connected: boolean;
    shown: boolean;
    sync: Sync;
  };
  today: { visitors: number; views: number; plays: number; links: number; fails: number };
  existing: {
    movies: number;
    nonTranslated: number;
    series: number;
    episodes: number;
    at: number;
  } | null;
  activity: { actor: string; action: string; detail: string; created_at: number }[];
};
type Tab =
  "home" | "movies" | "upload" | "api" | "existing" | "vjs" | "traffic" | "team" | "settings";
const PAGES: { id: Tab; name: string; group: string; icon: typeof Film }[] = [
  { id: "home", name: "Dashboard", group: "", icon: LayoutDashboard },
  { id: "traffic", name: "Traffic", group: "", icon: Activity },
  { id: "upload", name: "Upload a movie", group: "Movies", icon: CloudUpload },
  { id: "movies", name: "Uploaded movies", group: "Movies", icon: Clapperboard },
  { id: "api", name: "API movies", group: "Movies", icon: Plug },
  { id: "existing", name: "Already on website", group: "Movies", icon: Library },
  { id: "vjs", name: "VJs", group: "Movies", icon: Mic },
  { id: "team", name: "Admins", group: "Manage", icon: Users },
  { id: "settings", name: "Settings", group: "Manage", icon: Settings2 },
];
const err = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

function Login({ done }: { done: (m: Me) => void }) {
  const [token] = useState(() => /^#invite=([\w-]{20,100})$/.exec(location.hash)?.[1] || ""),
    [inv, setInv] = useState<{ email: string; name: string } | null>(null);
  const [email, setEmail] = useState(""),
    [name, setName] = useState(""),
    [pass, setPass] = useState(""),
    [again, setAgain] = useState(""),
    [msg, setMsg] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (token)
      api<{ email: string; name: string }>("/api/studio/auth/invite", { token })
        .then((i) => {
          setInv(i);
          setName(i.name);
        })
        .catch((e) => setMsg(err(e)));
  }, [token]);
  async function go(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    if (inv && pass !== again) {
      setMsg("The two passwords are not the same.");
      return;
    }
    setBusy(true);
    try {
      const r = inv
        ? await api<{ manager: Me }>("/api/studio/auth/accept", { token, name, password: pass })
        : await api<{ manager: Me }>("/api/studio/auth/login", { email, password: pass });
      history.replaceState(history.state, "", "/studio");
      done(r.manager);
    } catch (x) {
      setMsg(err(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="fm-studio">
      <div className="fs-login">
        <form onSubmit={go}>
          <div className="fs-logo">
            <img src="/freshflix/icon-192.png" alt="" />
            <div>
              <b>Fresh TV</b>
              <small>MANAGEMENT STUDIO</small>
            </div>
          </div>
          <div>
            <h2>{inv ? "Create your password" : "Sign in"}</h2>
            <p>{inv ? `You are joining as ${inv.email}` : "For Studio admins only"}</p>
          </div>
          {inv ? (
            <Field label="Your name">
              <input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          ) : (
            <Field label="Email">
              <input
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
          )}
          <Field
            label="Password"
            hint={inv ? "At least 12 characters. A short sentence is easy to remember." : undefined}
          >
            <input
              type="password"
              autoComplete={inv ? "new-password" : "current-password"}
              required
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
          </Field>
          {inv && (
            <Field label="Password again">
              <input
                type="password"
                autoComplete="new-password"
                required
                value={again}
                onChange={(e) => setAgain(e.target.value)}
              />
            </Field>
          )}
          {msg && (
            <p className="fs-error" role="alert">
              {msg}
            </p>
          )}
          <button className="fm-primary" disabled={busy}>
            {busy ? "Please wait…" : inv ? "Create password and enter" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}

const ACTIONS: Record<string, string> = {
  uploaded_movie: "uploaded a video",
  created_movie: "added a movie",
  updated_movie: "edited a movie",
  published: "published",
  unpublished: "unpublished",
  deleted_draft: "deleted a draft",
  uploaded_cover: "added a cover",
  invited: "invited",
  removed_person: "removed an admin",
  joined_studio: "joined the Studio",
  added_vj: "added a VJ",
  api_movies_shown: "showed API movies",
  api_movies_hidden: "hid API movies",
  changed_role: "changed a role",
};
function Home({ o, go }: { o: Over; go: (t: Tab) => void }) {
  const x = o.existing;
  return (
    <>
      <Heading title="Dashboard" text="All movies and today’s traffic in one place.">
        <button className="fm-primary" onClick={() => go("upload")}>
          <Plus size={18} /> Upload a movie
        </button>
      </Heading>
      <h2 className="fs-h">Movies</h2>
      <div className="fs-cards">
        <button className="fs-card" onClick={() => go("existing")}>
          <span>
            <Library size={17} /> Already on website
          </span>
          <strong>{x ? num(x.movies + x.nonTranslated) : "…"}</strong>
          <small>
            {x
              ? `movies, plus ${num(x.series)} series with ${num(x.episodes)} episodes`
              : "Counting his list"}
          </small>
        </button>
        <button className="fs-card" onClick={() => go("movies")}>
          <span>
            <Clapperboard size={17} /> Uploaded here
          </span>
          <strong>{num(o.own.total)}</strong>
          <small>
            {num(o.own.published)} live, {num(o.own.total - o.own.published)} drafts
          </small>
        </button>
        <button className="fs-card" onClick={() => go("api")}>
          <span>
            <Plug size={17} /> From the API
          </span>
          <strong>{num(o.api.total)}</strong>
          <small>
            {!o.api.connected
              ? "Not connected yet"
              : `movies, plus ${num(o.api.series)} series. ${o.api.shown ? "Shown to customers" : "Hidden from customers"}`}
          </small>
        </button>
        <div className="fs-card">
          <span>
            <HardDrive size={17} /> Movie storage used
          </span>
          <strong>{size(o.own.bytes)}</strong>
          <small>Only movies uploaded here</small>
        </div>
      </div>
      <h2 className="fs-h">Today</h2>
      <div className="fs-cards">
        {(
          [
            [Eye, "Visitors", o.today.visitors, `${num(o.today.views)} pages opened`],
            [Play, "Movies played", o.today.plays, "On the website"],
            [MousePointerClick, "Links opened", o.today.links, "Including downloads"],
            [
              TriangleAlert,
              "Failed plays",
              o.today.fails,
              o.today.fails ? "See which ones in Traffic" : "No problems reported",
            ],
          ] as [typeof Eye, string, number, string][]
        ).map(([I, t, v, s]) => (
          <button className="fs-card" key={t} onClick={() => go("traffic")}>
            <span>
              <I size={17} /> {t}
            </span>
            <strong>{num(v)}</strong>
            <small>{s}</small>
          </button>
        ))}
      </div>
      <div className="fs-box">
        <h2>Latest changes</h2>
        <p>What admins did in the Studio</p>
        {o.activity.length ? (
          <div className="fs-rows">
            {o.activity.map((a, i) => (
              <div className="fs-row" key={i}>
                <div>
                  <b>
                    {a.actor.split("@")[0]} {ACTIONS[a.action] || a.action.replaceAll("_", " ")}
                  </b>
                  <small>{a.detail}</small>
                </div>
                <small>{time(a.created_at)}</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="fs-note">Nothing yet.</p>
        )}
      </div>
    </>
  );
}

function Movies({
  titles,
  edit,
  refresh,
  notify,
  add,
}: {
  titles: Title[];
  edit: (t: Title) => void;
  refresh: () => Promise<void>;
  notify: Notify;
  add: () => void;
}) {
  const [q, setQ] = useState(""),
    [f, setF] = useState("all"),
    [pick, setPick] = useState<Pick | null>(null),
    rows = titles.filter(
      (t) =>
        (f === "all" || t.status === f) &&
        `${t.title} ${t.vj_name || ""} ${t.genre}`.toLowerCase().includes(q.toLowerCase()),
    );
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      notify(ok);
      await refresh();
    } catch (e) {
      notify(err(e));
    }
  };
  const own = (t: Title): Pick => ({
    kind: "upload",
    id: t.id,
    title: t.title,
    note: [t.year, t.vj_name].filter(Boolean).join(" · "),
    file: t.source_file,
  });
  return (
    <>
      {pick && <ApiPlayer m={pick} close={() => setPick(null)} />}
      <Heading title="Uploaded movies" text="Movies uploaded from a computer into this Studio.">
        <button className="fm-primary" onClick={add}>
          <Plus size={18} /> Upload a movie
        </button>
      </Heading>
      <section className="fm-panel">
        <div className="fm-controls">
          <div className="fm-search-input">
            <Search size={18} />
            <input
              aria-label="Search movies"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search title, VJ or category"
            />
          </div>
          <div className="fm-filter">
            <select aria-label="Status" value={f} onChange={(e) => setF(e.target.value)}>
              <option value="all">All</option>
              <option value="published">Live</option>
              <option value="draft">Drafts</option>
            </select>
          </div>
        </div>
        {rows.length ? (
          <div className="fm-table-scroll">
            <table className="fm-table fm-library-table">
              <thead>
                <tr>
                  <th>MOVIE</th>
                  <th>VJ</th>
                  <th>STATUS</th>
                  <th>SIZE</th>
                  <th>UPLOADED</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <button className="fm-title-cell" onClick={() => edit(t)}>
                        <span className="fm-mini-poster">
                          {t.poster_url ? <img src={t.poster_url} alt="" /> : <Film size={18} />}
                        </span>
                        <span>
                          <strong>{t.title}</strong>
                          <small>
                            {t.genre} · {t.year}
                          </small>
                        </span>
                      </button>
                    </td>
                    <td>{t.vj_name || <span className="fm-muted">None</span>}</td>
                    <td>
                      <Status status={t.status} />
                    </td>
                    <td>
                      {t.video_uid ? (
                        size(t.file_bytes)
                      ) : (
                        <span className="fm-muted">No video</span>
                      )}
                    </td>
                    <td>{date(t.created_at)}</td>
                    <td>
                      <div className="fm-actions">
                        {!!t.video_uid && (
                          <>
                            <button
                              aria-label={`Play ${t.title}`}
                              title="Play"
                              onClick={() => setPick(own(t))}
                            >
                              <Play size={17} />
                            </button>
                            <button
                              aria-label={`Download ${t.title}`}
                              title="Download"
                              onClick={() => void startDownload(own(t))}
                            >
                              <Download size={17} />
                            </button>
                          </>
                        )}
                        <button aria-label={`Edit ${t.title}`} title="Edit" onClick={() => edit(t)}>
                          <Settings2 size={17} />
                        </button>
                        {t.status !== "published" && (
                          <button
                            aria-label={`Delete ${t.title}`}
                            title="Delete draft"
                            className="fm-danger-icon"
                            onClick={() => {
                              if (
                                confirm(`Delete “${t.title}” and its video? This cannot be undone.`)
                              )
                                void act(
                                  () => api(`/api/studio/titles?id=${t.id}`, undefined, "DELETE"),
                                  "Draft deleted",
                                );
                            }}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={titles.length ? "No movies match" : "No uploads yet"}
            description={
              titles.length ? "Try another search." : "Upload the first movie from your computer."
            }
            action={
              <button className="fm-primary" onClick={add}>
                <Plus size={16} /> Upload a movie
              </button>
            }
          />
        )}
      </section>
    </>
  );
}

type ApiList = {
  connected: boolean;
  shown: boolean;
  sync: Sync;
  seriesSync: Sync;
  found: number;
  page: number;
  movies: {
    id: string;
    title: string;
    year: number | null;
    vj: string;
    poster_url: string;
    hidden: number;
    on_site: number;
  }[];
};
function ApiMovies({
  me,
  notify,
  refresh,
}: {
  me: Me;
  notify: Notify;
  refresh: () => Promise<void>;
}) {
  const [d, setD] = useState<ApiList | null>(null),
    [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [kind, setKind] = useState<"movies" | "series">("movies"),
    [checks, setChecks] = useState<{ name: string; ok: boolean; note: string }[] | null>(null),
    [pick, setPick] = useState<Pick | null>(null),
    [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api<ApiList>(`/api/studio/api-movies?kind=${kind}&page=${page}&q=${encodeURIComponent(q)}`)
        .then(setD)
        .catch((e) => notify(err(e))),
    [page, q, kind],
  );
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load]);
  const importing = d?.sync.status === "running" || d?.seriesSync.status === "running";
  useEffect(() => {
    if (!importing) return;
    // Asking for the overview is also what keeps the import moving while this page is open.
    const t = setInterval(() => void refresh().then(load), 10000);
    return () => clearInterval(t);
  }, [importing, load]);
  const test = async () => {
    setBusy(true);
    try {
      setChecks(
        (
          await api<{ checks: { name: string; ok: boolean; note: string }[] }>(
            "/api/studio/api-movies",
            { action: "test" },
          )
        ).checks,
      );
    } catch (e) {
      notify(err(e));
    } finally {
      setBusy(false);
    }
  };
  const act = async (b: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try {
      await api("/api/studio/api-movies", b);
      if (ok) notify(ok);
      await load();
      await refresh();
    } catch (e) {
      notify(err(e));
    } finally {
      setBusy(false);
    }
  };
  if (!d) return <div className="fm-loading">Loading…</div>;
  const words: Record<string, string> = {
    idle: "Not imported yet",
    running: "Importing now",
    paused: "Paused",
    completed: "All imported. New ones are checked every 6 hours",
    error: "Stopped. It tries again every 15 minutes",
  };
  const parts = [
      { name: "Movies", s: d.sync },
      { name: "Series", s: d.seriesSync },
    ],
    done = parts.every((x) => x.s.status === "completed"),
    started = parts.some((x) => x.s.status !== "idle");
  return (
    <>
      <Heading
        title="API movies"
        text="Movies and series that come from Reelplexi. They are kept apart from uploaded movies."
      />
      {pick && <ApiPlayer m={pick} close={() => setPick(null)} />}
      <div className="fs-box" style={{ marginBottom: 16 }}>
        <h2>Fast Movies playback test</h2>
        <p className="fs-note">One original MP4 served by Fast Movies. Tests the same Fresh TV direct player without Reelplexi.</p>
        <div className="fs-actions">
          <button className="fm-primary" onClick={() => setPick({ kind: "fast-movies-test", id: "original-sample", title: "Fast Movies test clip", note: "Original MP4 · 6 seconds" })}><Play size={16} /> Play test video</button>
        </div>
      </div>
      <div className="fs-two">
        <div className="fs-box">
          <h2>{d.connected ? "Reelplexi is connected" : "Reelplexi is not connected yet"}</h2>
          {!d.connected && (
            <p>
              Add the API key as a Cloudflare secret named CATALOG_API_KEY. The key is never shown
              here.
            </p>
          )}
          {d.connected && (
            <>
              {parts.map(({ name, s }) => (
                <div key={name}>
                  <p>
                    <b>{name}:</b> {words[s.status]}
                  </p>
                  {s.status !== "idle" && (
                    <p className="fs-note">
                      {num(s.imported)} imported{s.total ? ` of about ${num(s.total)}` : ""}
                    </p>
                  )}
                  {s.status === "running" && !!s.total && (
                    <div className="fs-sync">
                      <div style={{ width: `${Math.min(100, (s.imported / s.total) * 100)}%` }} />
                    </div>
                  )}
                  {s.lastError && <p className="fs-error">{s.lastError}</p>}
                </div>
              ))}
              {me.role === "owner" && (
                <div className="fs-actions">
                  <button className="fm-secondary" disabled={busy} onClick={() => void test()}>
                    Test connection
                  </button>
                  {importing ? (
                    <button
                      className="fm-secondary"
                      disabled={busy}
                      onClick={() => void act({ action: "pause" }, "Import paused")}
                    >
                      Pause
                    </button>
                  ) : (
                    !done && (
                      <button
                        className="fm-primary"
                        disabled={busy}
                        onClick={() =>
                          void act({ action: "start" }, "Import started. You can close this page.")
                        }
                      >
                        {started ? "Continue import" : "Import everything"}
                      </button>
                    )
                  )}
                </div>
              )}
              {checks && (
                <ul className="fs-checks">
                  {checks.map((c) => (
                    <li key={c.name} className={c.ok ? "" : "fs-error"}>
                      <b>
                        {c.ok ? "✓" : "✗"} {c.name}
                      </b>{" "}
                      {c.note}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
        <div className="fs-box">
          <h2>Show to customers</h2>
          <p>
            {d.shown
              ? "API movies and series are on the website. A title he already has from the same VJ is not shown twice."
              : "API movies and series are hidden. Only admins see them here."}
          </p>
          {me.role === "owner" && (
            <button
              className={d.shown ? "fm-secondary" : "fm-primary"}
              disabled={busy || !d.connected}
              onClick={() =>
                void act(
                  { action: "public", on: !d.shown },
                  d.shown ? "API movies are hidden" : "API movies are shown",
                )
              }
            >
              {d.shown ? "Hide from customers" : "Show to customers"}
            </button>
          )}
        </div>
      </div>
      <section className="fm-panel" style={{ padding: 20 }}>
        <div className="fs-actions" style={{ marginBottom: 14 }}>
          {(["movies", "series"] as const).map((k) => (
            <button
              key={k}
              className={kind === k ? "fm-primary" : "fm-secondary"}
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                setPage(1);
              }}
            >
              {k === "movies" ? "Movies" : "Series"}
            </button>
          ))}
        </div>
        <div className="fm-search-input" style={{ marginBottom: 16 }}>
          <Search size={18} />
          <input
            aria-label="Search API movies"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search title or VJ"
          />
        </div>
        {d.movies.length ? (
          <>
            <p className="fs-note" style={{ marginBottom: 14 }}>
              {num(d.found)} {kind}
            </p>
            <div className="fs-grid">
              {d.movies.map((m) => (
                <div key={m.id} className={`fs-tile ${m.hidden ? "off" : ""}`}>
                  {m.poster_url ? (
                    <img src={m.poster_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="ph">
                      <Film />
                    </div>
                  )}
                  <b>{m.title}</b>
                  <small>
                    {[m.year, m.vj, m.on_site ? "Already on his site" : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                  <div className="fs-tile-row">
                    <button
                      className="go"
                      aria-label={`Play ${m.title}`}
                      onClick={() =>
                        setPick({
                          kind,
                          id: m.id,
                          title: m.title,
                          note: [m.year, m.vj].filter(Boolean).join(" · "),
                        })
                      }
                    >
                      <Play size={14} /> {kind === "series" ? "Episodes" : "Play"}
                    </button>
                    {kind === "movies" && (
                      <button
                        aria-label={`Download ${m.title}`}
                        title="Download"
                        onClick={() => {
                          notify("Getting the download link…");
                          startDownload({ kind, id: m.id, title: m.title, note: "" })
                            .then(() => notify("Download started"))
                            .catch((e) => notify(`Download failed: ${err(e)}`));
                        }}
                      >
                        <Download size={14} />
                      </button>
                    )}
                  </div>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void act({ action: m.hidden ? "show" : "hide", id: m.id, kind }, "")
                    }
                  >
                    {m.hidden ? "Show" : "Hide"}
                  </button>
                </div>
              ))}
            </div>
            {d.found > 48 && (
              <div className="fs-pager">
                <button
                  className="fm-secondary"
                  disabled={page < 2}
                  onClick={() => setPage(page - 1)}
                >
                  Back
                </button>
                <span>
                  Page {page} of {num(Math.ceil(d.found / 48))}
                </span>
                <button
                  className="fm-secondary"
                  disabled={page * 48 >= d.found}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        ) : (
          <Empty
            title={q ? `No ${kind} match` : `No API ${kind} yet`}
            description={q ? "Try another search." : "They appear here after the import starts."}
          />
        )}
      </section>
    </>
  );
}

function ExistingPage({
  rows,
  error,
  reload,
}: {
  rows: Existing[] | null;
  error: string;
  reload: () => void;
}) {
  const [q, setQ] = useState(""),
    [k, setK] = useState("all"),
    [page, setPage] = useState(1);
  const list = useMemo(
      () =>
        (rows || []).filter(
          (r) =>
            (k === "all" || (k === "nocover" ? !r.cover : r.kind === k)) &&
            `${r.title} ${r.vj}`.toLowerCase().includes(q.toLowerCase()),
        ),
      [rows, q, k],
    ),
    show = list.slice((page - 1) * 50, page * 50);
  return (
    <>
      <Heading
        title="Already on website"
        text="The movies and series his website has today. View only: the Studio cannot change or remove them."
      />
      <section className="fm-panel">
        <div className="fm-controls">
          <div className="fm-search-input">
            <Search size={18} />
            <input
              aria-label="Search website movies"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search title or VJ"
            />
          </div>
          <div className="fm-filter">
            <select
              aria-label="Type"
              value={k}
              onChange={(e) => {
                setK(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All</option>
              <option value="Movie">Luganda movies</option>
              <option value="Non-translated">Non-translated</option>
              <option value="Series">Series</option>
              <option value="nocover">Missing cover</option>
            </select>
          </div>
        </div>
        {error ? (
          <Empty
            title="Could not read the list"
            description={error}
            action={
              <button className="fm-secondary" onClick={reload}>
                Try again
              </button>
            }
          />
        ) : !rows ? (
          <div className="fm-loading">Reading his movie list…</div>
        ) : show.length ? (
          <>
            <div className="fm-table-scroll">
              <table className="fm-table">
                <thead>
                  <tr>
                    <th>TITLE</th>
                    <th>TYPE</th>
                    <th>VJ</th>
                    <th>YEAR</th>
                  </tr>
                </thead>
                <tbody>
                  {show.map((r, i) => (
                    <tr key={i}>
                      <td>
                        <strong>{r.title}</strong>
                      </td>
                      <td>
                        {r.kind}
                        {r.episodes ? ` · ${num(r.episodes)} episodes` : ""}
                      </td>
                      <td>{r.vj || <span className="fm-muted">None</span>}</td>
                      <td>{r.year || ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="fs-pager" style={{ paddingBottom: 18 }}>
              <button
                className="fm-secondary"
                disabled={page < 2}
                onClick={() => setPage(page - 1)}
              >
                Back
              </button>
              <span>
                {num(list.length)} titles · page {page} of {num(Math.ceil(list.length / 50))}
              </span>
              <button
                className="fm-secondary"
                disabled={page * 50 >= list.length}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          </>
        ) : (
          <Empty title="No titles match" description="Try another search." />
        )}
      </section>
    </>
  );
}

function Vjs({
  vjs,
  refresh,
  notify,
}: {
  vjs: Vj[];
  refresh: () => Promise<void>;
  notify: Notify;
}) {
  const [name, setName] = useState("");
  return (
    <>
      <Heading title="VJs" text="The names you can choose when uploading a movie." />
      <div className="fs-box">
        <form
          className="fs-actions"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api("/api/studio/vjs", { name });
              setName("");
              await refresh();
              notify("VJ added");
            } catch (x) {
              notify(err(x));
            }
          }}
        >
          <input
            className="fs-in"
            aria-label="New VJ name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. VJ Junior"
            style={{
              flex: 1,
              minWidth: 180,
              padding: "11px 13px",
              borderRadius: 10,
              border: "1px solid var(--fm-border)",
              background: "#0f1415",
            }}
          />
          <button className="fm-primary">
            <Plus size={16} /> Add VJ
          </button>
        </form>
        <div className="fs-rows" style={{ marginTop: 16 }}>
          {vjs.map((v) => (
            <div className="fs-row" key={v.id}>
              <div>
                <b>{v.name}</b>
                <small>
                  {num(v.movies)} uploaded here{v.status === "inactive" ? " · switched off" : ""}
                </small>
              </div>
              <button
                className="fm-text-button"
                onClick={async () => {
                  try {
                    await api("/api/studio/vjs", {
                      ...v,
                      status: v.status === "active" ? "inactive" : "active",
                    });
                    await refresh();
                  } catch (x) {
                    notify(err(x));
                  }
                }}
              >
                {v.status === "active" ? "Switch off" : "Switch on"}
              </button>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

type Person = Me & { lastLoginAt: number | null };
function Team({ me, notify }: { me: Me; notify: Notify }) {
  const [d, setD] = useState<{
      people: Person[];
      invites: { email: string; role: string; expires_at: number }[];
    } | null>(null),
    [email, setEmail] = useState(""),
    [role, setRole] = useState("manager"),
    [link, setLink] = useState("");
  const load = () =>
    api<typeof d>("/api/studio/team")
      .then(setD)
      .catch((e) => notify(err(e)));
  useEffect(() => {
    void load();
  }, []);
  const act = async (b: Record<string, unknown>, ok: string) => {
      try {
        const r = await api<{ link?: string }>("/api/studio/team", b);
        if (r.link) setLink(r.link);
        notify(ok);
        await load();
      } catch (e) {
        notify(err(e));
      }
    },
    owner = me.role === "owner";
  return (
    <>
      <Heading
        title="Admins"
        text="Who can enter this Studio. An owner can add or remove anyone at any time."
      />
      <div className="fs-two">
        <div className="fs-box">
          <h2>People</h2>
          <p>Owners manage everything. Managers upload and publish movies.</p>
          <div className="fs-rows">
            {d?.people.map((p) => (
              <div className="fs-row" key={p.id}>
                <div>
                  <b>
                    {p.name || p.email}
                    {p.id === me.id ? " (you)" : ""}
                  </b>
                  <small>
                    {p.email} · {p.role === "owner" ? "Owner" : "Manager"}
                    {p.lastLoginAt ? ` · last sign-in ${time(p.lastLoginAt)}` : ""}
                  </small>
                </div>
                {owner && (
                  <div className="fs-actions">
                    <button
                      className="fm-text-button"
                      onClick={() =>
                        void act(
                          {
                            action: "role",
                            id: p.id,
                            role: p.role === "owner" ? "manager" : "owner",
                          },
                          "Role changed",
                        )
                      }
                    >
                      Make {p.role === "owner" ? "manager" : "owner"}
                    </button>
                    <button
                      className="fm-text-button fm-text-danger"
                      onClick={() => {
                        if (confirm(`Remove ${p.email}? They are signed out at once.`))
                          void act({ action: "remove", id: p.id }, "Removed");
                      }}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          {!!d?.invites.length && (
            <>
              <h3 className="fs-h">Waiting to join</h3>
              {d.invites.map((i) => (
                <div className="fs-row" key={i.email}>
                  <div>
                    <b>{i.email}</b>
                    <small>
                      {i.role === "owner" ? "Owner" : "Manager"} · link ends {time(i.expires_at)}
                    </small>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
        {owner && (
          <div className="fs-box">
            <h2>Add an admin</h2>
            <p>Creates a private link. Send it to that person; they choose their own password.</p>
            <form
              className="fs-form"
              onSubmit={(e) => {
                e.preventDefault();
                setLink("");
                void act({ action: "invite", email, role }, "Link created").then(() =>
                  setEmail(""),
                );
              }}
            >
              <Field label="Email">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              <Field label="Role">
                <select value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="manager">Manager</option>
                  <option value="owner">Owner</option>
                </select>
              </Field>
              <button className="fm-primary" style={{ justifySelf: "start" }}>
                Create link
              </button>
            </form>
            {link && (
              <>
                <code className="fs-code">{link}</code>
                <button
                  className="fm-secondary"
                  onClick={() =>
                    void navigator.clipboard.writeText(link).then(() => notify("Link copied"))
                  }
                >
                  Copy link
                </button>
                <p className="fs-note" style={{ marginTop: 10 }}>
                  Works once, for 3 days. Send it only to that person.
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function SettingsPage({ notify }: { notify: Notify }) {
  const [cur, setCur] = useState(""),
    [next, setNext] = useState("");
  return (
    <>
      <Heading title="Settings" text="Your password and how visitors are counted." />
      <div className="fs-two">
        <div className="fs-box">
          <h2>Change your password</h2>
          <p>Other devices are signed out.</p>
          <form
            className="fs-form"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api("/api/studio/team", { action: "password", current: cur, password: next });
                setCur("");
                setNext("");
                notify("Password changed");
              } catch (x) {
                notify(err(x));
              }
            }}
          >
            <Field label="Current password">
              <input
                type="password"
                autoComplete="current-password"
                required
                value={cur}
                onChange={(e) => setCur(e.target.value)}
              />
            </Field>
            <Field label="New password" hint="At least 12 characters">
              <input
                type="password"
                autoComplete="new-password"
                required
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
            </Field>
            <button className="fm-primary" style={{ justifySelf: "start" }}>
              Change password
            </button>
          </form>
        </div>
        <div className="fs-box">
          <h2>Counting visitors</h2>
          <p>
            The website counts visits, movie plays and link clicks by itself. It saves no names,
            cookies or IP addresses, and deletes the details after 90 days.
          </p>
        </div>
      </div>
    </>
  );
}

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    if (location.hash.startsWith("#invite=")) {
      setMe(null);
      return;
    }
    api<Me>("/api/studio/auth/me")
      .then(setMe)
      .catch(() => setMe(null));
    const out = () => setMe(null);
    addEventListener("studio-signed-out", out);
    return () => removeEventListener("studio-signed-out", out);
  }, []);
  if (me === undefined)
    return (
      <div className="fm-studio">
        <div className="fs-login">
          <p>Opening the Studio…</p>
        </div>
      </div>
    );
  return me ? <Studio me={me} out={() => setMe(null)} /> : <Login done={setMe} />;
}
function Studio({ me, out }: { me: Me; out: () => void }) {
  const [tab, setTab] = useState<Tab>("home"),
    [menu, setMenu] = useState(false),
    [o, setO] = useState<Over | null>(null),
    [titles, setTitles] = useState<Title[]>([]),
    [vjs, setVjs] = useState<Vj[]>([]),
    [fail, setFail] = useState(""),
    [toast, setToast] = useState(""),
    [form, setForm] = useState<Form>(blank),
    [rows, setRows] = useState<Existing[] | null>(null),
    [rowsErr, setRowsErr] = useState("");
  const notify = useCallback((m: string) => {
    setToast(m);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  const refresh = useCallback(async () => {
    try {
      const [a, b, c] = await Promise.all([
        api<Over>("/api/studio/overview"),
        api<{ titles: Title[] }>("/api/studio/titles"),
        api<{ vjs: Vj[] }>("/api/studio/vjs"),
      ]);
      setO(a);
      setTitles(b.titles);
      setVjs(c.vjs);
      setFail("");
    } catch (e) {
      setFail(err(e));
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const readExisting = useCallback(async () => {
    setRowsErr("");
    try {
      const d = await loadExisting();
      setRows(d.rows);
      await api("/api/studio/existing", d.counts);
      await refresh();
    } catch (e) {
      setRowsErr(err(e));
    }
  }, [refresh]);
  const stale = !!o && (!o.existing || Date.now() - o.existing.at > 86400_000);
  useEffect(() => {
    if (!rows && !rowsErr && (stale || tab === "existing")) void readExisting();
  }, [stale, tab]);
  const up = useUploader(notify, refresh);
  const go = (t: Tab) => {
      if (t === "upload") setForm(blank());
      setTab(t);
      setMenu(false);
      scrollTo(0, 0);
    },
    edit = (t: Title) => {
      setForm(toForm(t));
      setTab("upload");
      setMenu(false);
      scrollTo(0, 0);
    };
  const page = PAGES.find((p) => p.id === tab)!;
  return (
    <div className="fm-studio">
      <aside className={`fm-sidebar ${menu ? "is-open" : ""}`}>
        <div className="fs-logo">
          <img src="/freshflix/icon-192.png" alt="" />
          <div>
            <b>Fresh TV</b>
            <small>MANAGEMENT STUDIO</small>
          </div>
        </div>
        <div className="fm-side-scroll">
          <nav className="fm-side-nav" aria-label="Studio menu">
            {PAGES.map((p, i) => (
              <div key={p.id} style={{ display: "contents" }}>
                {p.group && PAGES[i - 1]?.group !== p.group && (
                  <div className="fm-side-label">{p.group}</div>
                )}
                <button
                  className={tab === p.id ? "active" : ""}
                  aria-current={tab === p.id ? "page" : undefined}
                  onClick={() => go(p.id)}
                >
                  <p.icon size={19} />
                  <span>{p.name}</span>
                  {tab === p.id && <span className="fm-active-line" />}
                </button>
              </div>
            ))}
          </nav>
          <div className="fm-side-bottom">
            <button
              className="fm-side-install"
              onClick={() => void api("/api/studio/auth/logout", {}).finally(out)}
            >
              <LogOut size={17} /> Sign out
            </button>
          </div>
        </div>
      </aside>
      {menu && (
        <button
          className="fm-sidebar-scrim"
          onClick={() => setMenu(false)}
          aria-label="Close menu"
        />
      )}
      <main className="fm-workspace">
        <header className="fm-topbar">
          <button
            className="fm-mobile-menu fm-icon-button"
            onClick={() => setMenu(true)}
            aria-label="Open menu"
          >
            <Menu size={21} />
          </button>
          <span className="fm-breadcrumb">
            <strong>{page.name}</strong>
          </span>
          <div className="fm-top-right">
            <span className="fs-note">{me.name || me.email}</span>
          </div>
        </header>
        <div className="fm-content">
          {fail && (
            <div className="fm-alert">
              <div>
                <b>Could not load the Studio</b>
                <p>{fail}</p>
              </div>
              <button onClick={() => void refresh()}>Retry</button>
            </div>
          )}
          {!o ? (
            !fail && <div className="fm-loading">Opening the Studio…</div>
          ) : (
            <>
              {tab === "home" && <Home o={o} go={go} />}
              {tab === "traffic" && <TrafficPage />}
              {tab === "movies" && (
                <Movies
                  titles={titles}
                  edit={edit}
                  refresh={refresh}
                  notify={notify}
                  add={() => go("upload")}
                />
              )}
              {tab === "upload" && (
                <UploadPage
                  initial={form}
                  titles={titles}
                  vjs={vjs}
                  job={up.job}
                  startUpload={(i, t, f) => void up.start(i, t, f)}
                  refresh={refresh}
                  notify={notify}
                  back={() => go("movies")}
                  reset={() => {
                    up.clear();
                    go("movies");
                  }}
                />
              )}
              {tab === "api" && <ApiMovies me={me} notify={notify} refresh={refresh} />}
              {tab === "existing" && (
                <ExistingPage rows={rows} error={rowsErr} reload={() => void readExisting()} />
              )}
              {tab === "vjs" && <Vjs vjs={vjs} refresh={refresh} notify={notify} />}
              {tab === "team" && <Team me={me} notify={notify} />}
              {tab === "settings" && <SettingsPage notify={notify} />}
            </>
          )}
        </div>
      </main>
      <nav className="fm-tabbar" aria-label="Main pages">
        {(
          [
            ["home", "Home", LayoutDashboard],
            ["movies", "Movies", Clapperboard],
            ["upload", "Upload", CloudUpload],
            ["traffic", "Traffic", Activity],
          ] as [Tab, string, typeof Film][]
        ).map(([id, n, I]) => (
          <button
            key={id}
            className={tab === id ? "active" : ""}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => go(id)}
          >
            <I size={21} />
            <span>{n}</span>
          </button>
        ))}
        <button aria-expanded={menu} onClick={() => setMenu(true)}>
          <Menu size={21} />
          <span>Menu</span>
        </button>
      </nav>
      {up.job && !(tab === "upload" && up.job.status === "uploading") && (
        <JobBar
          job={up.job}
          onOpen={() => {
            const t = titles.find((x) => x.id === up.job!.titleId);
            if (t) edit(t);
          }}
          retry={() => {
            const j = up.job!;
            up.clear();
            void up.start(j.titleId, j.title, j.file);
          }}
          close={up.clear}
        />
      )}
      {toast && (
        <div className="fm-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
