import policeCodes from "@/police-codes.json";

export type LlmEnrichment = {
  headline: string;
  summary: string;
};

function formatTimestampPst(ts: string): string {
  const s = String(ts).trim();

  // If timestamp includes timezone info, convert to America/Los_Angeles.
  // e.g. 2025-12-19T11:46:54Z or 2025-12-19T11:46:54+00:00
  if (/[zZ]$/.test(s) || /[+-]\d{2}:\d{2}$/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        month: "short",
        day: "2-digit",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZoneName: "short",
      }).format(d);
    }
  }

  // "Floating" timestamp without timezone (Socrata): treat it as SF local time and format.
  // Supports: 2025-12-18 21:03:39  OR  2025-12-18T21:03:39
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return s;
  const [, yyyy, mm, dd, hh, min] = m;
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthIdx = Math.max(0, Math.min(11, Number(mm) - 1));
  const hour24 = Number(hh);
  const hour12 = ((hour24 + 11) % 12) + 1;
  const ampm = hour24 >= 12 ? "PM" : "AM";
  return `${monthNames[monthIdx]} ${dd}, ${yyyy} • ${hour12}:${min} ${ampm} PST`;
}

function normalizePstTimestampsInText(text: string): string {
  if (!text) return text;
  return text.replace(
    /(\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)/g,
    (m) => formatTimestampPst(m)
  );
}

function extractResponseText(data: any): string {
  const candidates: string[] = [];

  // Common convenience field
  if (typeof data?.output_text === "string" && data.output_text.trim()) {
    candidates.push(data.output_text);
  }

  // Walk output items
  const output = data?.output;
  if (Array.isArray(output)) {
    for (const item of output) {
      // Some variants nest content under message.content
      const content = item?.content ?? item?.message?.content;
      if (Array.isArray(content)) {
        for (const c of content) {
          if (typeof c?.text === "string" && c.text.trim()) candidates.push(c.text);
          if (typeof c?.text?.value === "string" && c.text.value.trim()) candidates.push(c.text.value);
          if (typeof c?.value === "string" && c.value.trim()) candidates.push(c.value);

          // JSON mode sometimes returns structured content
          if (c?.type === "output_json" && c?.json && typeof c.json === "object") {
            candidates.push(JSON.stringify(c.json));
          }
          if (c?.type === "output_text" && typeof c?.text === "string" && c.text.trim()) {
            candidates.push(c.text);
          }
        }
      }
    }
  }

  // Last resort: scan for a JSON object-like string field
  const maybe = data?.text ?? data?.result ?? data?.response;
  if (typeof maybe === "string" && maybe.trim()) candidates.push(maybe);
  if (typeof data?.output?.[0]?.content?.[0]?.text === "string") candidates.push(data.output[0].content[0].text);

  return candidates.find((s) => typeof s === "string" && s.trim())?.trim() ?? "";
}

export async function enrichCallWithLlm(call: Record<string, unknown>): Promise<LlmEnrichment> {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL || "gpt-5-mini";
  if (!apiKey) throw new Error("Missing OPENAI_API_KEY");

  const code = (call["call_type_final"] as string | undefined) ?? null;
  const codeMeaning = code ? (policeCodes as Record<string, string>)[code] ?? null : null;

  const systemText = [
    "You are writing short, factual, non-sensational blurbs for a live SF 911 dispatch feed.",
    "Rules:",
    "- Do NOT speculate about what happened, who did what, motives, injuries, or outcomes.",
    "- Keep it concise: headline <= 70 chars; summary 1–2 sentences.",
    "- If location is missing, do not invent it.",
    "- When you mention times, format them as: 'MMM DD, YYYY • h:mm AM/PM PST' (example: 'Dec 19, 2025 • 3:46 AM PST').",
    "- Prefer using the provided `formatted_times_pst` fields over any raw timestamps.",
    "- Use plain language. Avoid judgmental phrasing.",
    "",
    "Return ONLY valid JSON with keys: headline, summary.",
  ].join("\n");

  const formatted_times_pst = {
    call_last_updated_at: call["call_last_updated_at"]
      ? formatTimestampPst(String(call["call_last_updated_at"]))
      : null,
    received_datetime: call["received_datetime"] ? formatTimestampPst(String(call["received_datetime"])) : null,
    dispatch_datetime: call["dispatch_datetime"] ? formatTimestampPst(String(call["dispatch_datetime"])) : null,
    close_datetime: call["close_datetime"] ? formatTimestampPst(String(call["close_datetime"])) : null,
  };

  const userText = JSON.stringify(
    {
      call,
      formatted_times_pst,
      code_context: code
        ? {
            code,
            meaning: codeMeaning,
            // user-provided table is small; we include full mapping so the model can reference it
            table: policeCodes,
          }
        : { table: policeCodes },
    },
    null,
    2
  );

  // Responses API expects "input" as text items; keep it explicit for compatibility.
  const input = [
    { role: "system", content: [{ type: "input_text", text: systemText }] },
    { role: "user", content: [{ type: "input_text", text: userText }] },
  ];

  async function callOpenAI(maxOutputTokens: number) {
    const bodyObj = {
      model,
      input,
      // Nudge toward JSON-only output (Responses API).
      text: { format: { type: "json_object" }, verbosity: "medium" },
      // Keep reasoning minimal so it doesn't consume the output budget.
      reasoning: { effort: "medium" },
      max_output_tokens: maxOutputTokens,
    };

    const controller = new AbortController();
    const timeoutMs = 25_000;
    const t = setTimeout(() => controller.abort(), timeoutMs);

    const res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(bodyObj),
      signal: controller.signal,
    });
    clearTimeout(t);

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const debug = {
        model,
        sentKeys: Object.keys(bodyObj),
        has_response_format: Object.prototype.hasOwnProperty.call(bodyObj, "response_format"),
        has_text_format: !!(bodyObj as any)?.text?.format,
        max_output_tokens: maxOutputTokens,
      };
      throw new Error(
        `OpenAI error ${res.status}: ${text.slice(0, 400)} | debug=${JSON.stringify(debug)}`
      );
    }

    const data = (await res.json()) as any;
    return { data, bodyObj };
  }

  // First attempt: should be enough for strict JSON output even with small reasoning.
  let attempt = await callOpenAI(800);
  // If we hit output budget before emitting the final JSON, retry once with a higher cap.
  if (
    attempt.data?.status === "incomplete" &&
    attempt.data?.incomplete_details?.reason === "max_output_tokens"
  ) {
    attempt = await callOpenAI(1600);
  }

  const data = attempt.data;

  const outText = extractResponseText(data);

  let parsed: Partial<LlmEnrichment>;
  try {
    parsed = JSON.parse(outText) as Partial<LlmEnrichment>;
  } catch {
    // Fallback: pull the first JSON object substring if the model emitted any leading/trailing text.
    const start = outText.indexOf("{");
    const end = outText.lastIndexOf("}");
    if (start >= 0 && end > start) {
      parsed = JSON.parse(outText.slice(start, end + 1)) as Partial<LlmEnrichment>;
    } else {
      const keys = data && typeof data === "object" ? Object.keys(data) : [];
      const snippet = (() => {
        try {
          return JSON.stringify(data).slice(0, 800);
        } catch {
          return "";
        }
      })();
      throw new Error(
        `OpenAI returned non-JSON output: ${outText.slice(0, 200)} | keys=${JSON.stringify(keys)} | resp=${snippet}`
      );
    }
  }
  const headline = String(parsed.headline ?? "").trim();
  const summary = String(parsed.summary ?? "").trim();
  if (!headline || !summary) {
    throw new Error(`OpenAI returned invalid JSON payload: ${outText.slice(0, 200)}`);
  }
  return {
    headline: normalizePstTimestampsInText(headline),
    summary: normalizePstTimestampsInText(summary),
  };
}


