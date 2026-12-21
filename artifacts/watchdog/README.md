# Watchdog site (name to be decided)

An openly opinionated site that sits alongside the neutral UK Political Interests Tracker. The tracker
lists records; this site argues about them. The name, strapline and the "go live" switch are in
`site.config.ts`.

## The easy way: the Editor's desk

Open `/watchdog-preview/editor/` on the preview. For each story it shows the one next thing to do, a
checklist, a right-of-reply letter ready to copy, and buttons that open GitHub to edit a story, start a
new one from a template, save a reply or add a correction. All of it works on a phone.

If a change breaks a rule, the preview shows a page listing what's wrong, with an edit link for each.

## Explainers

Plain-English guides for readers live in `content/explainers/`. They use the same `claims` and `[c1]`
markers as stories, and the same checks. `order:` sets their order in the list.

## Writing a story

Each story is one file in `content/stories/`. The file name becomes the address
(`frank-hester-tpp.md` → `/cases/frank-hester-tpp/`).

The top of the file (between the `---` lines) lists:

- `title`, `standfirst`: headline and the line under it.
- `status`: `draft` → `checked` → `reply-requested` → `published`. Only `published` stories go on the live site.
- `replyTo`: who you asked to respond. `replyRequested`: the date you asked (YYYY-MM-DD).
- `publishedOn`: the publishing date.
- `editorNotes`: notes to yourself. Only shown in preview.
- `claims`: every fact in the story, each with an id (`c1`, `c2`, ...), the fact, and its `source`:
  - a tracker page: `tracker: records/18656`, `tracker: cross-checks/donors-suppliers`,
    `tracker: organisations/<slug>`, `tracker: people/<slug>` or `tracker: coverage`
  - or a document: `url:` and `title:`. Add `ruling: true` only for an official ruling or court finding.
    Add `needsCheck: true` until you've opened it and confirmed it says what the claim says.
  - several sources for one fact: put them in a list.

In the text, put the claim marker before the full stop: `TPP gave £15.3m [c1].` It becomes a numbered
link to the source.

Opinion goes in a box:

```
:::opinion
What we think.
:::
```

## What stops a story being built

The build fails, with a list of what's wrong, if:

- a claim has no source, or a tracker source doesn't exist on the tracker
- the text cites `[c9]` but there's no claim c9, or a claim is never cited
- a word stating a crime or motive (corrupt, bribe, fraud, lied, "in return for", "broke the rules", ...)
  is used in a sentence that doesn't cite an official ruling (`ruling: true`)
- a story marked `checked` or later still has a `needsCheck` source
- a story marked `reply-requested` or `published` has no `replyRequested` date or no `replyTo`
- a story marked `published` comes before 5 working days (weekends and UK bank holidays don't count)
  after the request, unless a reply has arrived

## Replies and corrections

- A reply: a file in `content/replies/` with `story:` (the story's file name), `from:` and `received:`.
  The text below is published in full on the story and listed on Right of Reply.
- A correction: a file in `content/corrections/` with `story:` and `date:`. Shown on the story (top and
  bottom) and on the Corrections page.
- Opinion notes on Late Again or Revolving Door entries: a file in `content/commentary/` with
  `section: late-again` or `revolving-door`, `about: records/<id>` or `people/<slug>`, and `date:`.

## Commands

```
pnpm --filter @workspace/watchdog preview     # build and open at http://localhost:4321
pnpm --filter @workspace/watchdog check       # run every check, build nothing
pnpm --filter @workspace/watchdog test
pnpm --filter @workspace/watchdog build:live  # refuses unless goLive is true and the tracker's fixes are in place
```

The site reads the tracker live. Late Again and Revolving Door load in the reader's browser, and the
build only checks that sources exist. No tracker data is copied into this site.
