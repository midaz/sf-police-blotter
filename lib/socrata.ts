export type SocrataCall = {
  id: string;
  cad_number?: string;
  agency?: string;
  call_type_original?: string;
  call_type_original_desc?: string;
  call_type_original_notes?: string;
  call_type_final?: string;
  call_type_final_desc?: string;
  call_type_final_notes?: string;
  priority_original?: string;
  priority_final?: string;
  disposition?: string;
  onview_flag?: string;
  sensitive_call?: boolean;
  intersection_name?: string;
  intersection_id?: number | string;
  intersection_point?: unknown;
  supervisor_district?: number | string;
  analysis_neighborhood?: string;
  police_district?: string;
  call_last_updated_at?: string;
  data_as_of?: string;
  data_loaded_at?: string;
  received_datetime?: string;
  entry_datetime?: string;
  dispatch_datetime?: string;
  enroute_datetime?: string;
  onscene_datetime?: string;
  close_datetime?: string;
};

const ENDPOINT = "https://data.sfgov.org/api/v3/views/gnap-fj3t/query.json";

export function buildSoqlSince(lastUpdatedAt: string | null, lookbackMinutes = 2) {
  if (!lastUpdatedAt) return "select * order by call_last_updated_at asc limit 5000";
  // Use a small lookback to avoid missing updates near the boundary; we'll dedupe by `id` via upsert.
  // NOTE: Socrata timestamps here are "floating" (no timezone). We treat them as local SF time consistently.
  const dt = new Date(lastUpdatedAt);
  const lookbackMs = Math.max(0, lookbackMinutes) * 60_000;
  const lb = new Date(dt.getTime() - lookbackMs);
  const iso = lb.toISOString().replace("Z", ""); // Socrata will accept without Z for floating timestamps
  return `select * where call_last_updated_at > '${iso}' order by call_last_updated_at asc limit 5000`;
}

export async function fetchSocrataCalls(params: {
  soql: string;
  appToken: string;
  signal?: AbortSignal;
}): Promise<SocrataCall[]> {
  const { soql, appToken, signal } = params;
  const url = new URL(ENDPOINT);
  url.searchParams.set("query", soql);

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Accept: "application/json",
      "X-App-Token": appToken,
    },
    signal,
    // Socrata can cache; we want freshest for a "live feed".
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Socrata error ${res.status}: ${text.slice(0, 400)}`);
  }

  const payload = (await res.json()) as unknown;
  if (Array.isArray(payload)) return payload as SocrataCall[];
  if (payload && typeof payload === "object") {
    const anyPayload = payload as any;
    if (Array.isArray(anyPayload.results)) return anyPayload.results as SocrataCall[];
    if (Array.isArray(anyPayload.data)) return anyPayload.data as SocrataCall[];
  }
  throw new Error("Unexpected Socrata response shape");
}


