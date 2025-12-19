import policeCodes from "@/police-codes.json";

export type LlmEnrichment = {
  headline: string;
  summary: string;
};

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
    "- Timestamps are 'floating' local timestamps; do not append a timezone.",
    "- Use plain language. Avoid judgmental phrasing.",
    "",
    "Return ONLY valid JSON with keys: headline, summary.",
  ].join("\n");

  const userText = JSON.stringify(
    {
      call,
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

  const bodyObj = {
    model,
    input,
    // Nudge toward JSON-only output (Responses API).
    text: { format: { type: "json_object" } },
    max_output_tokens: 220,
  };

  const controller = new AbortController();
  const timeoutMs = 20_000;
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
    };
    throw new Error(`OpenAI error ${res.status}: ${text.slice(0, 400)} | debug=${JSON.stringify(debug)}`);
  }

  const data = (await res.json()) as any;

  // Responses API: try to pull text content robustly
  let outText = "";
  if (typeof data.output_text === "string") outText = data.output_text;
  if (!outText && Array.isArray(data.output)) {
    for (const item of data.output) {
      const content = item?.content;
      if (Array.isArray(content)) {
        for (const c of content) {
          if (c?.type === "output_text" && typeof c.text === "string") outText += c.text;
        }
      }
    }
  }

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
      throw new Error(`OpenAI returned non-JSON output: ${outText.slice(0, 200)}`);
    }
  }
  const headline = String(parsed.headline ?? "").trim();
  const summary = String(parsed.summary ?? "").trim();
  if (!headline || !summary) {
    throw new Error(`OpenAI returned invalid JSON payload: ${outText.slice(0, 200)}`);
  }
  return { headline, summary };
}


