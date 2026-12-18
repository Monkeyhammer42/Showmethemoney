/**
 * Parse the UK Parliament Members API biography response
 *   GET https://members-api.parliament.uk/api/Members/{id}/Biography
 * into flat Role rows. Pure function (no I/O) so it can be tested against fixtures.
 */

export type BiographyItem = {
  /** The live API returns 1 (Commons) / 2 (Lords); older docs show text. */
  house?: number | string | null;
  name?: string | null;
  id?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  additionalInfo?: string | null;
  additionalInfoLink?: string | null;
};

export type BiographyResponse = {
  value?: {
    governmentPosts?: BiographyItem[] | null;
    oppositionPosts?: BiographyItem[] | null;
    otherPosts?: BiographyItem[] | null;
    committeeMemberships?: BiographyItem[] | null;
    partyAffiliations?: BiographyItem[] | null;
    houseMemberships?: BiographyItem[] | null;
    representations?: BiographyItem[] | null;
  } | null;
};

export type ParsedRole = {
  roleKind:
    | "government_post"
    | "opposition_post"
    | "other_post"
    | "committee_membership"
    | "party_affiliation"
    | "house_membership";
  title: string;
  detail: string | null;
  house: string | null;
  startDate: string | null;
  endDate: string | null;
  externalId: string;
  sourceUrl: string;
};

const SECTIONS: Array<[keyof NonNullable<BiographyResponse["value"]>, ParsedRole["roleKind"]]> = [
  ["governmentPosts", "government_post"],
  ["oppositionPosts", "opposition_post"],
  ["otherPosts", "other_post"],
  ["committeeMemberships", "committee_membership"],
  ["partyAffiliations", "party_affiliation"],
  ["houseMemberships", "house_membership"],
];

/** "2019-12-12T00:00:00" → "2019-12-12"; invalid → null. */
export function toIsoDate(v: string | null | undefined): string | null {
  if (!v) return null;
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

export function houseLabel(h: number | string | null | undefined): string | null {
  if (h === 1 || h === "1") return "Commons";
  if (h === 2 || h === "2") return "Lords";
  if (typeof h === "string" && h.trim()) return h.trim();
  return null;
}

export function memberCareerUrl(memberId: number): string {
  return `https://members.parliament.uk/member/${memberId}/career`;
}

export function parseBiography(memberId: number, body: BiographyResponse): ParsedRole[] {
  const v = body?.value;
  if (!v) return [];
  const out: ParsedRole[] = [];
  const seen = new Set<string>();
  for (const [key, roleKind] of SECTIONS) {
    const items = (v[key] ?? []) as BiographyItem[];
    for (const it of items) {
      const title = (it?.name ?? "").trim();
      if (!title) continue;
      const startDate = toIsoDate(it.startDate);
      const endDate = toIsoDate(it.endDate);
      const itemId = it.id != null ? String(it.id) : title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const externalId = `members_api:${memberId}:${roleKind}:${itemId}:${startDate ?? "nodate"}`;
      if (seen.has(externalId)) continue;
      seen.add(externalId);
      let sourceUrl = memberCareerUrl(memberId);
      if (roleKind === "committee_membership" && it.id != null) {
        sourceUrl = `https://committees.parliament.uk/committee/${it.id}`;
      } else if (it.additionalInfoLink && /^https:\/\/[a-z0-9.-]*parliament\.uk\//i.test(it.additionalInfoLink)) {
        sourceUrl = it.additionalInfoLink;
      }
      out.push({
        roleKind,
        title,
        detail: (it.additionalInfo ?? "").trim() || null,
        house: houseLabel(it.house),
        startDate,
        endDate,
        externalId,
        sourceUrl,
      });
    }
  }
  return out;
}
