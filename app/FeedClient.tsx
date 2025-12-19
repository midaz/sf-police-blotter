"use client";

import { useEffect, useMemo, useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type { CallRow } from "@/lib/types";
import { getPoliceCodeMeaning } from "@/lib/policeCodes";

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

  const selected = useMemo(
    () => items.find((x) => x.id === selectedId) ?? null,
    [items, selectedId]
  );

  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    const channel = supabase
      .channel("calls-live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "calls" },
        (payload: any) => {
          const row = payload.new as CallRow | undefined;
          if (!row?.id) return;

          setItems((prev) => {
            const existingIdx = prev.findIndex((x) => x.id === row.id);
            const next = [...prev];
            if (existingIdx >= 0) next.splice(existingIdx, 1);
            next.unshift(row);
            return next.slice(0, 200);
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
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
      setItems((prev) => [...prev, ...more]);
    } finally {
      setLoadingMore(false);
    }
  }

  const selectedLatLng = selected?.intersection_point ? getLatLng(selected.intersection_point) : null;
  const mapSrc = selectedLatLng
    ? `https://www.google.com/maps?q=${selectedLatLng.lat},${selectedLatLng.lng}&z=16&output=embed`
    : null;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: 12 }}>
      <section className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>SF 911 Live Feed</div>
            <div className="muted" style={{ fontSize: 13 }}>
              Sorted by <code>call_last_updated_at</code>. Showing the latest 200; “Load more” pages older calls.
            </div>
          </div>
          <a className="pill" href="https://data.sfgov.org/" target="_blank" rel="noreferrer">
            data.sfgov.org
          </a>
        </div>

        <div className="list">
          {items.map((c) => {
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
                onClick={() => setSelectedId(c.id)}
              >
                <div className="callTitle">
                  {c.llm_headline?.trim()
                    ? c.llm_headline
                    : c.call_type_final_desc ?? "Unknown"}{" "}
                  <span className="muted" style={{ fontWeight: 500 }}>
                    {c.priority_final ? `• Priority ${c.priority_final}` : ""}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                  {c.llm_summary?.trim()
                    ? c.llm_summary
                    : c.llm_error
                      ? "LLM summary failed (will retry on next ingest)."
                      : "Generating summary…"}
                </div>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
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

      <aside className="card" style={{ position: "sticky", top: 12, alignSelf: "start" }}>
        <div style={{ fontWeight: 700, marginBottom: 10 }}>Selected call</div>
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
            <div className="muted" style={{ marginTop: 8 }}>
              {selected.llm_summary?.trim()
                ? selected.llm_summary
                : selected.llm_error
                  ? "LLM summary failed (will retry on next ingest)."
                  : "Generating summary…"}
            </div>
            <div className="muted" style={{ marginTop: 6 }}>
              {selected.intersection_name ?? "Location suppressed"}
            </div>
            <div className="callMeta" style={{ marginTop: 10 }}>
              {selected.call_last_updated_at ? (
                <span className="pill">Updated {formatWhen(selected.call_last_updated_at)}</span>
              ) : null}
              {selected.dispatch_datetime ? (
                <span className="pill">Dispatched {formatWhen(selected.dispatch_datetime)}</span>
              ) : null}
              {selected.close_datetime ? <span className="pill">Closed {formatWhen(selected.close_datetime)}</span> : null}
            </div>

            <div style={{ marginTop: 12 }}>
              {mapSrc ? (
                <iframe
                  title="map"
                  src={mapSrc}
                  style={{ width: "100%", height: 360, border: "1px solid var(--border)", borderRadius: 12 }}
                  loading="lazy"
                />
              ) : (
                <div className="muted">No map coordinates available for this call.</div>
              )}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}


