import codes from "@/police-codes.json";

export function getPoliceCodeMeaning(code: string | null | undefined): string | null {
  if (!code) return null;
  const key = String(code).trim();
  return (codes as Record<string, string>)[key] ?? null;
}


