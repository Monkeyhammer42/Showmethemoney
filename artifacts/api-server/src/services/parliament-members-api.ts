/**
 * UK Parliament Members API (read-only, no key required).
 * https://members-api.parliament.uk/index.html
 */

const BASE = "https://members-api.parliament.uk/api";

export type ParliamentMemberSummary = {
  parliamentMemberId: number;
  displayName: string;
  nameListAs: string | null;
  party: string | null;
  house: string | null;
  constituency: string | null;
  membershipFrom: string | null;
  membershipEnd: string | null;
  isCurrentMember: boolean;
  thumbnailUrl: string | null;
  portraitUrl: string | null;
  /** Canonical page on parliament.uk when available */
  webUrl: string | null;
  biography: string | null;
  contacts: Array<{ type: string; text: string }>;
};

function pickString(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  return null;
}

/** Best-effort mapping — API shape may evolve */
export async function fetchParliamentMemberSummary(memberId: number): Promise<ParliamentMemberSummary | null> {
  const [memberRes, contactRes] = await Promise.all([
    fetch(`${BASE}/Members/${memberId}`, { headers: { Accept: "application/json" } }),
    fetch(`${BASE}/Members/${memberId}/Contact`, { headers: { Accept: "application/json" } }),
  ]);

  if (!memberRes.ok) return null;

  const memberJson = (await memberRes.json()) as { value?: Record<string, unknown> };
  const value = memberJson.value;
  if (!value || typeof value !== "object") return null;

  const nameDisplayAs = pickString(value.nameDisplayAs) ?? pickString(value.nameListAs) ?? "Member";
  const nameListAs = pickString(value.nameListAs);
  const latestParty = value.latestParty as { name?: string } | undefined;
  const party = latestParty?.name ? String(latestParty.name) : null;

  const houseMem = value.latestHouseMembership as Record<string, unknown> | undefined;
  const houseObj = houseMem?.membershipHouse as { name?: string } | undefined;
  const houseNum = typeof houseMem?.house === "number" ? houseMem.house : null;
  const house =
    houseObj?.name != null
      ? String(houseObj.name)
      : houseNum === 1
        ? "House of Commons"
        : houseNum === 2
          ? "House of Lords"
          : null;

  const represented = houseMem?.membershipRepresented as Array<{ name?: string }> | undefined;
  const constituencyFromRepresented = represented?.[0]?.name ? String(represented[0].name) : null;
  /** API often puts constituency name in `membershipFrom` (string), dates in membershipStartDate / membershipEndDate */
  const membershipFromRaw = houseMem?.membershipFrom;
  const constituencyFromMembership =
    typeof membershipFromRaw === "string" && membershipFromRaw && !/^\d{4}-\d{2}-\d{2}/.test(membershipFromRaw)
      ? membershipFromRaw
      : null;
  const constituency = constituencyFromRepresented ?? constituencyFromMembership;

  const membershipFrom = houseMem?.membershipStartDate
    ? String(houseMem.membershipStartDate)
    : typeof membershipFromRaw === "string" && /^\d{4}-\d{2}-\d{2}/.test(membershipFromRaw)
      ? membershipFromRaw
      : null;
  const membershipEnd = houseMem?.membershipEndDate ? String(houseMem.membershipEndDate) : null;
  const status = houseMem?.membershipStatus as { statusDescription?: string } | undefined;
  const isCurrentMember = (status?.statusDescription ?? "").toLowerCase().includes("current");

  const thumbnailUrl = pickString(value.thumbnailUrl);
  const portraitUrl = pickString(value.portraitUrl);

  const links = value.links as Array<{ rel?: string; href?: string }> | undefined;
  const selfLink = links?.find((l) => l.rel === "self");
  const webUrl = selfLink?.href ? String(selfLink.href) : `https://members.parliament.uk/member/${memberId}/contact`;

  const biography = pickString(value.biography);

  const contacts: Array<{ type: string; text: string }> = [];
  if (contactRes.ok) {
    try {
      const contactJson = (await contactRes.json()) as { value?: Array<Record<string, unknown>> };
      const items = contactJson.value;
      if (Array.isArray(items)) {
        for (const c of items) {
          const type = pickString(c.type) ?? "Contact";
          const line1 = pickString(c.line1);
          const line2 = pickString(c.line2);
          const line3 = pickString(c.line3);
          const line4 = pickString(c.line4);
          const line5 = pickString(c.line5);
          const postcode = pickString(c.postcode);
          const email = pickString(c.email);
          const phone = pickString(c.phone);
          const parts = [line1, line2, line3, line4, line5, postcode, email, phone].filter(Boolean);
          if (parts.length) contacts.push({ type, text: parts.join("\n") });
        }
      }
    } catch {
      /* ignore malformed contact payload */
    }
  }

  return {
    parliamentMemberId: memberId,
    displayName: nameDisplayAs,
    nameListAs,
    party,
    house,
    constituency,
    membershipFrom,
    membershipEnd,
    isCurrentMember,
    thumbnailUrl,
    portraitUrl,
    webUrl,
    biography,
    contacts,
  };
}
