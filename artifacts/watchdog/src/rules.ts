/**
 * The rules every story must pass. Pure functions with no network, so they can be tested.
 * The build fails if any story breaks a rule; see build.ts.
 */
import { z } from "zod";

const day = z
  .union([z.string(), z.date()])
  .transform((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v))
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), "must be a date written YYYY-MM-DD");

/** Where a claim comes from: a tracker page, or an official or published document. */
export const sourceSchema = z.union([
  z.object({
    /** A tracker path: records/<id>, cross-checks/<id>, organisations/<slug> or people/<slug>. */
    tracker: z.string().regex(/^(records\/\d+|cross-checks\/[a-z-]+|organisations\/[a-z0-9-]+|people\/[a-z0-9-]+|coverage)$/, "tracker source must look like records/123, cross-checks/<id>, organisations/<slug>, people/<slug> or coverage"),
    note: z.string().optional(),
  }),
  z.object({
    url: z.string().url(),
    /** What the document is, e.g. "TPP statement, reported by the Guardian, 15 March 2024". */
    title: z.string().min(3),
    /** True only for a ruling by an official body or a court. Only these may back words like "corrupt" or "broke the rules". */
    ruling: z.boolean().default(false),
    /** True until someone has opened the link and confirmed it says what the claim says. Blocks status "checked" and later. */
    needsCheck: z.boolean().default(false),
  }),
]);

export const claimSchema = z.object({
  id: z.string().regex(/^c\d+$/, "claim ids are c1, c2, ..."),
  text: z.string().min(5),
  /** One source, or several (e.g. each record behind a total). */
  source: z.union([sourceSchema, z.array(sourceSchema).min(1)]).nullable().optional(),
});
export type Source = z.infer<typeof sourceSchema>;
/** A claim's sources as a list. */
export const sourcesOf = (c: { source?: Source | Source[] | null }): Source[] => (c.source ? (Array.isArray(c.source) ? c.source : [c.source]) : []);

export const STATUSES = ["draft", "checked", "reply-requested", "published"] as const;
export type Status = (typeof STATUSES)[number];

export const storySchema = z.object({
  title: z.string().min(3),
  standfirst: z.string().min(3),
  status: z.enum(STATUSES),
  /** Who the right-of-reply request went to. */
  replyTo: z.array(z.string()).default([]),
  replyRequested: day.nullable().default(null),
  publishedOn: day.nullable().default(null),
  /** Notes for the editor; shown in preview only, never on the live site. */
  editorNotes: z.array(z.string()).default([]),
  claims: z.array(claimSchema).min(1, "a story needs at least one sourced claim"),
});
export type Story = z.infer<typeof storySchema> & { slug: string; body: string };

export const replySchema = z.object({
  story: z.string(),
  from: z.string().min(2),
  received: day,
});
export type Reply = z.infer<typeof replySchema> & { id: string; body: string };

export const correctionSchema = z.object({
  story: z.string(),
  date: day,
});
export type Correction = z.infer<typeof correctionSchema> & { id: string; body: string };

/* ---------------- working days ---------------- */

/** Working days after `from` up to and including `to`: weekends and the given bank holidays don't count. */
export function workingDaysBetween(from: string, to: string, holidays: Set<string>): number {
  let n = 0;
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6 && !holidays.has(d.toISOString().slice(0, 10))) n++;
  }
  return n;
}

/** The first day a story can be published: `wait` working days after the request. */
export function earliestPublishDay(requested: string, wait: number, holidays: Set<string>): string {
  const d = new Date(`${requested}T00:00:00Z`);
  let n = 0;
  while (n < wait) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6 && !holidays.has(d.toISOString().slice(0, 10))) n++;
  }
  return d.toISOString().slice(0, 10);
}

/* ---------------- words that state a crime or a motive ---------------- */

/**
 * Words that state wrongdoing, a crime or a motive. They may appear only in a sentence that cites a
 * claim whose source is an official ruling or a court (ruling: true), e.g. "The Standards Committee found
 * he broke the rules [c4]." Anywhere else the build fails. This is a safety net, not a replacement for reading it.
 */
export const FLAGGED = [
  "corrupt",
  "corruption",
  "bribe",
  "bribed",
  "bribery",
  "fraud",
  "fraudulent",
  "criminal",
  "crime",
  "illegal",
  "illegally",
  "unlawful",
  "unlawfully",
  "lied",
  "liar",
  "lying",
  "kickback",
  "kickbacks",
  "cover-up",
  "covered up",
  "embezzle",
  "embezzled",
  "money laundering",
  "laundered",
  "in exchange for",
  "in return for",
  "bought influence",
  "cash for",
  "paid off",
  "rigged",
  "broke the law",
  "broke the rules",
  "sleaze",
];

const flaggedRe = new RegExp(`\\b(${FLAGGED.map((w) => w.replace(/[-\s]/g, "[-\\s]")).join("|")})\\b`, "i");

/** Split markdown into sentences, keeping claim markers like [c1] with their sentence. */
function sentences(text: string): string[] {
  return text
    .replace(/^:::.*$/gm, "\n")
    .replace(/^>\s?/gm, "")
    .split(/(?<=[.!?])\s+(?=[A-Z"“‘(])|\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/* ---------------- the checks ---------------- */

export type Problem = { story: string; rule: string; detail: string };

export type CheckContext = {
  today: string;
  holidays: Set<string>;
  replyWait: number;
  replies: Reply[];
};

/** Every rule a story breaks. Empty means it passes. Tracker IDs are checked separately (they need the network). */
export function checkStory(s: Story, ctx: CheckContext): Problem[] {
  const p: Problem[] = [];
  const add = (rule: string, detail: string) => p.push({ story: s.slug, rule, detail });
  const level = STATUSES.indexOf(s.status);

  p.push(...checkClaims(s.slug, [s.title, s.standfirst], s.body, s.claims, level >= 1 ? s.status : null));

  // 5. Right of reply and the wait.
  if (level >= 2) {
    if (!s.replyRequested) add("reply-date", `status "${s.status}" needs replyRequested: the date the right-of-reply request went out`);
    if (!s.replyTo.length) add("reply-to", `status "${s.status}" needs replyTo: who the request went to`);
  }
  if (s.status === "published") {
    if (!s.publishedOn) add("published-on", "a published story needs publishedOn");
    const replied = ctx.replies.some((r) => r.story === s.slug);
    if (s.replyRequested && !replied) {
      const ready = earliestPublishDay(s.replyRequested, ctx.replyWait, ctx.holidays);
      if (ctx.today < ready)
        add("reply-wait", `right-of-reply request went out ${s.replyRequested}; with no reply yet, the earliest publishing day is ${ready} (${ctx.replyWait} working days)`);
      if (s.publishedOn && s.publishedOn < ready) add("reply-wait", `publishedOn ${s.publishedOn} is before ${ready}, ${ctx.replyWait} working days after the request`);
    }
  }
  return p;
}

/**
 * Rules 1-4, shared by stories and explainers: every claim sourced, markers match claims, no crime or
 * motive wording without an official ruling, opinion blocks closed. `strict` is the status name once
 * sources must be confirmed (needsCheck not allowed), or null while still a draft.
 */
export function checkClaims(slug: string, headings: string[], body: string, claims: z.infer<typeof claimSchema>[], strict: string | null): Problem[] {
  const p: Problem[] = [];
  const add = (rule: string, detail: string) => p.push({ story: slug, rule, detail });
  // 1. Every claim has a source.
  const ids = new Set<string>();
  for (const c of claims) {
    if (ids.has(c.id)) add("claim-ids", `claim ${c.id} is listed twice`);
    ids.add(c.id);
    if (!c.source) add("claim-source", `claim ${c.id} ("${c.text.slice(0, 60)}") has no source`);
    else if (strict && sourcesOf(c).some((x) => "url" in x && x.needsCheck))
      add("claim-checked", `claim ${c.id}: its source is marked needsCheck, so this can't be "${strict}" yet. Open the link, confirm it, then remove needsCheck`);
  }
  // 2. Claim markers in the text match the claims listed.
  const used = new Set([...body.matchAll(/\[(c\d+)\]/g)].map((m) => m[1]!));
  for (const u of used) if (!ids.has(u)) add("claim-marker", `the text cites [${u}] but no claim ${u} is listed`);
  for (const c of claims) if (!used.has(c.id)) add("claim-unused", `claim ${c.id} is listed but never cited in the text`);
  // 3. Words that state a crime or motive need an official ruling in the same sentence.
  p.push(...wordingProblems(slug, [...headings, body], claims));
  // 4. Opinion blocks are closed.
  const opens = (body.match(/^:::opinion\s*$/gm) ?? []).length;
  const closes = (body.match(/^:::\s*$/gm) ?? []).length;
  if (opens !== closes) add("opinion-block", "an :::opinion block is not closed with :::");
  return p;
}

/** Plain-language explainers for readers. Facts in them are sourced like a story's. */
export const explainerSchema = z.object({
  title: z.string().min(3),
  summary: z.string().min(3),
  order: z.number().default(50),
  claims: z.array(claimSchema).min(1, "an explainer needs at least one sourced claim"),
});
export type Explainer = z.infer<typeof explainerSchema> & { slug: string; body: string };

export type Step = { done: boolean; text: string };
/**
 * Where a story is up to, in plain words: a checklist and the one next thing to do. Used on the
 * editor's desk (preview only).
 */
export function storyProgress(s: Story, ctx: CheckContext, problems: Problem[]): { steps: Step[]; next: string } {
  const unconfirmed = s.claims.filter((c) => sourcesOf(c).some((x) => "url" in x && x.needsCheck)).map((c) => c.id);
  const replied = ctx.replies.filter((r) => r.story === s.slug);
  const ready = s.replyRequested ? earliestPublishDay(s.replyRequested, ctx.replyWait, ctx.holidays) : null;
  const waitOver = !!ready && ctx.today >= ready;
  const level = STATUSES.indexOf(s.status);
  const steps: Step[] = [
    { done: s.claims.length > 0 && s.claims.every((c) => c.source), text: "Every fact has a source" },
    { done: unconfirmed.length === 0, text: unconfirmed.length ? `Confirm the sources for ${unconfirmed.join(", ")}, then remove needsCheck` : "Every source confirmed" },
    { done: level >= 1, text: 'Read it against the sources, then set status: checked' },
    { done: !!s.replyRequested, text: s.replyRequested ? `Right-of-reply request sent ${s.replyRequested}` : "Send the right-of-reply letter (below), then set status: reply-requested and replyRequested: today's date" },
    {
      done: replied.length > 0 || waitOver,
      text: replied.length ? `Reply received from ${replied.map((r) => r.from).join(", ")}` : ready ? (waitOver ? `Wait over (${ready})` : `Wait until ${ready} or for a reply`) : "Wait 5 working days or for a reply",
    },
    { done: s.status === "published", text: "Set status: published and publishedOn: the date" },
  ];
  let next: string;
  if (problems.length) next = `Fix the problem${problems.length > 1 ? "s" : ""} listed below first.`;
  else if (s.status === "published") next = replied.length ? "Published. If a further reply arrives, add it to content/replies/." : "Published. If a reply arrives, add it to content/replies/ and it will appear on the story.";
  else if (unconfirmed.length) next = `Open the source for ${unconfirmed.join(", ")} and check it says what the claim says. Then delete the line "needsCheck: true" under it.`;
  else if (level < 1) next = "Read the story against each source. When every fact matches, change status: draft to status: checked.";
  else if (!s.replyRequested) next = "Send the right-of-reply letter below to everyone in replyTo. Then set status: reply-requested and replyRequested to today's date.";
  else if (!replied.length && !waitOver) next = `Wait. With no reply, the earliest publishing day is ${ready}. If a reply arrives, save it in content/replies/.`;
  else next = `Ready to publish: set status: published and publishedOn: ${ctx.today}. Re-read any reply first, and change the story if it shows something is wrong.`;
  return { steps, next };
}

/** Words stating a crime or motive that are not backed, in the same sentence, by a claim citing an official ruling. */
export function wordingProblems(slug: string, texts: string[], claims: z.infer<typeof claimSchema>[]): Problem[] {
  const rulings = new Set(claims.filter((c) => sourcesOf(c).some((x) => "url" in x && x.ruling)).map((c) => c.id));
  const out: Problem[] = [];
  for (const sentence of texts.flatMap(sentences)) {
    const m = sentence.match(flaggedRe);
    if (!m) continue;
    const cites = [...sentence.matchAll(/\[(c\d+)\]/g)].map((x) => x[1]!);
    if (!cites.some((c) => rulings.has(c)))
      out.push({
        story: slug,
        rule: "motive-or-crime",
        detail: `"${m[0]}" in: "${sentence.slice(0, 140)}". Only say this when citing an official ruling or court finding (a claim with ruling: true), e.g. "The Standards Committee found ... [c3]"`,
      });
  }
  return out;
}

/** Opinion notes on Late Again or Revolving Door entries, keyed by the tracker page they are about. */
export const commentarySchema = z.object({
  section: z.enum(["late-again", "revolving-door"]),
  /** The tracker record or person the note is about, e.g. records/633 or people/alex-sobel. */
  about: z.string().regex(/^(records\/\d+|people\/[a-z0-9-]+)$/),
  date: day,
  claims: z.array(claimSchema).default([]),
});
export type Commentary = z.infer<typeof commentarySchema> & { id: string; body: string };

/** Problems with replies and corrections that point at stories that don't exist. */
export function checkLinks(stories: Story[], replies: Reply[], corrections: Correction[]): Problem[] {
  const slugs = new Set(stories.map((s) => s.slug));
  const p: Problem[] = [];
  for (const r of replies) if (!slugs.has(r.story)) p.push({ story: r.story, rule: "reply-story", detail: `reply ${r.id} is for story "${r.story}", which doesn't exist` });
  for (const c of corrections) if (!slugs.has(c.story)) p.push({ story: c.story, rule: "correction-story", detail: `correction ${c.id} is for story "${c.story}", which doesn't exist` });
  return p;
}
