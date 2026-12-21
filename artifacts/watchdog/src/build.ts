/**
 * Builds the site into dist/.
 *
 *   pnpm --filter @workspace/watchdog build        preview: every story, drafts labelled, banner on top
 *   pnpm --filter @workspace/watchdog check        run every check, write nothing (used by CI)
 *   pnpm --filter @workspace/watchdog build:live   published stories only; refuses unless goLive is on
 *                                                  and the tracker's fixes are in place
 *
 * The build fails if any story breaks a rule in rules.ts, or a tracker source doesn't exist.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";
import { site } from "../site.config.ts";
import {
  checkLinks,
  checkClaims,
  checkStory,
  explainerSchema,
  type Explainer,
  commentarySchema,
  correctionSchema,
  earliestPublishDay,
  replySchema,
  storySchema,
  sourcesOf,
  wordingProblems,
  type Commentary,
  type Correction,
  type Problem,
  type Reply,
  type Story,
} from "./rules.ts";
import { bankHolidays, checkTrackerSources, trackerReadiness, type Readiness } from "./tracker.ts";
import { commentaryJson, esc, layout, storyCard, storyPage, trackerBase, type PageOpts } from "./render.ts";
import { editorDesk, explainerIndex, explainerPage, followTheMoney, helpBox, problemsPage } from "./extra.ts";
import { trackerPage } from "./tracker.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const live = args.has("--live");
const checkOnly = args.has("--check-only");
const today = new Date().toISOString().slice(0, 10);

function load<T>(dir: string, parse: (data: unknown, id: string, body: string) => T, problems: Problem[]): T[] {
  const full = path.join(root, "content", dir);
  if (!fs.existsSync(full)) return [];
  const out: T[] = [];
  for (const f of fs.readdirSync(full).filter((f) => f.endsWith(".md")).sort()) {
    const id = f.replace(/\.md$/, "");
    const { data, content } = matter(fs.readFileSync(path.join(full, f), "utf8"));
    try {
      out.push(parse(data, id, content));
    } catch (e) {
      const issues = (e as { issues?: { path: (string | number)[]; message: string }[] }).issues;
      for (const i of issues ?? [{ path: [], message: (e as Error).message }])
        problems.push({ story: `${dir}/${f}`, rule: "front-matter", detail: `${i.path.join(".") || "(file)"}: ${i.message}` });
    }
  }
  return out;
}

async function main() {
  const problems: Problem[] = [];
  const warnings: string[] = [];

  const stories = load<Story>("stories", (d, slug, body) => ({ ...storySchema.parse(d), slug, body }), problems);
  const replies = load<Reply>("replies", (d, id, body) => ({ ...replySchema.parse(d), id, body }), problems);
  const corrections = load<Correction>("corrections", (d, id, body) => ({ ...correctionSchema.parse(d), id, body }), problems);
  const commentary = load<Commentary>("commentary", (d, id, body) => ({ ...commentarySchema.parse(d), id, body }), problems);
  const explainers = load<Explainer>("explainers", (d, slug, body) => ({ ...explainerSchema.parse(d), slug, body }), problems).sort(
    (a, b) => a.order - b.order || a.title.localeCompare(b.title),
  );

  let holidays: Set<string>;
  try {
    holidays = await bankHolidays();
  } catch (e) {
    console.error(`Couldn't get UK bank holidays from gov.uk (${(e as Error).message}). Working days can't be counted, so the build stops.`);
    process.exit(1);
  }

  const ctx = { today, holidays, replyWait: site.replyWaitWorkingDays, replies };
  for (const s of stories) problems.push(...checkStory(s, ctx));
  for (const e of explainers) problems.push(...checkClaims(`explainers/${e.slug}`, [e.title, e.summary], e.body, e.claims, live ? "live" : null));
  for (const c of commentary) problems.push(...wordingProblems(`commentary/${c.id}`, [c.body], c.claims));
  problems.push(...checkLinks(stories, replies, corrections));

  // Every tracker source must exist on the tracker.
  const trackerPaths = [
    ...stories.flatMap((s) => s.claims.flatMap((c) => sourcesOf(c).flatMap((x) => ("tracker" in x ? [x.tracker] : [])))),
    ...explainers.flatMap((e) => e.claims.flatMap((c) => sourcesOf(c).flatMap((x) => ("tracker" in x ? [x.tracker] : [])))),
    ...commentary.map((c) => c.about),
  ];
  const { missing, unchecked } = await checkTrackerSources(trackerPaths);
  for (const m of missing) problems.push({ story: "(tracker)", rule: "tracker-source", detail: `${m} does not exist on the tracker` });
  if (unchecked.length) {
    const msg = `Couldn't reach the tracker to check: ${unchecked.join(", ")}`;
    if (live) problems.push({ story: "(tracker)", rule: "tracker-source", detail: msg });
    else warnings.push(msg);
  }

  const readiness: Readiness = await trackerReadiness();

  for (const w of warnings) console.warn(`warning: ${w}`);
  if (problems.length) {
    console.error(`\nThe build failed: ${problems.length} problem(s).\n`);
    for (const p of problems) console.error(`  ✗ [${p.rule}] ${p.story}: ${p.detail}`);
    // For the hosted preview: show the problems as a page instead of no site at all. Never for the live site.
    if (process.env.WATCHDOG_SHOW_PROBLEMS === "1" && !live && !checkOnly) {
      const dist = path.join(root, "dist");
      const base = (process.env.WATCHDOG_BASE ?? "").replace(/\/$/, "");
      fs.rmSync(dist, { recursive: true, force: true });
      fs.cpSync(path.join(root, "public"), dist, { recursive: true });
      const html = problemsPage(problems, { preview: true, readiness, path: "" });
      fs.writeFileSync(path.join(dist, "index.html"), base ? html.replace(/(href|src)="\//g, `$1="${base}/`) : html);
      console.error("Wrote a page listing the problems in place of the preview.");
    }
    process.exit(1);
  }
  console.log(`Checked ${stories.length} stories, ${replies.length} replies, ${corrections.length} corrections, ${commentary.length} notes, ${explainers.length} explainers, ${new Set(trackerPaths).size} tracker sources. No problems.`);
  if (checkOnly) return;

  if (live) {
    const notReady = readiness.filter((r) => r.ok !== true);
    if (!site.goLive) {
      console.error("Not building the live site: goLive is false in site.config.ts.");
      process.exit(1);
    }
    if (notReady.length) {
      console.error("Not building the live site: the tracker's fixes are not all in place:");
      for (const r of notReady) console.error(`  - ${r.label}: ${r.detail}`);
      process.exit(1);
    }
  }

  const preview = !live;
  const shown = (preview ? stories : stories.filter((s) => s.status === "published")).sort((a, b) =>
    (b.publishedOn ?? b.replyRequested ?? "9999").localeCompare(a.publishedOn ?? a.replyRequested ?? "9999"),
  );
  const shownSlugs = new Set(shown.map((s) => s.slug));
  const shownReplies = replies.filter((r) => shownSlugs.has(r.story));
  const shownCorrections = corrections.filter((c) => shownSlugs.has(c.story));

  const dist = path.join(root, "dist");
  fs.rmSync(dist, { recursive: true, force: true });
  fs.cpSync(path.join(root, "public"), dist, { recursive: true });
  // WATCHDOG_BASE puts the site under a path, e.g. /watchdog-preview on the tracker's address.
  const base = (process.env.WATCHDOG_BASE ?? "").replace(/\/$/, "");
  const write = (p: string, html: string) => {
    const file = path.join(dist, p, "index.html");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, base ? html.replace(/(href|src)="\//g, `$1="${base}/`) : html);
  };
  const opts = (p: string): PageOpts => ({ preview, readiness, path: p });
  const titleOf = (slug: string) => shown.find((s) => s.slug === slug)?.title ?? slug;
  const trackerData = `<meta name="tracker" content="${esc(trackerBase)}">`;

  // Home
  const [lead, ...rest] = shown;
  write(
    "",
    layout(
      site.name,
      `<section class="late-strip" aria-labelledby="late-h">
        <h2 id="late-h"><a href="/late-again/">Late Again</a></h2>
        <p><span class="late-count" data-late-counter>…</span> <span data-late-counter-text>MPs' register entries filed after the 28-day deadline.</span></p>
        <noscript><p>Turn on JavaScript to see the live count, or <a href="${trackerBase}/cross-checks/late-registrations">see it on the tracker</a>.</p></noscript>
      </section>
      <div class="help"><p><strong>New here?</strong> We take sides, but every fact we use is linked to its source. <a href="/explainers/start-here/">How to read this site</a> · <a href="/explainers/">All explainers</a></p></div>
      <h1 class="visually-hidden">${esc(site.name)}: latest stories</h1>
      ${lead ? storyCard(lead, opts("/"), shownCorrections, true) : "<p>No stories yet.</p>"}
      <div class="grid">${rest.map((s) => storyCard(s, opts("/"), shownCorrections)).join("")}</div>`,
      opts("/"),
      trackerData,
    ),
  );

  // Cases
  write("cases", layout("Cases", `<h1>Cases</h1><p class="lede">One story per page. Every fact links to its source.</p>${shown.map((s) => storyCard(s, opts("/cases/"), shownCorrections)).join("") || "<p>No stories yet.</p>"}`, opts("/cases/")));
  for (const s of shown)
    write(
      `cases/${s.slug}`,
      layout(s.title, storyPage(s, { ...opts(`/cases/${s.slug}/`), replies: shownReplies, corrections: shownCorrections, earliest: s.replyRequested ? earliestPublishDay(s.replyRequested, site.replyWaitWorkingDays, holidays) : null }), opts(`/cases/${s.slug}/`)),
    );

  // Late Again
  write(
    "late-again",
    layout(
      "Late Again",
      `<h1>Late Again</h1>
      <p class="lede">MPs must register a new interest within 28 days. These entries were registered later than that.</p>
      ${helpBox("MPs have to declare gifts, payments and other interests on a public register.", "late-registrations", "How the 28-day rule works")}
      <form class="filter" role="search" onsubmit="return false">
        <label for="late-q">Find an MP</label>
        <input id="late-q" type="search" data-filter-for="late" autocomplete="off">
      </form>
      <p class="meta" data-late-summary aria-live="polite"></p>
      <p class="note">Live from the tracker's <a href="${trackerBase}/cross-checks/late-registrations">late registrations check</a>, which updates when the Register of Members' Financial Interests does. Days are counted from the date the register gives for the gift, payment or visit to the date it was registered. Each entry links to the record on the tracker.</p>
      <p class="big-count"><span class="late-count" data-late-counter>…</span> late entries</p>
      <div data-late-list><p>Loading from the tracker…</p></div>
      <noscript><p>Turn on JavaScript to load the list, or <a href="${trackerBase}/cross-checks/late-registrations">see it on the tracker</a>.</p></noscript>
      ${commentaryJson(commentary.filter((c) => c.section === "late-again"))}`,
      opts("/late-again/"),
      trackerData,
    ),
  );

  // Revolving Door
  write(
    "revolving-door",
    layout(
      "Revolving Door",
      `<h1>Revolving Door</h1>
      <p class="lede">Former ministers' new jobs, beside their earlier dealings with the same organisation.</p>
      ${helpBox("Former ministers must ask an official committee before taking certain jobs.", "revolving-door", "How the revolving door rules work")}
      <p class="note">Live from the tracker's <a href="${trackerBase}/cross-checks/revolving-door">revolving door check</a>: the job from the Advisory Committee on Business Appointments, the minister's own earlier dealings from ministers' meetings, gifts and hospitality records, and, separately, the organisation's public contracts with any department. Where the tracker matched an organisation by name only, we say so.</p>
      <div data-revolving><p>Loading from the tracker…</p></div>
      <noscript><p>Turn on JavaScript to load the list, or <a href="${trackerBase}/cross-checks/revolving-door">see it on the tracker</a>.</p></noscript>
      ${commentaryJson(commentary.filter((c) => c.section === "revolving-door"))}`,
      opts("/revolving-door/"),
      trackerData,
    ),
  );

  // Right of Reply
  write(
    "right-of-reply",
    layout(
      "Right of Reply",
      `<h1>Right of Reply</h1>
      <p class="lede">Everyone we write about is asked to respond before we publish. Every response we receive is published here in full, and on the story it answers.</p>
      ${
        shownReplies.length
          ? shownReplies
              .map((r) => `<div class="reply"><h2>${esc(r.from)}, on <a href="/cases/${r.story}/">${esc(titleOf(r.story))}</a></h2><p class="meta">Received ${r.received}</p><a href="/cases/${r.story}/#right-of-reply">Read it in full on the story</a></div>`)
              .join("")
          : "<p>No responses received yet.</p>"
      }`,
      opts("/right-of-reply/"),
    ),
  );

  // Corrections
  write(
    "corrections",
    layout(
      "Corrections",
      `<h1>Corrections</h1>
      <p class="lede">When we get something wrong we say so: every correction, dated, here and on the story itself.</p>
      ${
        shownCorrections.length
          ? [...shownCorrections]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((c) => `<div class="correction"><h2><a href="/cases/${c.story}/#corrections">${esc(titleOf(c.story))}</a></h2><p class="meta">${c.date}</p></div>`)
              .join("")
          : "<p>No corrections yet.</p>"
      }`,
      opts("/corrections/"),
    ),
  );

  // Follow the Money
  write("follow-the-money", followTheMoney(opts("/follow-the-money/"), trackerBase, trackerData));

  // Explainers
  write("explainers", explainerIndex(explainers, opts("/explainers/")));
  for (const e of explainers) write(`explainers/${e.slug}`, explainerPage(e, explainers, opts("/explainers/")));

  // Editor's desk: preview only
  if (preview)
    write(
      "editor",
      editorDesk(stories, explainers, ctx, opts("/editor/"), trackerPage, (from) => earliestPublishDay(from, site.replyWaitWorkingDays, holidays), trackerData),
    );

  // How we work
  write(
    "standards",
    layout(
      "How we work",
      `<h1>How we work</h1>
      <p class="lede">We take sides. These are the rules we hold ourselves to while doing it.</p>
      <h2>Every fact has a source</h2>
      <p>Every factual claim in a story is numbered and linked to where it comes from: a record on the UK Political Interests Tracker, or an official document. Our build refuses to publish a story with an unsourced claim.</p>
      <h2>Opinion is marked</h2>
      <p>Our view is in boxes marked <strong>Opinion</strong>. Everything outside them is a sourced fact.</p>
      <h2>We don't invent motives or crimes</h2>
      <p>We only say someone broke rules or the law when an official body or a court has found that, and we name the finding. We say "the Standards Committee found…", not "X is corrupt".</p>
      <h2>Everyone gets to reply</h2>
      <p>Before we publish, we ask the people and organisations we write about to respond, and wait at least ${site.replyWaitWorkingDays} working days unless they reply sooner. Every response is published in full.</p>
      <h2>We correct mistakes in the open</h2>
      <p>Corrections are dated and shown on the story and on our <a href="/corrections/">corrections page</a>.</p>
      <h2>The tracker is neutral; we are not</h2>
      <p>Our facts come from the <a href="${trackerBase}">UK Political Interests Tracker</a>, which lists official records without taking positions. A link in the tracker shows that a record exists; it does not show that anything caused anything else. When we argue that it matters, that is our argument, not the tracker's. Some of the tracker's figures are incomplete (for example, not every public contract is on Contracts Finder), and we say so where it matters.</p>`,
      opts("/standards/"),
    ),
  );

  console.log(`${preview ? "Preview" : "Live"} site written to ${path.relative(process.cwd(), dist) || "dist"}: ${shown.length} stories.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
