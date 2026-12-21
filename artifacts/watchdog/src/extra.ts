/**
 * Explainers, Follow the Money, the editor's desk (preview only) and the problems page.
 */
import { site } from "../site.config.ts";
import { esc, layout, longDate, renderBody, sourceLink, type PageOpts } from "./render.ts";
import { sourcesOf, storyProgress, type CheckContext, type Explainer, type Problem, type Story } from "./rules.ts";

const REPO = `https://github.com/${site.trackerRepo}`;
const CONTENT = "artifacts/watchdog/content";
export const editLink = (dir: string, slug: string) => `${REPO}/edit/master/${CONTENT}/${dir}/${slug}.md`;
export const newFileLink = (dir: string, filename: string, value: string) =>
  `${REPO}/new/master/${CONTENT}/${dir}?filename=${encodeURIComponent(filename)}&value=${encodeURIComponent(value)}`;

/* ---------------- explainers ---------------- */

export function explainerIndex(list: Explainer[], o: PageOpts): string {
  return layout(
    "Explainers",
    `<h1>Explainers</h1>
    <p class="lede">The rules behind our stories, in plain English. Start with <a href="/explainers/start-here/">how to read this site</a>.</p>
    <ol class="explainer-list">${list
      .map((e) => `<li><a href="/explainers/${e.slug}/"><strong>${esc(e.title)}</strong></a><br><span>${esc(e.summary)}</span></li>`)
      .join("")}</ol>`,
    o,
  );
}

export function explainerPage(e: Explainer, list: Explainer[], o: PageOpts): string {
  const i = list.findIndex((x) => x.slug === e.slug);
  const next = list[i + 1];
  return layout(
    e.title,
    `<article class="story">
      <header><p class="kicker">Explainer</p><h1>${esc(e.title)}</h1><p class="standfirst">${esc(e.summary)}</p></header>
      <div class="body">${renderBody(e.body, e.claims)}</div>
      <section aria-labelledby="src-h" class="sources"><h2 id="src-h">Sources</h2><ol>${e.claims
        .map((c) => `<li id="source-${c.id}"><span class="claim">${esc(c.text)}</span><br>${sourcesOf(c).map(sourceLink).join("<br>")}</li>`)
        .join("")}</ol></section>
      ${next ? `<p class="next-link">Next: <a href="/explainers/${next.slug}/">${esc(next.title)}</a></p>` : `<p class="next-link"><a href="/explainers/">All explainers</a></p>`}
    </article>`,
    o,
  );
}

/** A short "what is this?" box linking to an explainer, for the top of a section page. */
export function helpBox(text: string, explainer: string, linkText: string): string {
  return `<div class="help"><p><strong>New to this?</strong> ${text} <a href="/explainers/${explainer}/">${linkText}</a></p></div>`;
}

/* ---------------- follow the money ---------------- */

export function followTheMoney(o: PageOpts, trackerBase: string, head: string): string {
  return layout(
    "Follow the Money",
    `<h1>Follow the Money</h1>
    <p class="lede">Organisations that gave money to a party or politician and also won public contracts.</p>
    ${helpBox("Donations and contracts are recorded in different places. We put them side by side.", "public-contracts", "How public contracts are published")}
    <p class="note">Live from the tracker's <a href="${trackerBase}/cross-checks/donors-suppliers">donors with public contracts check</a>. Contract totals only count contracts with a value stated on Contracts Finder, so they are a minimum, not the full amount. Being on this list shows that both kinds of record exist. It is not evidence that one led to the other.</p>
    <form class="filter" role="search" onsubmit="return false">
      <label for="ftm-q">Find an organisation or party</label>
      <input id="ftm-q" type="search" data-filter-for="ftm" autocomplete="off">
    </form>
    <p class="meta" data-ftm-summary aria-live="polite"></p>
    <div data-ftm><p>Loading from the tracker…</p></div>
    <noscript><p>Turn on JavaScript to load the list, or <a href="${trackerBase}/cross-checks/donors-suppliers">see it on the tracker</a>.</p></noscript>`,
    o,
    head,
  );
}

/* ---------------- editor's desk (preview only) ---------------- */

/** A right-of-reply letter listing every fact, ready to copy into an email. */
export function replyLetter(s: Story, deadline: string, trackerPage: (p: string) => string): string {
  const facts = s.claims
    .map((c, i) => {
      const src = sourcesOf(c)
        .map((x) => ("tracker" in x ? trackerPage(x.tracker) : x.url))
        .join("\n     ");
      return `${i + 1}. ${c.text}\n   Source: ${src}`;
    })
    .join("\n\n");
  return `Subject: Request for comment: ${s.title}

Dear ${s.replyTo.join(" / ") || "[name]"},

I am writing from ${site.name}. We are preparing to publish an article that concerns you. Before we publish, we want to give you the chance to respond.

The article will say the following facts, each based on the source shown:

${facts}

The article will also include our opinion, clearly marked as opinion, that the rules on political donations should change.

If any of these facts is wrong or missing context, please tell us, with any evidence, by ${longDate(deadline)}. We will publish your response in full alongside the article, and we will correct anything shown to be wrong.

If we don't hear from you by then, the article will say that we asked and had no response. Any response that arrives later will still be published in full.

Yours sincerely,

[your name]
${site.name}`;
}

export const STORY_TEMPLATE = `---
# The headline. Keep it punchy, but it must be true.
title: "Headline here"
# The line under the headline.
standfirst: "One or two sentences saying what the story shows and why it matters."
# draft -> checked -> reply-requested -> published
status: draft
# Who you will ask to respond (people, companies, parties).
replyTo:
  - "Name of person or organisation"
# The date you sent the right-of-reply letter, like 2027-01-15. Leave null until sent.
replyRequested: null
publishedOn: null
# Notes to yourself. Only shown in the preview.
editorNotes:
  - "What still needs checking"
# Every fact in the story, with where it comes from.
claims:
  - id: c1
    text: "The fact, written out in full."
    source:
      # A tracker record: open it on the tracker and copy the number from the address.
      tracker: records/12345
  - id: c2
    text: "A fact from an official document."
    source:
      url: "https://www.gov.uk/..."
      title: "What the document is, who published it, and the date"
      # Remove this line once you have opened the link and checked it says this.
      needsCheck: true
---

Write the story here. Put the fact's marker before the full stop, like this [c1].

Everything outside an opinion box must be a sourced fact [c2].

:::opinion
What we think goes in here. It can be strong, but don't say anyone committed a crime or had a
motive unless an official ruling or a court said so, and you cite it.
:::
`;

export function editorDesk(
  stories: Story[],
  explainers: Explainer[],
  ctx: CheckContext,
  o: PageOpts,
  trackerPage: (p: string) => string,
  deadlineFrom: (from: string) => string,
  head: string,
): string {
  const cards = stories
    .map((s) => {
      const { steps, next } = storyProgress(s, ctx, []);
      const deadline = deadlineFrom(s.replyRequested ?? ctx.today);
      const letter = replyLetter(s, deadline, trackerPage);
      return `<section class="desk-story" aria-labelledby="desk-${s.slug}">
        <h2 id="desk-${s.slug}"><a href="/cases/${s.slug}/">${esc(s.title)}</a></h2>
        <p class="desk-next"><strong>Next step:</strong> ${esc(next)}</p>
        <ol class="checklist">${steps.map((st) => `<li class="${st.done ? "done" : "todo"}"><span class="tick" aria-hidden="true">${st.done ? "✓" : "○"}</span> <span class="visually-hidden">${st.done ? "Done:" : "To do:"}</span> ${esc(st.text)}</li>`).join("")}</ol>
        <p><a class="button" href="${editLink("stories", s.slug)}">Edit this story on GitHub</a></p>
        <details><summary>Right-of-reply letter (ready to copy)</summary>
          <p class="note">Copy this into an email to each person in replyTo. The deadline is ${site.replyWaitWorkingDays} working days from ${s.replyRequested ? "the day you sent it" : "today"}: ${longDate(deadline)}. After sending, set <code>status: reply-requested</code> and <code>replyRequested: ${ctx.today}</code>.</p>
          <label for="letter-${s.slug}" class="visually-hidden">Letter for ${esc(s.title)}</label>
          <textarea id="letter-${s.slug}" rows="18" readonly>${esc(letter)}</textarea>
          <p><button type="button" class="button" data-copy="letter-${s.slug}">Copy letter</button> <span data-copied="letter-${s.slug}" aria-live="polite"></span></p>
        </details>
        <details><summary>Got a reply? Save it</summary>
          <p>Every reply is published in full. Make a new file in <code>content/replies/</code> with the reply pasted underneath:</p>
          <p><a class="button" href="${newFileLink("replies", `${s.slug}-reply.md`, `---\nstory: ${s.slug}\nfrom: "Who it is from"\nreceived: ${ctx.today}\n---\n\nPaste the reply here, in full, exactly as received.\n`)}">Add a reply on GitHub</a></p>
        </details>
        <details><summary>Need to correct it after publishing?</summary>
          <p>Corrections are dated and shown on the story and on the Corrections page. Fix the story text, then add a correction note saying what changed:</p>
          <p><a class="button" href="${newFileLink("corrections", `${s.slug}-${ctx.today}.md`, `---\nstory: ${s.slug}\ndate: ${ctx.today}\n---\n\nThis story said X. That was wrong: it should have said Y. We have corrected it.\n`)}">Add a correction on GitHub</a></p>
        </details>
      </section>`;
    })
    .join("");
  return layout(
    "Editor's desk",
    `<h1>Editor's desk</h1>
    <p class="lede">Where each story is up to and what to do next. This page is only in the preview.</p>
    <div class="help">
      <h2>How editing works</h2>
      <ol>
        <li>Each story is a file on GitHub. Press <strong>Edit this story on GitHub</strong>, make your change, then press <strong>Commit changes</strong>. You can do this on your phone.</li>
        <li>GitHub then checks the story against the rules. You'll see a green tick, or a red cross that tells you what's wrong.</li>
        <li>About 5 minutes later, the preview updates. If a story breaks a rule, the preview shows a page listing the problems instead, so nothing wrong goes out.</li>
      </ol>
      <p><a class="button" href="${newFileLink("stories", "new-story-name.md", STORY_TEMPLATE)}">Start a new story on GitHub</a> <span class="note">Opens a new file with the template filled in. Change the file name to a few words joined by dashes, like <code>donor-x-contracts.md</code>. That becomes the address.</span></p>
      <p class="note">Writing rules: every fact needs a source and a marker like [c1]. Opinion goes between <code>:::opinion</code> and <code>:::</code>. Words like "corrupt", "bribe", "fraud", "lied" or "in return for" are only allowed in a sentence citing an official ruling or court finding.</p>
    </div>
    ${cards || "<p>No stories yet.</p>"}
    <section aria-labelledby="leads-h">
      <h2 id="leads-h">Leads</h2>
      <p class="note">Possible stories from the tracker's data, loaded live. They are starting points, not findings: open every record and check it before writing anything.</p>
      <div data-leads><p>Loading from the tracker…</p></div>
    </section>
    <section aria-labelledby="exp-h">
      <h2 id="exp-h">Explainers</h2>
      <ul>${explainers.map((e) => `<li><a href="/explainers/${e.slug}/">${esc(e.title)}</a> · <a href="${editLink("explainers", e.slug)}">edit</a></li>`).join("")}</ul>
    </section>`,
    o,
    head,
  );
}

/* ---------------- problems page ---------------- */

/** Shown in place of the preview when a story breaks a rule, so you can see what to fix from your phone. */
export function problemsPage(problems: Problem[], o: PageOpts): string {
  const fileOf = (p: Problem) => (p.story.includes("/") ? p.story : `stories/${p.story}`);
  return layout(
    "Something needs fixing",
    `<h1>Something needs fixing</h1>
    <p class="lede">The preview wasn't updated because ${problems.length === 1 ? "a story breaks a rule" : `${problems.length} things break the rules`}. Fix ${problems.length === 1 ? "it" : "them"} and the preview comes back about 5 minutes later.</p>
    <ol class="problems">${problems
      .map((p) => {
        const f = fileOf(p).replace(/\.md$/, "");
        const [dir, slug] = f.split("/");
        const link = dir && slug && !p.story.startsWith("(") ? ` <a href="${editLink(dir, slug)}">Edit ${esc(f)}.md on GitHub</a>` : "";
        return `<li><strong>${esc(p.story)}</strong>: ${esc(p.detail)}.${link}</li>`;
      })
      .join("")}</ol>`,
    o,
  );
}
