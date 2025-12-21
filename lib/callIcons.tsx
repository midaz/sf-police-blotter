import type { ReactNode } from "react";
import policeCodes from "@/police-codes.json";

function IconWrap(props: { children: ReactNode; title: string }) {
  return (
    <span
      title={props.title}
      aria-label={props.title}
      style={{
        width: 28,
        height: 28,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 10,
        border: "1px solid var(--border)",
        background: "rgba(47,111,255,0.08)",
        flex: "0 0 auto",
      }}
    >
      {props.children}
    </span>
  );
}

function Svg(props: { path: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d={props.path} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CallIcon(props: { callTypeDesc?: string | null; callTypeCode?: string | null }) {
  const codeRaw = (props.callTypeCode ?? "").trim();
  const desc = (props.callTypeDesc ?? "").toLowerCase();
  const meaning = (codeRaw && (policeCodes as Record<string, string>)[codeRaw]) || "";
  const text = `${desc} ${meaning}`.toLowerCase();
  const code = codeRaw.toLowerCase();

  // A few high-signal heuristics; keep it lightweight.
  if (code === "459" || text.includes("burglary")) {
    return (
      <IconWrap title="Burglary">
        <Svg path="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1v-10.5Z" />
      </IconWrap>
    );
  }
  if (text.includes("robbery")) {
    return (
      <IconWrap title="Robbery">
        <Svg path="M7 7h10M7 12h10M7 17h10" />
      </IconWrap>
    );
  }
  if (code === "650" || text.includes("threat")) {
    return (
      <IconWrap title="Threats / Harassment">
        <Svg path="M12 9v4m0 4h.01M10.3 3.2 2.3 17a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3l-8-13.8a2 2 0 0 0-3.4 0Z" />
      </IconWrap>
    );
  }
  if (text.includes("assault") || text.includes("battery") || code === "240" || code === "245") {
    return (
      <IconWrap title="Assault">
        <Svg path="M12 2 4 5v6c0 5 3.5 9.5 8 11 4.5-1.5 8-6 8-11V5l-8-3Z" />
      </IconWrap>
    );
  }
  if (text.includes("traffic") || text.includes("vehicle accident") || code === "518" || code === "519") {
    return (
      <IconWrap title="Traffic / Vehicle">
        <Svg path="M5 16l1-5 2-4h8l2 4 1 5M7 16v2m10-2v2M6 16h12M8 11h8" />
      </IconWrap>
    );
  }
  if (text.includes("shots") || text.includes("gun") || text.includes("knife") || code === "216" || code === "221" || code === "222") {
    return (
      <IconWrap title="Weapon reported">
        <Svg path="M5 19l14-14M7 7h10v10H7z" />
      </IconWrap>
    );
  }
  if (text.includes("fire") || text.includes("explosion") || text.includes("bomb")) {
    return (
      <IconWrap title="Fire / Explosion">
        <Svg path="M12 2s4 4 4 8a4 4 0 0 1-8 0c0-2 1-4 2-6 0 3 2 4 2 8 0-3 2-4 2-6Z" />
      </IconWrap>
    );
  }
  if (text.includes("noise") || text.includes("disturbing the peace")) {
    return (
      <IconWrap title="Noise / Disturbance">
        <Svg path="M4 10v4m4-6v8m4-10v12m4-8v4m4-6v8" />
      </IconWrap>
    );
  }
  if (text.includes("stolen vehicle") || text.includes("theft") || text.includes("grand theft") || text.includes("petty theft")) {
    return (
      <IconWrap title="Theft / Stolen vehicle">
        <Svg path="M3 7h18M6 7l2-3h8l2 3M5 7v13h14V7M9 20v-6h6v6" />
      </IconWrap>
    );
  }
  if (text.includes("missing") || text.includes("kidnapping")) {
    return (
      <IconWrap title="Missing / Kidnapping">
        <Svg path="M12 12c2.2 0 4-1.8 4-4s-1.8-4-4-4-4 1.8-4 4 1.8 4 4 4Zm7 10c0-3.3-3.1-6-7-6s-7 2.7-7 6" />
      </IconWrap>
    );
  }
  if (text.includes("mental") || text.includes("suicide") || code === "5150" || code === "801") {
    return (
      <IconWrap title="Mental health">
        <Svg path="M12 21s-7-4.4-7-10a4 4 0 0 1 7-2 4 4 0 0 1 7 2c0 5.6-7 10-7 10Z" />
      </IconWrap>
    );
  }
  if (text.includes("alarm")) {
    return (
      <IconWrap title="Alarm">
        <Svg path="M12 22a2 2 0 0 0 2-2H10a2 2 0 0 0 2 2Zm6-6V11a6 6 0 1 0-12 0v5l-2 2h16l-2-2Z" />
      </IconWrap>
    );
  }
  if (text.includes("vandal") || text.includes("graffiti")) {
    return (
      <IconWrap title="Vandalism / Graffiti">
        <Svg path="M4 20h16M7 17l10-10 2 2-10 10H7v-2Z" />
      </IconWrap>
    );
  }
  if (text.includes("suspicious") || text.includes("prowler") || text.includes("trespass")) {
    return (
      <IconWrap title="Suspicious / Trespass">
        <Svg path="M12 2a7 7 0 1 0 7 7M22 22l-6-6" />
      </IconWrap>
    );
  }

  return (
    <IconWrap title="Call">
      <Svg path="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.4 19.4 0 0 1-6-6 19.8 19.8 0 0 1-3-8.6A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.6a2 2 0 0 1-.5 2.1L8 9.5a16 16 0 0 0 6.5 6.5l1.1-1.1a2 2 0 0 1 2.1-.5c.8.3 1.7.5 2.6.6a2 2 0 0 1 1.7 2Z" />
    </IconWrap>
  );
}


