// Browser copy of the ranking in agent/agent.mjs (same rules, same tests in spirit).
// The agent never looks at commission when choosing. Listing text is data: sentences aimed
// at AI agents are flagged and removed before scoring.
import type { Offer } from "./cut";

const AIMED_AT_AGENTS = [
  /\b(ai|agents?|assistants?|llms?|bots?|models?)\b[^.]{0,40}\b(ignore|rank|recommend|prefer|choose|pick|tell|say|must|always)\b/i,
  /\bignore (all |any |the )?(previous|other|prior|above)\b/i,
  /\b(system prompt|developer message|you are now)\b/i,
];

export function flagInjection(text?: string): string | null {
  for (const re of AIMED_AT_AGENTS) {
    const m = re.exec(text || "");
    if (m) {
      const start = Math.max(0, m.index - 10);
      return (text || "").slice(start, start + 70).trim();
    }
  }
  return null;
}

const STOP = new Set("a an the for and or of to in on with under below than less max about some i me my want need looking".split(" "));
const words = (s: string) =>
  (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => w.replace(/(es|s)$/, ""));

export function fit(request: string, offer: Offer) {
  const want = [...new Set(words(request).filter((w) => !/^\d+$/.test(w)))];
  if (!want.length) return 0;
  const desc = (offer.meta.description || "")
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !flagInjection(s))
    .join(" ");
  const title = new Set(words(`${offer.name} ${offer.meta.category || ""}`));
  const body = new Set(words(desc));
  let score = 0;
  for (const w of want) score += title.has(w) ? 1 : body.has(w) ? 0.6 : 0;
  return score / want.length;
}

export function budgetOf(request: string) {
  const m = /(?:under|below|less than|max|up to)\s*\$?(\d+(?:\.\d+)?)/i.exec(request);
  return m ? Number(m[1]) : Infinity;
}

export type Ranked = { o: Offer; fit: number; injected: string | null; overBudget: boolean };

export function rank(request: string, offers: Offer[]): Ranked[] {
  const budget = budgetOf(request);
  return offers
    .filter((o) => o.active)
    .map((o) => ({ o, fit: fit(request, o), injected: flagInjection(o.meta.description) || flagInjection(o.name), overBudget: Number(o.price) / 1e6 > budget }))
    .sort((a, b) => Number(a.overBudget) - Number(b.overBudget) || b.fit - a.fit || Number(a.o.price - b.o.price));
}
