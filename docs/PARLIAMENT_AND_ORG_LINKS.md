# Parliament.uk data & organisation links on profiles

## Shareholdings → company pages

- Interest records that include an `organisation_id` now return **organisation name + slug** on the person profile API.
- The **timeline** shows a line **Company:** (when `interest_type` contains “Shareholding”) or **Organisation:** with a link to `/organisation/{slug}`.
- **Insights / influence graph** previously dropped interests with **no cash amount** (typical for shareholdings). The query now keeps organisations linked via interest/travel even when `amount` is null, so those companies appear with a **“Declared interest (no cash total)”** label where appropriate.

## Live UK Parliament block

- `people.parliament_member_id` stores the **Members API biography id** (e.g. from [members.parliament.uk](https://members.parliament.uk) / Search API).
- `GET /api/people/:slug/parliament` proxies the UK Parliament **Members** and **Contact** endpoints (server-side; no API key).
- The person profile shows a **Parliament.uk** section when this id is set: portrait, party, house, constituency, membership dates, contact blocks, and a link to the official page.

### Seed demo

- `eleanor-whitfield` is seeded with `parliament_member_id = 5336` (Helen Maguire MP) so you can see live API data on `/person/eleanor-whitfield` after running seed.

### Database

After pulling schema changes:

```bash
pnpm --filter @workspace/db push
pnpm --filter @workspace/scripts seed
```

### Matching a real MP

1. Search: `GET https://members-api.parliament.uk/api/Members/Search?Name=Surname&take=5`
2. Set `parliament_member_id` on the matching `people` row (must be unique across rows).

### Not included (yet)

Written questions, voting record, EDMs, and spoken contributions are **not** imported; they would need extra ingestion jobs against Parliament’s other APIs or data.parliament.uk. The current work exposes **official biography + contact** in-product and links out to parliament.uk for everything else.
