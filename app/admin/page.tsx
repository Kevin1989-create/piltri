"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { NavBar } from "@/components/ui/NavBar";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";
import { setNoTrack } from "@/lib/analytics";
import type { DatasetManifest } from "@/lib/dataset/schema";
import { getCityExploreData } from "@/lib/dataset/cities";
import { placePhoto, type PhotoTuple } from "@/lib/placePhoto";

/** Back-office console (2026-12-09, owner: "track analytics, and overall
 *  architecture of the platform, flows, status, revenues"). Password-gated
 *  via ADMIN_PASSWORD (functions/api/admin, lib/cloudflare/functions.ts).
 *  Visits: our own anonymous events (functions/api/track.ts,
 *  supabase/analytics.sql). Status: the public GitHub Actions API and the
 *  dataset manifest. Nothing here costs anything to run. */

const REPO = "Kevin1989-create/piltri";

interface Status {
  dataset: DatasetManifest | null;
  error?: string;
}
type Row = { key: string | null; n: number; visitors?: number };
interface Analytics {
  error?: string;
  days: number;
  totals: { visitors: number; views: number; cities: number; searches: number; swipes: number; saves: number; signIns: number };
  previous: { visitors: number; views: number; saves: number };
  daily: { day: string; visitors: number; views: number }[];
  pages: Row[];
  places: Row[];
  saved: Row[];
  countries: Row[];
  devices: Row[];
  referrers: Row[];
  swipes: Row[];
  funnel: { visited: number; searched: number; openedPlace: number; swiped: number; saved: number; signedIn: number };
  accounts: { total: number; new: number; savedItems: number };
}
interface Run {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  updated_at: string;
  head_sha: string;
  html_url: string;
  display_title: string;
}

const TABS = ["Overview", "Suggestions", "Audience", "Flows", "Status", "Architecture", "Revenue"] as const;
type Tab = (typeof TABS)[number];

export default function AdminPage() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [tab, setTab] = useState<Tab>("Overview");
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<Analytics | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);

  async function loadStatus() {
    const res = await fetch("/api/admin/status").catch(() => null);
    if (!res || res.status === 401 || res.status === 404) {
      setAuthed(false);
      return;
    }
    setAuthed(true);
    setNoTrack(true);
    setStatus(await res.json());
  }

  const loadStats = useCallback(async (d: number) => {
    setStatsError(null);
    try {
      const res = await fetch(`/api/admin/analytics?days=${d}`);
      const body = await res.json();
      if (body.error) {
        setStatsError(body.error);
        setStats(null);
      } else setStats(body);
    } catch (e) {
      setStatsError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, []);
  useEffect(() => {
    if (authed) void loadStats(days);
  }, [authed, days, loadStats]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setLoginError(body.error ?? "Login failed.");
      return;
    }
    setPassword("");
    await loadStatus();
  }

  return (
    <main className="min-h-dvh flex flex-col bg-surface-muted">
      <NavBar border={false} />

      <div className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
          <div>
            <h1 className="font-serif text-2xl sm:text-3xl text-ink-900">Back office</h1>
            <p className="text-sm text-ink-500">Visits, flows, platform status and money - one place.</p>
          </div>
          {authed && (
            <div className="flex items-center gap-2">
              <select
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="h-9 rounded-pill border border-surface-border bg-surface px-3 text-sm text-ink-700"
                aria-label="Period"
              >
                <option value={1}>Today</option>
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
                <option value={365}>Last 12 months</option>
              </select>
              <Link href="/admin/resources">
                <Button variant="secondary" className="h-9 text-sm">
                  Resources links
                </Button>
              </Link>
            </div>
          )}
        </div>

        {authed === null && <p className="text-sm text-ink-500">Loading…</p>}

        {authed === false && (
          <Card className="p-6 max-w-sm">
            <form onSubmit={handleLogin} className="flex flex-col gap-3">
              <label className="text-sm text-ink-700">
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  className="mt-1 w-full rounded-pill border border-surface-border bg-surface px-4 py-2 text-sm text-ink-900 focus:outline-none focus:border-piltri-amber"
                />
              </label>
              {loginError && <p className="text-xs text-score-weak">{loginError}</p>}
              <Button type="submit" className="w-full">
                Sign in
              </Button>
            </form>
          </Card>
        )}

        {authed === true && (
          <>
            <nav className="-mx-4 px-4 sm:mx-0 sm:px-0 mb-5 flex gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] border-b border-surface-border" aria-label="Sections">
              {TABS.map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={cn(
                    "shrink-0 px-3.5 py-2.5 text-sm -mb-px border-b-2 transition-colors",
                    tab === t ? "border-piltri-amber text-ink-900 font-semibold" : "border-transparent text-ink-500 hover:text-ink-900"
                  )}
                >
                  {t}
                </button>
              ))}
            </nav>

            {(tab === "Overview" || tab === "Audience" || tab === "Flows") && statsError && <SetupNotice error={statsError} />}
            {tab === "Overview" && <Overview stats={stats} dataset={status?.dataset ?? null} />}
            {tab === "Audience" && stats && <Audience stats={stats} />}
            {tab === "Flows" && <Flows stats={stats} />}
            {tab === "Status" && <StatusTab dataset={status?.dataset ?? null} datasetError={status?.error} statsOk={!!stats} />}
            {tab === "Suggestions" && <SuggestionsTab />}
            {tab === "Architecture" && <Architecture />}
            {tab === "Revenue" && <Revenue stats={stats} />}
          </>
        )}
      </div>
    </main>
  );
}

// ---- Pieces -----------------------------------------------------------------

const fmt = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("en-GB"));

function SetupNotice({ error }: { error: string }) {
  return (
    <Card className="p-4 mb-4 border-piltri-amber/40 bg-piltri-amber-tint text-sm text-ink-700">
      {error === "setup" ? (
        <>
          <p className="font-semibold text-ink-900">Visit tracking isn&apos;t set up yet.</p>
          <p className="mt-1">
            One step, once: in the Supabase dashboard open SQL Editor → New query, paste the contents of <code>supabase/analytics.sql</code>{" "}
            and press Run. Figures appear here from the first visit after that.
          </p>
        </>
      ) : (
        <p>Couldn&apos;t load the visit figures: {error}</p>
      )}
    </Card>
  );
}

function Kpi({ label, value, prev, hint }: { label: string; value: number | null | undefined; prev?: number; hint?: string }) {
  const change = value != null && prev ? Math.round(((value - prev) / prev) * 100) : null;
  return (
    <Card className="p-4">
      <p className="text-[11px] uppercase tracking-wide text-ink-500">{label}</p>
      <p className="mt-1 font-serif text-2xl text-ink-900 tabular-nums">{fmt(value)}</p>
      <p className="mt-0.5 text-xs text-ink-500 min-h-[1rem]">
        {change != null ? (
          <span className={change >= 0 ? "text-score-strong" : "text-score-weak"}>
            {change >= 0 ? "▲" : "▼"} {Math.abs(change)}% vs previous period
          </span>
        ) : (
          hint
        )}
      </p>
    </Card>
  );
}

function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("p-4 sm:p-5", className)}>
      <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-500 mb-3">{title}</h2>
      {children}
    </Card>
  );
}

/** Daily visitors as bars, page views as a faint bar behind. */
function DailyChart({ daily }: { daily: Analytics["daily"] }) {
  const max = Math.max(1, ...daily.map((d) => d.views));
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover != null ? daily[hover] : daily[daily.length - 1];
  return (
    <div>
      <p className="text-sm text-ink-700 mb-2 tabular-nums">
        {shown && (
          <>
            <span className="font-semibold text-ink-900">{new Date(shown.day).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span> ·{" "}
            {fmt(shown.visitors)} visitors · {fmt(shown.views)} page views
          </>
        )}
      </p>
      <div className="flex items-end gap-[2px] h-40" onMouseLeave={() => setHover(null)}>
        {daily.map((d, i) => (
          <div key={d.day} className="relative flex-1 h-full flex items-end" onMouseEnter={() => setHover(i)}>
            <div className="absolute bottom-0 inset-x-0 rounded-t-sm bg-piltri-amber/20" style={{ height: `${(d.views / max) * 100}%` }} />
            <div
              className={cn("relative w-full rounded-t-sm", hover === i ? "bg-piltri-amber-dark" : "bg-piltri-amber")}
              style={{ height: `${(d.visitors / max) * 100}%`, minHeight: d.visitors ? 2 : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-4 text-[11px] text-ink-500">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-piltri-amber" /> Visitors
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-piltri-amber/20" /> Page views
        </span>
      </div>
    </div>
  );
}

/** A ranked list with a bar for each share. */
function Ranked({ rows, label = (k) => k ?? "–", empty = "Nothing yet." }: { rows: Row[]; label?: (k: string | null) => React.ReactNode; empty?: string }) {
  if (!rows.length) return <p className="text-sm text-ink-500">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.n));
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={String(r.key)} className="relative text-sm">
          <div className="absolute inset-y-0 left-0 rounded bg-piltri-amber-tint" style={{ width: `${(r.n / max) * 100}%` }} />
          <div className="relative flex justify-between gap-3 px-2 py-1">
            <span className="truncate text-ink-900">{label(r.key)}</span>
            <span className="tabular-nums text-ink-700">{fmt(r.n)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

const placeName = (id: string | null) => {
  if (!id) return "–";
  const m = id.match(/^(.*)-([a-z]{2})$/);
  const name = (m ? m[1] : id)
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  return (
    <Link href={`/city?id=${id}`} className="hover:underline">
      {name}
      {m && <span className="ml-1.5 text-[11px] uppercase text-ink-500">{m[2]}</span>}
    </Link>
  );
};
const PAGE_NAMES: Record<string, string> = {
  "/": "Home",
  "/city": "Place pages",
  "/search": "Advanced search",
  "/swipe": "Swipe away",
  "/leaderboards": "Leaderboards",
  "/saved": "Saved",
  "/compare": "Compare",
  "/report": "Reports",
  "/country": "Country pages",
  "/sources": "Data & sources",
};
const regionName = (() => {
  try {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    return (cc: string | null) => (cc && cc !== "??" ? names.of(cc.toUpperCase()) ?? cc : "Unknown");
  } catch {
    return (cc: string | null) => cc ?? "Unknown";
  }
})();

function Stat({ label, value, text }: { label: string; value?: number | null; text?: string }) {
  return (
    <div>
      <dt className="text-[11px] text-ink-500">{label}</dt>
      <dd className="font-semibold text-ink-900 tabular-nums break-all">{text ?? fmt(value)}</dd>
    </div>
  );
}

// ---- Tabs -------------------------------------------------------------------

function Overview({ stats, dataset }: { stats: Analytics | null; dataset: DatasetManifest | null }) {
  const t = stats?.totals;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Visitors" value={t?.visitors} prev={stats?.previous.visitors} hint="Counted once a day" />
        <Kpi label="Page views" value={t?.views} prev={stats?.previous.views} />
        <Kpi label="Places saved" value={t?.saves} prev={stats?.previous.saves} />
        <Kpi label="Accounts" value={stats?.accounts.total} hint={stats ? `${fmt(stats.accounts.new)} new in the period` : undefined} />
      </div>
      {stats && (
        <Section title="Visitors per day">
          <DailyChart daily={stats.daily} />
        </Section>
      )}
      <div className="grid md:grid-cols-3 gap-4">
        <Section title="Engagement">
          <dl className="grid grid-cols-2 gap-y-3 gap-x-2 text-sm">
            <Stat label="Place pages opened" value={t?.cities} />
            <Stat label="Searches" value={t?.searches} />
            <Stat label="Swipes" value={t?.swipes} />
            <Stat label="Sign-in links sent" value={t?.signIns} />
            <Stat label="Views per visitor" text={t && t.visitors ? (t.views / t.visitors).toFixed(1) : "–"} />
            <Stat label="Saved in accounts" value={stats?.accounts.savedItems} />
          </dl>
        </Section>
        <Section title="Most viewed places" className="md:col-span-2">
          <Ranked rows={stats?.places.slice(0, 8) ?? []} label={placeName} />
        </Section>
      </div>
      <Section title="Data served">
        {dataset ? (
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 gap-x-2 text-sm">
            <Stat label="Towns & cities" value={dataset.cityCount} />
            <Stat label="Countries" value={dataset.countryCount} />
            <Stat label="Dataset built" text={new Date(dataset.generatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} />
            <Stat label="Version" text={dataset.version} />
          </dl>
        ) : (
          <p className="text-sm text-ink-500">Dataset unavailable.</p>
        )}
      </Section>
    </div>
  );
}

function Audience({ stats }: { stats: Analytics }) {
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <Section title="Countries (visitors)">
        <Ranked rows={stats.countries} label={(k) => regionName(k)} />
      </Section>
      <Section title="Devices (visitors)">
        <Ranked rows={stats.devices} label={(k) => (k ? k.charAt(0).toUpperCase() + k.slice(1) : "–")} />
      </Section>
      <Section title="Where they came from">
        <Ranked rows={stats.referrers} empty="Only direct visits so far." />
      </Section>
      <Section title="Pages">
        <Ranked rows={stats.pages} label={(k) => (k ? PAGE_NAMES[k] ?? k : "–")} />
      </Section>
    </div>
  );
}

function Flows({ stats }: { stats: Analytics | null }) {
  const f = stats?.funnel;
  const steps = f
    ? [
        { label: "Visited", n: f.visited },
        { label: "Searched for a place", n: f.searched },
        { label: "Opened a place page", n: f.openedPlace },
        { label: "Swiped", n: f.swiped },
        { label: "Saved a place", n: f.saved },
        { label: "Asked for a sign-in link", n: f.signedIn },
      ]
    : [];
  const swipes = Object.fromEntries((stats?.swipes ?? []).map((r) => [r.key ?? "", r.n]));
  const totalSwipes = Object.values(swipes).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-4">
      {f && (
        <Section title="The visitor journey (unique visitors)">
          <ol className="space-y-2">
            {steps.map((s, i) => {
              const pct = f.visited ? (s.n / f.visited) * 100 : 0;
              return (
                <li key={s.label} className="grid grid-cols-[1rem_minmax(0,9rem)_1fr_auto] sm:grid-cols-[1.25rem_minmax(0,12rem)_1fr_auto] items-center gap-2 sm:gap-3 text-sm">
                  <span className="text-ink-300 tabular-nums">{i + 1}</span>
                  <span className="text-ink-900 truncate">{s.label}</span>
                  <div className="h-6 rounded bg-surface-muted overflow-hidden">
                    <div className="h-full rounded bg-piltri-amber" style={{ width: `${Math.max(pct, s.n ? 1 : 0)}%` }} />
                  </div>
                  <span className="tabular-nums text-ink-700 text-right">
                    {fmt(s.n)} <span className="text-ink-500">({pct.toFixed(0)}%)</span>
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs text-ink-500">Steps aren&apos;t strictly in order: a visitor who swiped but never searched still counts as swiped.</p>
        </Section>
      )}
      {stats && (
        <div className="grid md:grid-cols-2 gap-4">
          <Section title="Swipe away">
            {totalSwipes ? (
              <dl className="grid grid-cols-3 gap-3 text-sm">
                <Stat label="Liked" text={`${fmt(swipes.like ?? 0)} (${Math.round(((swipes.like ?? 0) / totalSwipes) * 100)}%)`} />
                <Stat label="Passed" text={fmt(swipes.pass ?? 0)} />
                <Stat label="Saved" text={fmt(swipes.save ?? 0)} />
              </dl>
            ) : (
              <p className="text-sm text-ink-500">No swipes yet.</p>
            )}
          </Section>
          <Section title="Most saved places">
            <Ranked rows={stats.saved} label={placeName} />
          </Section>
        </div>
      )}
      <Section title="How the site flows">
        <FlowMap />
      </Section>
    </div>
  );
}

/** The site's main paths, as boxes and arrows. */
function FlowMap() {
  const paths = [
    [
      ["Home", "search box"],
      ["Search", "Photon place names"],
      ["Place page", "scores, map, data"],
      ["Save", "browser, then account"],
    ],
    [
      ["Home", "carousel"],
      ["Swipe away", "3 questions, then cards"],
      ["Matches", "liked and saved"],
      ["Place page", "full details"],
    ],
    [
      ["Home", "carousel"],
      ["Leaderboards", "best by theme"],
      ["Place page", "or compare"],
      ["Report", "printable"],
    ],
  ];
  return (
    <div className="space-y-3">
      {paths.map((row, i) => (
        <div key={i} className="grid md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] items-stretch">
          {row.map(([t, s], j) => (
            <div key={j} className="contents">
              {j > 0 && <div className="flex items-center justify-center text-ink-300 py-0.5 md:py-0 md:px-1.5">→</div>}
              <div className="rounded-lg border border-surface-border bg-surface px-3 py-2 text-center">
                <p className="text-sm font-semibold text-ink-900">{t}</p>
                <p className="text-[11px] text-ink-500">{s}</p>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function StatusTab({ dataset, datasetError, statsOk }: { dataset: DatasetManifest | null; datasetError?: string; statsOk: boolean }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [checks, setChecks] = useState<{ site: boolean | null; data: boolean | null }>({ site: null, data: null });

  useEffect(() => {
    fetch(`https://api.github.com/repos/${REPO}/actions/runs?per_page=15`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`GitHub answered ${r.status}`))))
      .then((b) => setRuns(b.workflow_runs))
      .catch((e) => setRunsError(e.message));
    const ping = (url: string) =>
      fetch(url, { cache: "no-store" })
        .then((r) => r.ok)
        .catch(() => false);
    const dataUrl = process.env.NEXT_PUBLIC_DATA_URL || "https://piltri-data.pages.dev";
    void Promise.all([ping("/"), ping(dataUrl)]).then(([site, data]) => setChecks({ site, data }));
  }, []);

  const latest = (name: string) => runs?.find((r) => r.name === name);
  const services: { name: string; detail: string; ok: boolean | null }[] = [
    { name: "Website", detail: "www.piltri.me - Cloudflare Pages", ok: checks.site },
    { name: "Data host", detail: "piltri-data.pages.dev - the dataset files", ok: checks.data },
    { name: "Database", detail: statsOk ? "Supabase - accounts, saved places, visits" : "Supabase - visits not set up yet", ok: statsOk ? true : null },
    { name: "Last deploy", detail: describe(latest("Deploy site")), ok: runOk(latest("Deploy site")) },
    { name: "Last data refresh", detail: describe(latest("Refresh dataset")), ok: runOk(latest("Refresh dataset")) },
    {
      name: "Dataset",
      detail: dataset ? `${dataset.version} · ${dataset.cityCount.toLocaleString("en-GB")} places · built ${ago(dataset.generatedAt)}` : datasetError ?? "unavailable",
      ok: dataset ? Date.now() - new Date(dataset.generatedAt).getTime() < 45 * 864e5 : false,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {services.map((s) => (
          <Card key={s.name} className="p-4 flex gap-3">
            <Dot ok={s.ok} />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink-900">{s.name}</p>
              <p className="text-xs text-ink-500 break-words">{s.detail}</p>
            </div>
          </Card>
        ))}
      </div>
      <Section title="Recent workflow runs (GitHub Actions)">
        {runsError && <p className="text-sm text-score-weak">{runsError}</p>}
        {!runs && !runsError && <p className="text-sm text-ink-500">Loading…</p>}
        {runs && (
          <div className="overflow-x-auto -mx-4 sm:mx-0">
            <table className="w-full text-sm min-w-[560px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-ink-500">
                  <th className="py-1.5 pl-4 sm:pl-0 font-normal">Workflow</th>
                  <th className="py-1.5 font-normal">Result</th>
                  <th className="py-1.5 font-normal">Commit</th>
                  <th className="py-1.5 font-normal">Started</th>
                  <th className="py-1.5 pr-4 sm:pr-0 font-normal text-right">Took</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-t border-surface-border">
                    <td className="py-2 pl-4 sm:pl-0">
                      <a href={r.html_url} target="_blank" rel="noreferrer" className="text-ink-900 hover:underline">
                        {r.name}
                      </a>
                      <p className="text-[11px] text-ink-500 truncate max-w-[16rem]">{r.display_title}</p>
                    </td>
                    <td className="py-2">
                      <span className="inline-flex items-center gap-1.5">
                        <Dot ok={runOk(r)} small />
                        {r.status === "completed" ? r.conclusion : r.status.replace("_", " ")}
                      </span>
                    </td>
                    <td className="py-2 font-mono text-xs text-ink-700">{r.head_sha.slice(0, 7)}</td>
                    <td className="py-2 text-ink-700">{ago(r.created_at)}</td>
                    <td className="py-2 pr-4 sm:pr-0 text-right tabular-nums text-ink-700">
                      {r.status === "completed" ? `${Math.max(1, Math.round((+new Date(r.updated_at) - +new Date(r.created_at)) / 60000))} min` : "…"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      {dataset && (
        <Section title="Data sources in this dataset">
          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-xs text-ink-500">
            {Object.entries(dataset.sources).map(([key, value]) => (
              <div key={key}>
                <dt className="inline font-medium text-ink-700 capitalize">{key}: </dt>
                <dd className="inline">{String(value)}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
    </div>
  );
}

const runOk = (r?: Run) => (!r || r.status !== "completed" ? null : r.conclusion === "success");
const describe = (r?: Run) => (!r ? "–" : `${r.status === "completed" ? r.conclusion : r.status.replace("_", " ")} · ${ago(r.created_at)} · ${r.head_sha.slice(0, 7)}`);
function ago(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
}
function Dot({ ok, small }: { ok: boolean | null; small?: boolean }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full",
        small ? "w-2 h-2" : "mt-1 w-2.5 h-2.5",
        ok === true ? "bg-score-strong" : ok === false ? "bg-score-weak" : "bg-score-moderate"
      )}
    />
  );
}

function ArchNode({ title, lines, tone = "plain" }: { title: string; lines: string[]; tone?: "plain" | "brand" | "store" }) {
  return (
    <div
      className={cn(
        "rounded-lg border p-3 text-sm h-full",
        tone === "brand" ? "border-piltri-amber bg-piltri-amber-tint" : tone === "store" ? "border-ink-300 bg-surface-muted" : "border-surface-border bg-surface"
      )}
    >
      <p className="font-semibold text-ink-900">{title}</p>
      <ul className="mt-1 space-y-0.5 text-xs text-ink-500">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  );
}
const ArchStep = ({ label }: { label: string }) => (
  <div className="flex items-center justify-center gap-2 py-2.5 text-[11px] text-ink-500">
    <span className="text-ink-300">↓</span>
    {label}
  </div>
);

function Architecture() {
  return (
    <div className="space-y-4">
      <Section title="How Piltri is built">
        <div className="grid md:grid-cols-3 gap-3">
          <ArchNode title="Open data sources" lines={["World Bank, OECD, Eurostat, national statistics", "Overture Maps, GeoNames, WorldClim, NASA", "WRI Aqueduct, UCDP, ND-GAIN, Wikipedia tax rates"]} />
          <ArchNode title="Pipeline" lines={["GitHub Actions: “Refresh dataset”", "pipeline/*.ts, DuckDB on Overture", "Scores every town, writes static files"]} />
          <ArchNode title="Data host" tone="store" lines={["piltri-data.pages.dev (Cloudflare Pages)", "~150k places in chunks, tiles, search index", "Read by the site at build and in the browser"]} />
        </div>
        <ArchStep label="each push to main, and after each refresh: “Deploy site”" />
        <div className="grid md:grid-cols-3 gap-3">
          <ArchNode title="Website" tone="brand" lines={["www.piltri.me - Next.js static export", "Cloudflare Pages", "Home, search, place pages, swipe, leaderboards"]} />
          <ArchNode title="Pages Functions (/api)" lines={["/api/track - anonymous visits", "/api/admin/* - this console", "/api/account/delete, /api/explore/resource-links"]} />
          <ArchNode title="Supabase" tone="store" lines={["Accounts (email sign-in links)", "saved_items - saved places and spots", "events - visits for this console"]} />
        </div>
        <ArchStep label="live, from the visitor's browser" />
        <div className="grid md:grid-cols-3 gap-3">
          <ArchNode title="Routing" lines={["Road distances on the place map"]} />
          <ArchNode title="Photon (Komoot)" lines={["Place-name search suggestions"]} />
          <ArchNode title="Wikimedia" lines={["Place photos and galleries"]} />
        </div>
      </Section>
      <Section title="Running costs">
        <table className="w-full text-sm">
          <tbody>
            {[
              ["Cloudflare Pages - site and data", "Free plan", "£0"],
              ["Supabase - accounts and visits", "Free plan (500 MB database)", "£0"],
              ["GitHub Actions - refresh and deploy", "Free minutes", "£0"],
              ["Domain - piltri.me", "Yearly renewal", "registrar"],
            ].map(([what, plan, cost]) => (
              <tr key={what} className="border-t border-surface-border first:border-0">
                <td className="py-2 pr-2 text-ink-900">{what}</td>
                <td className="py-2 pr-2 text-ink-500">{plan}</td>
                <td className="py-2 text-right tabular-nums text-ink-900">{cost}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
}

function Revenue({ stats }: { stats: Analytics | null }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="Revenue (period)" value={0} hint="No revenue source connected" />
        <Kpi label="Running costs / month" value={0} hint="All on free plans" />
        <Kpi label="Accounts" value={stats?.accounts.total} hint="People who signed up" />
        <Kpi label="Visitors (period)" value={stats?.totals.visitors} hint="Audience" />
      </div>
      <Section title="Revenue sources">
        <p className="text-sm text-ink-700">
          Piltri doesn&apos;t earn anything yet - there&apos;s no payment, advertising or affiliate link on the site. When one is added, its figures
          belong here:
        </p>
        <ul className="mt-3 grid sm:grid-cols-3 gap-3 text-sm">
          {[
            ["Premium reports", "One-off payments (e.g. Stripe Checkout) - read from the payment provider."],
            ["Affiliate links", "Moving, rentals, insurance - read from each partner's reports."],
            ["Sponsored places", "Tourism boards - invoiced, entered by hand."],
          ].map(([t, d]) => (
            <li key={t} className="rounded-lg border border-dashed border-surface-border p-3">
              <p className="font-semibold text-ink-900">{t}</p>
              <p className="mt-1 text-xs text-ink-500">{d}</p>
              <p className="mt-2 text-xs text-ink-300">Not connected</p>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

// ---- Suggestions ------------------------------------------------------------

interface Suggestion {
  id: number;
  at: string;
  kind: "photo" | "data";
  place: string;
  place_name: string | null;
  field: string | null;
  current_value: string | null;
  proposed: string | null;
  photo: PhotoTuple | null;
  note: string | null;
  source: string | null;
  name: string | null;
  email: string | null;
  status: "pending" | "approved" | "rejected";
}

/** Visitors' suggestions (2026-12-09, owner): a better photo or a corrected
 *  figure for a place. Approving one makes it the place's from then on
 *  (functions/api/admin/suggestions.ts); with an email given, a ready
 *  message to tell them opens in the admin's own mail app. */
function SuggestionsTab() {
  const [status, setStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [items, setItems] = useState<Suggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [decided, setDecided] = useState<Record<number, "approved" | "rejected">>({});

  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    try {
      const body = await (await fetch(`/api/admin/suggestions?status=${status}`)).json();
      if (body.error) setError(body.error);
      else setItems(body.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [status]);
  useEffect(() => {
    void load();
  }, [load]);

  async function decide(s: Suggestion, action: "approve" | "reject", value?: string) {
    const res = await fetch("/api/admin/suggestions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: s.id, action, value }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) {
      alert(body.error ?? "It didn't work.");
      return;
    }
    setDecided((d) => ({ ...d, [s.id]: action === "approve" ? "approved" : "rejected" }));
  }

  return (
    <div className="space-y-4">
      {error === "setup" ? (
        <Card className="p-4 border-piltri-amber/40 bg-piltri-amber-tint text-sm text-ink-700">
          <p className="font-semibold text-ink-900">Suggestions aren&apos;t set up yet.</p>
          <p className="mt-1">
            One step, once: in Supabase open SQL Editor → New query, paste <code>supabase/suggestions.sql</code> and press Run.
          </p>
        </Card>
      ) : error ? (
        <p className="text-sm text-score-weak">{error}</p>
      ) : null}
      <div className="flex gap-1.5">
        {(["pending", "approved", "rejected"] as const).map((k) => (
          <button
            key={k}
            onClick={() => setStatus(k)}
            className={cn("rounded-full px-3.5 py-1.5 text-sm capitalize", status === k ? "bg-ink-900 text-white" : "bg-surface text-ink-700 ring-1 ring-surface-border hover:ring-ink-300")}
          >
            {k}
          </button>
        ))}
      </div>
      {items && items.length === 0 && <p className="text-sm text-ink-500">Nothing {status} right now.</p>}
      {items?.map((s) => (
        <SuggestionCard key={s.id} s={s} decided={decided[s.id]} onDecide={(a, v) => decide(s, a, v)} />
      ))}
    </div>
  );
}

function SuggestionCard({ s, decided, onDecide }: { s: Suggestion; decided?: "approved" | "rejected"; onDecide: (a: "approve" | "reject", value?: string) => void }) {
  const [value, setValue] = useState(s.proposed ?? "");
  const [now, setNow] = useState<PhotoTuple | null | undefined>(undefined);
  const cc = s.place.match(/-([a-z]{2})$/)?.[1];
  useEffect(() => {
    if (s.kind !== "photo" || !cc) return;
    getCityExploreData(cc.toUpperCase(), s.place)
      .then((d) => setNow(d?.photo ?? null))
      .catch(() => setNow(null));
  }, [s, cc]);
  const proposed = placePhoto(s.photo);
  const current = placePhoto(now ?? null);
  const status = decided ?? s.status;
  const place = s.place_name ?? s.place;
  const what = s.kind === "photo" ? `your photo suggestion for ${place}` : `your correction to "${s.field}" for ${place}`;
  const mail =
    s.email && status !== "pending"
      ? `mailto:${s.email}?subject=${encodeURIComponent(`Piltri - ${what}`)}&body=${encodeURIComponent(
          status === "approved"
            ? `Hello${s.name ? " " + s.name : ""},\n\nThank you for ${what}. We've checked it and it's now live on Piltri: https://www.piltri.me/city?id=${s.place}\n\nThanks for helping make Piltri better.\n`
            : `Hello${s.name ? " " + s.name : ""},\n\nThank you for ${what}. We looked at it carefully, but decided to keep what we have for now.\n\nThanks for taking the time - please keep the suggestions coming.\n`
        )}`
      : null;
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm">
          <span className="rounded-full bg-piltri-amber-tint px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-piltri-amber-dark">{s.kind === "photo" ? "Photo" : s.field}</span>{" "}
          <Link href={`/city?id=${s.place}`} target="_blank" className="font-semibold text-ink-900 hover:underline">
            {place}
          </Link>
        </p>
        <p className="text-xs text-ink-500">
          {s.name ?? "Anonymous"}
          {s.email && <> · {s.email}</>} · {ago(s.at)}
        </p>
      </div>
      {s.kind === "photo" ? (
        <div className="mt-3 grid grid-cols-2 gap-3">
          {[
            ["Today", current],
            ["Suggested", proposed],
          ].map(([label, p]) => (
            <figure key={label as string}>
              <figcaption className="mb-1 text-[11px] uppercase tracking-wide text-ink-500">{label as string}</figcaption>
              {p ? (
                <a href={(p as NonNullable<typeof proposed>).page} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- Wikimedia's own thumbnails */}
                  <img src={(p as NonNullable<typeof proposed>).src(500)} alt="" referrerPolicy="no-referrer" className="aspect-[4/3] w-full rounded-lg object-cover" />
                </a>
              ) : (
                <div className="grid aspect-[4/3] place-items-center rounded-lg bg-surface-muted text-xs text-ink-500">{now === undefined && label === "Today" ? "…" : "None"}</div>
              )}
              {p && (
                <p className="mt-1 truncate text-[11px] text-ink-500">
                  {(p as NonNullable<typeof proposed>).author} · {(p as NonNullable<typeof proposed>).licence} · {(p as NonNullable<typeof proposed>).width}px
                </p>
              )}
            </figure>
          ))}
        </div>
      ) : (
        <div className="mt-3 grid gap-1 text-sm">
          <p>
            <span className="text-ink-500">Shows today:</span> {s.current_value ?? "–"}
          </p>
          <p>
            <span className="text-ink-500">Should be:</span> <span className="font-semibold">{s.proposed ?? "–"}</span>
          </p>
          {s.note && (
            <p>
              <span className="text-ink-500">Why:</span> {s.note}
            </p>
          )}
          {s.source && (
            <p className="truncate">
              <span className="text-ink-500">Source:</span>{" "}
              <a href={s.source} target="_blank" rel="noreferrer nofollow" className="underline">
                {s.source}
              </a>
            </p>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-surface-border pt-3">
        {status === "pending" ? (
          <>
            {s.kind === "data" && (
              <input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="What the page will show"
                className="h-9 min-w-0 flex-1 rounded-pill border border-surface-border bg-surface px-3 text-sm"
              />
            )}
            <Button className="h-9 text-sm" onClick={() => onDecide("approve", s.kind === "data" ? value : undefined)}>
              Approve
            </Button>
            <Button variant="secondary" className="h-9 text-sm" onClick={() => onDecide("reject")}>
              Reject
            </Button>
          </>
        ) : (
          <>
            <span className={cn("text-sm font-medium capitalize", status === "approved" ? "text-score-strong" : "text-score-weak")}>{status}</span>
            {mail && (
              <a href={mail} className="ml-auto rounded-full bg-ink-900 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-ink-700">
                Email them
              </a>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
