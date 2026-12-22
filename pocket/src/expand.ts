// Expanding an idea: the AI asks two or three questions about it, then turns your answers into a short plan.
// Kept on this phone beside the research reports. Your answers also go under the idea as something you added later, so
// they're backed up and searchable.
import { addWritten, type Note, type PocketDB } from "./db";

export type Plan = { what: string; steps: string[]; sink: string; check: string };
export type Expansion = { questions: string[]; answers: string[]; plan?: Plan; addOn?: string }; // addOn: the note holding your answers
export const ANSWER_MAX = 1000;
export const expandKey = (id: string) => "plan:" + id;

export const savedExpansion = async (d: PocketDB, id: string) => (await d.research.get(expandKey(id)))?.report as Expansion | undefined;
export const setAnswer = (d: PocketDB, id: string, i: number, text: string) =>
  d.research.where("id").equals(expandKey(id)).modify(r => { (r.report as Expansion).answers[i] = text.slice(0, ANSWER_MAX) });

export async function getQuestions(d: PocketDB, id: string, ask: (id: string, not: string[]) => Promise<string[]>) {
  const old = await savedExpansion(d, id), questions = await ask(id, old?.questions ?? []);
  if (await d.notes.get(id)) await d.research.put({ id: expandKey(id), at: Date.now(), report: { questions, answers: questions.map(() => "") } satisfies Expansion });
}

export const answered = (e: Expansion) => e.questions.map((q, i) => ({ q, a: (e.answers[i] || "").trim() })).filter(x => x.a);

// Your answers are kept before the AI is asked, so they're safe even if it fails.
export async function makePlan(d: PocketDB, parent: Note, plan: (id: string, answers: { q: string; a: string }[]) => Promise<Plan>) {
  const e = await savedExpansion(d, parent.id), qa = e ? answered(e) : [];
  if (!e || !qa.length) throw new Error("Answer at least one question first.");
  const text = qa.map(x => `${x.q}\n${x.a}`).join("\n\n"), note = e.addOn ? await d.notes.get(e.addOn) : undefined;
  let addOn = note?.id;
  if (!note) addOn = (await addWritten(d, parent, text)).id;
  else if (note.transcript !== text) await d.notes.update(note.id, { transcript: text, ...(note.status !== "local" ? { dirty: Date.now() } : {}) });
  await d.research.where("id").equals(expandKey(parent.id)).modify(r => { (r.report as Expansion).addOn = addOn });
  const made = await plan(parent.id, qa);
  await d.research.where("id").equals(expandKey(parent.id)).modify(r => { (r.report as Expansion).plan = made; r.at = Date.now() });
}
