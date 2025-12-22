import type { CallRow } from "@/lib/types";

function getLatLng(point: unknown): { lat: number; lng: number } | null {
  const coords = (point as any)?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const [lng, lat] = coords;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  return { lat, lng };
}

function formatTs(v: string | null | undefined): string | null {
  if (!v) return null;
  // Socrata timestamps are effectively SF local time (no tz); keep as-is but label.
  const s = String(v).trim().replace(".000", "");
  return s ? `${s} PT` : null;
}

export function buildDiscordMessage(call: CallRow): { content: string } {
  const headline =
    (call.llm_headline && call.llm_headline.trim()) ||
    call.call_type_final_desc ||
    "Unknown call";

  const priority = call.priority_final ? `Priority ${call.priority_final}` : null;
  const district = call.police_district ? call.police_district.toUpperCase() : null;
  const neighborhood = call.analysis_neighborhood || null;

  const sensitive = !!call.sensitive_call;
  const latLng = !sensitive ? getLatLng(call.intersection_point) : null;
  const mapLink = latLng ? `https://www.google.com/maps?q=${latLng.lat},${latLng.lng}` : null;

  const received = formatTs(call.received_datetime);
  const updated = formatTs(call.call_last_updated_at);

  const locationLine = sensitive
    ? district || neighborhood || "Location suppressed"
    : call.intersection_name || district || neighborhood || "Unknown location";

  const metaBits = [priority, district, neighborhood].filter(Boolean).join(" • ");

  const lines: string[] = [];
  lines.push(`**${headline}**`);
  if (metaBits) lines.push(metaBits);
  if (locationLine) lines.push(locationLine);
  if (call.call_type_final) lines.push(`Code: ${call.call_type_final}`);
  if (call.cad_number) lines.push(`CAD: ${call.cad_number}`);
  if (received || updated) {
    lines.push(
      [received ? `Received: ${received}` : null, updated ? `Updated: ${updated}` : null]
        .filter(Boolean)
        .join(" • ")
    );
  }
  if (!sensitive && mapLink) lines.push(`Map: ${mapLink}`);
  if (sensitive) lines.push(`(Sensitive call — coordinates withheld)`);

  // Discord max content length is 2000 chars.
  const content = lines.join("\n").slice(0, 1990);
  return { content };
}

export async function postDiscordWebhook(webhookUrl: string, payload: { content: string }) {
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Discord webhook failed: ${res.status} ${res.statusText}${text ? ` — ${text}` : ""}`);
  }
}


