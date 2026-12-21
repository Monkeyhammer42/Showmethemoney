/**
 * Everything about the site's identity in one place. Change the name here and it changes everywhere.
 */
export const site = {
  /** The site's name. To be decided. */
  name: "[SITE NAME]",
  /** One line under the name on every page. */
  strapline: "Following the money in British politics. And saying what we think.",
  /** The neutral tracker this site reads from. Its data is never copied here. */
  trackerUrl: "https://uk-political-tracker.onrender.com",
  /**
   * Leave false until you decide to go live. While false, `pnpm build:live` refuses to run and every
   * build is a preview with a banner.
   */
  goLive: false,
  /** Working days to wait after a right-of-reply request before a story can be published (unless a reply arrives). */
  replyWaitWorkingDays: 5,
  /** The tracker's GitHub repo, used to check that its data fixes are merged and have run on the live data. */
  trackerRepo: "Monkeyhammer42/Showmethemoney",
  /** The commit holding the tracker's date, duplicate-donor and coverage fixes. */
  trackerFixesCommit: "5406f45",
} as const;
