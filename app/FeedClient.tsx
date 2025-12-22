"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type { CallRow } from "@/lib/types";
import { getPoliceCodeMeaning } from "@/lib/policeCodes";
import { CallIcon } from "@/lib/callIcons";

function getLatLng(point: any): { lat: number; lng: number } | null {
  const coords = point?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const [lng, lat] = coords;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  return { lat, lng };
}

function formatWhen(v: string | null) {
  if (!v) return null;
  // These are "floating" timestamps from Socrata (effectively SF local time).
  // Format as a friendly PST string without relying on the viewer's local timezone.
  const s = v.trim().replace(".000", "");
  const m = s.match(
    /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?/
  );
  if (!m) return s;
  const [, yyyy, mm, dd, hh, min] = m;
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthIdx = Math.max(0, Math.min(11, Number(mm) - 1));
  const hour24 = Number(hh);
  const hour12 = ((hour24 + 11) % 12) + 1;
  const ampm = hour24 >= 12 ? "PM" : "AM";
  return `${monthNames[monthIdx]} ${dd}, ${yyyy} • ${hour12}:${min} ${ampm} PST`;
}

export function FeedClient(props: { initial: CallRow[] }) {
  const [items, setItems] = useState<CallRow[]>(props.initial);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(props.initial[0]?.id ?? null);
  const [isMobile, setIsMobile] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof window === "undefined") return "light";
    return (document.documentElement.getAttribute("data-theme") as any) || "light";
  });

  // Filters (single-select per group for speed/clarity)
  const [priorityFilter, setPriorityFilter] = useState<string | null>(null);
  const [districtFilter, setDistrictFilter] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<string | null>(null);

  const discordInviteUrl = process.env.NEXT_PUBLIC_DISCORD_INVITE_URL;
  const discordTooltipText = "Join the Discord to get real-time feed updates posted by the bot.";

  // Realtime batching: buffer incoming rows and flush in chunks.
  const pendingRef = useRef<CallRow[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [autoApply, setAutoApply] = useState(true);

  const selected = useMemo(
    () => items.find((x) => x.id === selectedId) ?? null,
    [items, selectedId]
  );

  const filtersActive = !!(priorityFilter || districtFilter || typeFilter);

  const { priorityCounts, districtCounts, typeCounts, topDistricts, topTypes } = useMemo(() => {
    const pc: Record<string, number> = {};
    const dc: Record<string, number> = {};
    const tc: Record<string, number> = {};
    for (const c of items) {
      const p = c.priority_final ?? "—";
      pc[p] = (pc[p] ?? 0) + 1;
      const d = (c.police_district ?? "—").toUpperCase();
      dc[d] = (dc[d] ?? 0) + 1;
      const t = c.call_type_final_desc ?? "Unknown";
      tc[t] = (tc[t] ?? 0) + 1;
    }
    const topDistricts = Object.entries(dc)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    const topTypes = Object.entries(tc)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    return { priorityCounts: pc, districtCounts: dc, typeCounts: tc, topDistricts, topTypes };
  }, [items]);

  const districtOptions = useMemo(() => {
    return Object.entries(districtCounts).sort((a, b) => b[1] - a[1]);
  }, [districtCounts]);

  const typeOptions = useMemo(() => {
    return Object.entries(typeCounts).sort((a, b) => b[1] - a[1]);
  }, [typeCounts]);

  const visibleItems = useMemo(() => {
    return items.filter((c) => {
      if (priorityFilter && (c.priority_final ?? "—") !== priorityFilter) return false;
      if (districtFilter && (c.police_district ?? "—").toUpperCase() !== districtFilter) return false;
      if (typeFilter && (c.call_type_final_desc ?? "Unknown") !== typeFilter) return false;
      return true;
    });
  }, [items, priorityFilter, districtFilter, typeFilter]);

  function mergeDedupLatest(first: CallRow[], second: CallRow[], limit = 200): CallRow[] {
    const seen = new Set<string>();
    const out: CallRow[] = [];
    for (const r of [...first, ...second]) {
      if (!r?.id) continue;
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r);
      if (out.length >= limit) break;
    }
    return out;
  }

  function flushPending({ scrollToTop }: { scrollToTop?: boolean } = {}) {
    const pending = pendingRef.current;
    if (!pending.length) return;
    pendingRef.current = [];
    setPendingCount(0);

    setItems((prev) => {
      // Newest first
      const sorted = [...pending].sort((a, b) => {
        const av = a.call_last_updated_at ?? "";
        const bv = b.call_last_updated_at ?? "";
        if (av === bv) return (b.id ?? "").localeCompare(a.id ?? "");
        return bv.localeCompare(av);
      });
      // Latest wins: put sorted pending first, then existing items, then dedupe by id.
      return mergeDedupLatest(sorted, prev, 200);
    });

    if (scrollToTop) {
      try {
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch {}
    }
  }

  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    const channel = supabase
      .channel("calls-live")
      .on(
        "postgres_changes",
        // INSERT is the hot path for a realtime feed; UPDATEs can be very frequent.
        // We still accept UPDATEs, but we buffer them and flush in batches.
        { event: "*", schema: "public", table: "calls" },
        (payload: any) => {
          const row = payload.new as CallRow | undefined;
          if (!row?.id) return;

          // Buffer instead of setState per event (can be 100+/min).
          pendingRef.current.push(row);
          setPendingCount((c) => c + 1);
        }
      )
      .subscribe();

    // Apply buffered updates in small batches to keep UI smooth.
    const t = setInterval(() => {
      if (!pendingRef.current.length) return;
      // If user is filtering, don't auto-apply; show "New items" banner instead.
      if (filtersActive) return;
      // If user is scrolled down, don't jump the list under them.
      if (!autoApply) return;
      flushPending();
    }, 1000);

    return () => {
      clearInterval(t);
      supabase.removeChannel(channel);
    };
  }, [autoApply, filtersActive]);

  // Track whether we're "at top" to auto-apply without disrupting reading.
  useEffect(() => {
    const onScroll = () => {
      const atTop = window.scrollY < 120;
      setAutoApply(atTop);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  async function loadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const last = items[items.length - 1];
      const url = new URL("/api/calls", window.location.origin);
      url.searchParams.set("limit", "200");
      if (last?.call_last_updated_at && last?.id) {
        url.searchParams.set("cursorUpdatedAt", last.call_last_updated_at);
        url.searchParams.set("cursorId", last.id);
      }
      const res = await fetch(url.toString());
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "failed to load more");
      const more = (json.data ?? []) as CallRow[];
      setItems((prev) => mergeDedupLatest(prev, more, 1000)); // allow list to grow for paging
    } finally {
      setLoadingMore(false);
    }
  }

  const selectedLatLng = selected?.intersection_point ? getLatLng(selected.intersection_point) : null;
  const mapSrc = selectedLatLng
    ? `https://www.google.com/maps?q=${selectedLatLng.lat},${selectedLatLng.lng}&z=16&output=embed`
    : null;

  // Mobile breakpoint for swapping sidebar -> bottom sheet.
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1060px)");
    const apply = () => {
      const next = mq.matches;
      setIsMobile(next);
      if (!next) setSheetOpen(false);
    };
    apply();
    mq.addEventListener?.("change", apply);
    return () => mq.removeEventListener?.("change", apply);
  }, []);

  // Lock background scroll when sheet is open.
  useEffect(() => {
    if (!sheetOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [sheetOpen]);

  function renderSelectedPanel(opts?: { inSheet?: boolean }) {
    const inSheet = !!opts?.inSheet;
    return (
      <>
        <div className={inSheet ? "sheetHeader" : undefined} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ fontWeight: 700, marginBottom: 10 }}>Selected call</div>
          {inSheet ? (
            <button
              type="button"
              className="sheetClose"
              onClick={() => setSheetOpen(false)}
              aria-label="Close details"
              title="Close"
            >
              <span aria-hidden="true">×</span>
            </button>
          ) : null}
        </div>
        {!selected ? (
          <div className="muted">No call selected.</div>
        ) : (
          <>
            <div style={{ fontSize: 16, fontWeight: 700 }}>
              {(selected.llm_headline?.trim()
                ? selected.llm_headline
                : selected.call_type_final_desc) ?? "Unknown"}
              {selected.priority_final ? ` • Priority ${selected.priority_final}` : ""}
            </div>
            <div className="summaryText" style={{ marginTop: 8 }}>
              {selected.llm_summary?.trim()
                ? selected.llm_summary
                : selected.llm_error
                  ? "LLM summary failed (will retry on next ingest)."
                  : "Generating summary…"}
            </div>
            <div className="muted" style={{ marginTop: 6 }}>
              {selected.intersection_name ?? "Location suppressed"}
            </div>

            {(() => {
              const timeline = [
                { label: "Received", value: formatWhen(selected.received_datetime) },
                { label: "Dispatched", value: formatWhen(selected.dispatch_datetime) },
                { label: "Updated", value: formatWhen(selected.call_last_updated_at) },
                { label: "Closed", value: formatWhen(selected.close_datetime) },
              ].filter((x) => !!x.value) as Array<{ label: string; value: string }>;

              return timeline.length ? (
                <div className="timeline" aria-label="Timeline">
                  {timeline.map((t, i) => (
                    <div key={t.label} className="timelineRow">
                      <div className="timelineLeft">
                        <div className="timelineDot" />
                        {i < timeline.length - 1 ? <div className="timelineLine" /> : null}
                      </div>
                      <div>
                        <div className="timelineTitle">{t.label}</div>
                        <div className="timelineValue">{t.value}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted" style={{ marginTop: 10 }}>
                  No timeline timestamps available.
                </div>
              );
            })()}

            <div style={{ marginTop: 12 }}>
              {mapSrc ? (
                <iframe
                  title="map"
                  src={mapSrc}
                  style={{ width: "100%", height: inSheet ? 280 : 360, border: "1px solid var(--border)", borderRadius: 12 }}
                  loading="lazy"
                />
              ) : (
                <div className="muted">No map coordinates available for this call.</div>
              )}
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <div className="feedLayout">
      <section className="card feedMain">
        <div className="row" style={{ marginBottom: 10 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ fontSize: 18, fontWeight: 700 }}>SF 911 Live Feed</div>
              <span className="pill">
                Built by <a href="https://x.com/dev1yer" target="_blank" rel="noreferrer">
                  @dev1yer
                </a>
              </span>
              {discordInviteUrl ? (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <a
                    className="pill"
                    href={discordInviteUrl}
                    target="_blank"
                    rel="noreferrer"
                    title="Subscribe to the Discord"
                  >
                    <span className="pillIcon" aria-hidden="true">
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        xmlns="http://www.w3.org/2000/svg"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path d="M19.54 0H4.46A4.48 4.48 0 0 0 0 4.53v14.94A4.48 4.48 0 0 0 4.46 24h12.77l-.6-2.09 1.44 1.34 1.36 1.25L24 24V4.53A4.48 4.48 0 0 0 19.54 0ZM15.89 16.84s-.34-.4-.63-.76c1.24-.35 1.71-1.12 1.71-1.12-.39.26-.76.45-1.09.58-.47.2-.92.34-1.37.43-.92.17-1.77.12-2.5-.02-.56-.11-1.04-.26-1.45-.43-.23-.09-.48-.2-.73-.34-.03-.02-.06-.03-.09-.05-.02-.01-.03-.02-.04-.02-.18-.1-.28-.17-.28-.17s.45.75 1.65 1.1c-.29.36-.64.8-.64.8-2.12-.07-2.93-1.46-2.93-1.46 0-3.1 1.38-5.62 1.38-5.62 1.38-1.03 2.69-1 2.69-1l.1.12c-1.73.5-2.53 1.25-2.53 1.25s.21-.11.57-.27c1.04-.46 1.86-.58 2.2-.62.06-.01.11-.02.17-.02.61-.08 1.3-.1 2.02-.02.95.11 1.97.4 3 .99 0 0-.76-.72-2.4-1.22l.14-.16s1.31-.03 2.69 1c0 0 1.38 2.52 1.38 5.62 0 0-.82 1.39-2.95 1.46ZM9.6 12.81c-.55 0-1-.5-1-1.12 0-.62.44-1.12 1-1.12.56 0 1.01.5 1 1.12 0 .62-.44 1.12-1 1.12Zm4.8 0c-.55 0-1-.5-1-1.12 0-.62.44-1.12 1-1.12.56 0 1.01.5 1 1.12 0 .62-.44 1.12-1 1.12Z" />
                      </svg>
                    </span>
                    Subscribe to the Discord
                  </a>
                  <span className="tooltipWrap">
                    <button
                      type="button"
                      className="tooltipIcon"
                      aria-label={discordTooltipText}
                      title={discordTooltipText}
                    >
                      ?
                    </button>
                    <span className="tooltipBubble" role="tooltip">
                      {discordTooltipText}
                    </span>
                  </span>
                </span>
              ) : null}
            </div>
            <div className="muted" style={{ fontSize: 13, marginTop: 6, lineHeight: "18px" }}>
              Sorted by <code>call_last_updated_at</code>. Showing the latest 200; “Load more” pages older calls.
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <a className="pill" href="https://data.sfgov.org/d/gnap-fj3t" target="_blank" rel="noreferrer">
              data.sfgov.org
            </a>
            <button
              className="toggle"
              role="switch"
              aria-checked={theme === "dark"}
              aria-label="Toggle dark mode"
              title={theme === "dark" ? "Switch to light" : "Switch to dark"}
              onClick={() => {
                const next = theme === "dark" ? "light" : "dark";
                setTheme(next);
                document.documentElement.setAttribute("data-theme", next);
                try {
                  localStorage.setItem("theme", next);
                } catch {}
              }}
            >
              <span className="toggleKnob" aria-hidden="true">
                {theme === "dark" ? "☾" : "☀"}
              </span>
            </button>
          </div>
        </div>

        <div className="filterBar" aria-label="Filters">
          <div className="filterItem">
            <span className="filterLabel">Priority</span>
            <div className="selectWrap">
              <select
                className="select"
                value={priorityFilter ?? ""}
                onChange={(e) => setPriorityFilter(e.target.value || null)}
                aria-label="Filter by priority"
              >
                <option value="">All priorities ({items.length})</option>
                {["A", "B", "C", "—"].map((p) => (
                  <option key={p} value={p}>
                    {p} ({priorityCounts[p] ?? 0})
                  </option>
                ))}
              </select>
              <span className="selectChevron">▾</span>
            </div>
          </div>

          <div className="filterSpacer" aria-hidden="true" />

          <div className="filterItem">
            <span className="filterLabel">District</span>
            <div className="selectWrap">
              <select
                className="select"
                value={districtFilter ?? ""}
                onChange={(e) => setDistrictFilter(e.target.value || null)}
                aria-label="Filter by district"
              >
                <option value="">All districts ({items.length})</option>
                {districtOptions.map(([d, n]) => (
                  <option key={d} value={d}>
                    {d} ({n})
                  </option>
                ))}
              </select>
              <span className="selectChevron">▾</span>
            </div>
          </div>

          <div className="filterSpacer" aria-hidden="true" />

          <div className="filterItem">
            <span className="filterLabel">Type</span>
            <div className="selectWrap">
              <select
                className="select"
                value={typeFilter ?? ""}
                onChange={(e) => setTypeFilter(e.target.value || null)}
                aria-label="Filter by call type"
              >
                <option value="">All types ({items.length})</option>
                {typeOptions.map(([t, n]) => (
                  <option key={t} value={t}>
                    {t} ({n})
                  </option>
                ))}
              </select>
              <span className="selectChevron">▾</span>
            </div>
          </div>

          <button
            className="btn"
            onClick={() => {
              setPriorityFilter(null);
              setDistrictFilter(null);
              setTypeFilter(null);
            }}
            disabled={!filtersActive}
            style={{ height: 40, whiteSpace: "nowrap" }}
          >
            Clear
          </button>
        </div>

        {pendingCount > 0 && (!autoApply || filtersActive) ? (
          <div className="newBanner">
            <div style={{ fontSize: 13 }}>
              <b>{pendingCount}</b> new updates.
              {filtersActive ? " Filters are on—click to apply." : " You’re scrolled down—click to jump to latest."}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn" onClick={() => flushPending({ scrollToTop: !filtersActive })}>
                Show new
              </button>
              <button
                className="btn"
                onClick={() => {
                  pendingRef.current = [];
                  setPendingCount(0);
                }}
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}

        <div className="list">
          {visibleItems.map((c) => {
            const meaning = getPoliceCodeMeaning(c.call_type_final);
            return (
              <button
                key={c.id}
                className="card"
                style={{
                  textAlign: "left",
                  cursor: "pointer",
                  borderColor: c.id === selectedId ? "rgba(122,162,255,0.6)" : "var(--border)",
                }}
                onClick={() => {
                  setSelectedId(c.id);
                  if (isMobile) setSheetOpen(true);
                }}
              >
                <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <CallIcon callTypeDesc={c.call_type_final_desc} callTypeCode={c.call_type_final} />
                  <div style={{ minWidth: 0 }}>
                    <div className="callTitle">
                      {c.llm_headline?.trim()
                        ? c.llm_headline
                        : c.call_type_final_desc ?? "Unknown"}{" "}
                      <span className="muted" style={{ fontWeight: 500 }}>
                        {c.priority_final ? `• Priority ${c.priority_final}` : ""}
                      </span>
                    </div>
                    <div className="summaryText">
                      {c.llm_summary?.trim()
                        ? c.llm_summary
                        : c.llm_error
                          ? "LLM summary failed (will retry on next ingest)."
                          : "Generating summary…"}
                    </div>
                  </div>
                </div>
                <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                  {c.intersection_name ?? "Location suppressed"}{" "}
                  {c.police_district ? `• ${c.police_district}` : ""}{" "}
                  {c.analysis_neighborhood ? `• ${c.analysis_neighborhood}` : ""}
                </div>
                <div className="callMeta">
                  {c.call_type_final ? (
                    <span className="pill" title={meaning ?? undefined}>
                      Code {c.call_type_final}
                      {meaning ? ` — ${meaning}` : ""}
                    </span>
                  ) : null}
                  {c.call_last_updated_at ? <span className="pill">Updated {formatWhen(c.call_last_updated_at)}</span> : null}
                  {c.received_datetime ? <span className="pill">Received {formatWhen(c.received_datetime)}</span> : null}
                  {c.cad_number ? <span className="pill">CAD {c.cad_number}</span> : null}
                </div>
              </button>
            );
          })}
        </div>

        <div style={{ marginTop: 12 }}>
          <button className="btn" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        </div>
      </section>

      <aside className="card feedSidebar">
        {renderSelectedPanel()}
      </aside>

      {sheetOpen && isMobile ? (
        <div
          className="sheetOverlay"
          role="presentation"
          onClick={() => setSheetOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setSheetOpen(false);
          }}
        >
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Call details"
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            {renderSelectedPanel({ inSheet: true })}
          </div>
        </div>
      ) : null}
    </div>
  );
}


