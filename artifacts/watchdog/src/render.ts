/** HTML for every page. Plain strings: no framework. */
import { marked } from "marked";
import { site } from "../site.config.ts";
import { trackerPage } from "./tracker.ts";
import { sourcesOf, type Commentary, type Correction, type Reply, type Source, type Story } from "./rules.ts";
import type { Readiness } from "./tracker.ts";

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function longDate(d: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

const STATUS_LABEL: Record<Story["status"], string> = {
  draft: "Draft",
  checked: "Checked against sources",
  "reply-requested": "Waiting for right of reply",
  published: "Published",
};

/** Markdown to HTML, with :::opinion blocks and [c1] claim markers. */
export function renderBody(md: string, claims: { id: string }[]): string {
  const order = new Map(claims.map((c, i) => [c.id, i + 1]));
  const withMarkers = md.replace(/\s?\[(c\d+)\]/g, (_m, id: string) => `<sup class="cite"><a href="#source-${id}" aria-label="Source ${order.get(id) ?? "?"}">[${order.get(id) ?? "?"}]</a></sup>`);
  const parts = withMarkers.split(/^:::opinion\s*$|^:::\s*$/m);
  return parts
    .map((part, i) =>
      i % 2 === 1
        ? `<div class="opinion"><p class="opinion-label">Opinion</p>${marked.parse(part, { async: false })}</div>`
        : (marked.parse(part, { async: false }) as string),
    )
    .join("\n");
}

export type PageOpts = { preview: boolean; readiness: Readiness; path: string };

export function layout(title: string, main: string, o: PageOpts, extraHead = ""): string {
  const nav: [string, string][] = [
    ["/", "Home"],
    ["/cases/", "Cases"],
    ["/late-again/", "Late Again"],
    ["/revolving-door/", "Revolving Door"],
    ["/follow-the-money/", "Follow the Money"],
    ["/explainers/", "Explainers"],
    ["/right-of-reply/", "Right of Reply"],
    ["/corrections/", "Corrections"],
    ["/standards/", "How we work"],
  ];
  const notReady = o.readiness.filter((r) => r.ok !== true);
  const banner = o.preview
    ? `<div class="preview-banner" role="note">
        <p><strong>Preview, not live.</strong> Drafts are shown here; going live is switched off. <a href="/editor/">Editor's desk</a>: what to do next with each story.</p>
        ${
          notReady.length
            ? `<p>The tracker's data fixes are not all in place yet:</p><ul>${notReady
                .map((r) => `<li>${esc(r.label)}: <strong>${r.ok === false ? "not yet" : "couldn't check"}</strong> (${esc(r.detail)})</li>`)
                .join("")}</ul>`
            : `<p>The tracker's data fixes are merged and applied.</p>`
        }
      </div>`
    : "";
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title === site.name ? site.name : `${title} | ${site.name}`)}</title>
${o.preview ? '<meta name="robots" content="noindex">' : ""}
<link rel="stylesheet" href="/style.css">
${extraHead}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="masthead">
${banner}
  <div class="wrap">
    <a class="brand" href="/">${esc(site.name)}</a>
    <p class="strap">${esc(site.strapline)}</p>
  </div>
  <nav aria-label="Sections"><ul class="wrap">${nav
    .map(([href, label]) => `<li><a href="${href}"${o.path === href ? ' aria-current="page"' : ""}>${label}</a></li>`)
    .join("")}</ul></nav>
</header>
<main id="main" class="wrap">
${main}
</main>
<footer class="wrap">
  <p><strong>${esc(site.name)} takes sides.</strong> Our stories argue a case. Every fact in them is linked to its source, opinion is marked as opinion, and everyone we write about is asked to respond before we publish.</p>
  <p>Facts come from the <a href="${site.trackerUrl}">UK Political Interests Tracker</a>, a separate, neutral site that lists official records. The tracker does not take positions and is not responsible for ours.</p>
  <p><a href="/standards/">How we work</a> · <a href="/corrections/">Corrections</a> · <a href="/right-of-reply/">Right of reply</a></p>
</footer>
<script src="/live.js" defer></script>
</body>
</html>`;
}

function storyMeta(s: Story, o: PageOpts, corrections: Correction[]): string {
  const bits: string[] = [];
  if (s.publishedOn) bits.push(`Published <time datetime="${s.publishedOn}">${longDate(s.publishedOn)}</time>`);
  if (corrections.length) bits.push(`<a href="#corrections">Corrected ${corrections.map((c) => longDate(c.date)).join(", ")}</a>`);
  if (o.preview && s.status !== "published") bits.unshift(`<span class="status status-${s.status}">${STATUS_LABEL[s.status]}</span>`);
  return bits.length ? `<p class="meta">${bits.join(" · ")}</p>` : "";
}

export function storyCard(s: Story, o: PageOpts, corrections: Correction[], big = false): string {
  return `<article class="card${big ? " card-big" : ""}">
    <h${big ? 2 : 3}><a href="/cases/${s.slug}/">${esc(s.title)}</a></h${big ? 2 : 3}>
    <p class="standfirst">${esc(s.standfirst)}</p>
    ${storyMeta(s, o, corrections.filter((c) => c.story === s.slug))}
  </article>`;
}

export function sourceLink(src: Source): string {
  if ("tracker" in src)
    return `<a href="${esc(trackerPage(src.tracker))}">Tracker: ${esc(src.tracker)}</a>${src.note ? ` <span class="note">(${esc(src.note)})</span>` : ""}`;
  return `<a href="${esc(src.url)}">${esc(src.title)}</a>${src.ruling ? ' <span class="tag">Official ruling</span>' : ""}`;
}

export function storyPage(s: Story, o: PageOpts & { replies: Reply[]; corrections: Correction[]; earliest: string | null }): string {
  const replies = o.replies.filter((r) => r.story === s.slug);
  const corrections = o.corrections.filter((c) => c.story === s.slug);
  const preview =
    o.preview && s.status !== "published"
      ? `<section class="editor" aria-labelledby="ed-h">
          <h2 id="ed-h">Editor's box (preview only)</h2>
          <p>Status: <strong>${STATUS_LABEL[s.status]}</strong>.</p>
          <p>Right-of-reply request: ${
            s.replyRequested
              ? `sent <strong>${longDate(s.replyRequested)}</strong> to ${esc(s.replyTo.join(", ") || "(no one listed)")}. ${
                  replies.length ? "A reply has arrived, so it can be published." : `Earliest publishing day with no reply: <strong>${longDate(o.earliest!)}</strong>.`
                }`
              : "<strong>not sent yet</strong>. It can't be published until it has been, and 5 working days have passed or a reply arrives."
          }</p>
          ${s.editorNotes.length ? `<ul>${s.editorNotes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
          ${
            s.claims.some((c) => sourcesOf(c).some((x) => "url" in x && x.needsCheck))
              ? `<p><strong>Sources still to confirm:</strong> ${s.claims
                  .filter((c) => sourcesOf(c).some((x) => "url" in x && x.needsCheck))
                  .map((c) => c.id)
                  .join(", ")}</p>`
              : ""
          }
        </section>`
      : "";
  const correctionTop = corrections.length
    ? `<p class="correction-flag"><strong>Corrected.</strong> This story was corrected on ${corrections.map((c) => longDate(c.date)).join(", ")}. <a href="#corrections">See what changed</a>.</p>`
    : "";
  const replyBox = replies.length
    ? replies
        .map(
          (r) => `<div class="reply"><h3>${esc(r.from)}, received ${longDate(r.received)}</h3><p class="note">Published in full.</p>${marked.parse(r.body, { async: false })}</div>`,
        )
        .join("")
    : s.replyRequested
      ? `<p>We asked ${esc(s.replyTo.join(", "))} to respond on ${longDate(s.replyRequested)}. No response had arrived when this was published. Any response we receive will be published here in full.</p>`
      : `<p>No right-of-reply request has been sent yet.</p>`;
  return `<article class="story">
    ${preview}
    <header>
      <p class="kicker">Case</p>
      <h1>${esc(s.title)}</h1>
      <p class="standfirst">${esc(s.standfirst)}</p>
      ${storyMeta(s, o, corrections)}
      ${correctionTop}
    </header>
    <div class="body">${renderBody(s.body, s.claims)}</div>
    <section aria-labelledby="src-h" class="sources">
      <h2 id="src-h">Sources for each fact</h2>
      <ol>${s.claims
        .map((c) => `<li id="source-${c.id}"><span class="claim">${esc(c.text)}</span><br>${sourcesOf(c).length ? sourcesOf(c).map(sourceLink).join("<br>") : "<strong>No source</strong>"}</li>`)
        .join("")}</ol>
    </section>
    <section aria-labelledby="reply-h" id="right-of-reply">
      <h2 id="reply-h">Right of reply</h2>
      ${replyBox}
    </section>
    ${
      corrections.length
        ? `<section aria-labelledby="corr-h" id="corrections"><h2 id="corr-h">Corrections</h2>${corrections
            .map((c) => `<div class="correction"><h3>${longDate(c.date)}</h3>${marked.parse(c.body, { async: false })}</div>`)
            .join("")}</section>`
        : ""
    }
  </article>`;
}

export function commentaryJson(items: Commentary[]): string {
  const data = items.map((c) => ({ about: c.about, date: c.date, html: renderBody(c.body, c.claims) }));
  return `<script type="application/json" id="commentary">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

export const trackerBase = site.trackerUrl;
