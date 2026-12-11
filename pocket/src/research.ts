// "Dig deeper": research on an idea (or on the link between two), done by the AI on the web.
// The server sends back a checked report (see cleanReport in the server's core.ts); the phone keeps it, so it opens
// instantly and offline afterwards. Running it again replaces it.
import { db } from "./db";
import { researchIdea } from "./cloud";

export type Report = {
  summary: string;
  found: { point: string; source: number }[];
  similar: { name: string; what: string; source: number }[];
  numbers: { title: string; unit: string; kind: "bar" | "line"; points: { label: string; value: number }[]; note: string; source: number }[];
  directions: { title: string; why: string; first_step: string }[];
  risks: { risk: string; check: string }[];
  questions: string[];
  sources: { title: string; url: string }[];
  demo?: boolean; // the demo page's made-up example
};

export const researchKey = (id: string, withId?: string) => (withId ? "link:" + [id, withId].sort().join("~") : id);

export async function savedResearch(key: string): Promise<{ at: number; report: Report } | undefined> {
  const row = await db.research.get(key);
  return row ? { at: row.at, report: row.report as Report } : undefined;
}

export async function runResearch(id: string, withId?: string): Promise<Report> {
  const report = await researchIdea(id, withId) as Report;
  await db.research.put({ id: researchKey(id, withId), at: Date.now(), report });
  return report;
}

// Rough cost of one run, for the explanation on screen. Two AI calls plus up to 6 web searches and 4 page reads.
export const COST_NOTE = "Each dig is two AI calls, up to 6 web searches and 4 page reads: roughly 20 to 50 cents on your Anthropic bill. You get 5 a day.";
