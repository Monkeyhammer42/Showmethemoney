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

export type ParliamentVote = {
  id: number;
  date: string | null;
  title: string;
  divisionNumber: number | null;
  numberInFavour: number | null;
  numberAgainst: number | null;
  voted: "Aye" | "No" | "Teller" | "Unknown";
  linkUrl: string | null;
};

export type ParliamentWrittenQuestion = {
  id: number;
  uin: string | null;
  heading: string | null;
  dateTabled: string | null;
  dateAnswered: string | null;
  answeringBody: string | null;
  questionText: string | null;
  answerText: string | null;
  linkUrl: string | null;
};

export type ParliamentContribution = {
  debateId: number | null;
  debateTitle: string | null;
  sittingDate: string | null;
  section: string | null;
  house: string | null;
  speechCount: number;
  questionCount: number;
  interventionCount: number;
  statementsCount: number;
  totalContributions: number;
  linkUrl: string | null;
};

export type ParliamentEdm = {
  id: number;
  number: string | null;
  title: string | null;
  dateTabled: string | null;
  sponsorsCount: number;
  linkUrl: string | null;
};

export type ParliamentPresenceMetrics = {
  votesSampleCount: number;
  ayeCount: number;
  noCount: number;
  tellerCount: number;
  contributionsSampleCount: number;
  interventionsSampleCount: number;
  questionsSampleCount: number;
  statementsSampleCount: number;
  mostRecentVoteDate: string | null;
  mostRecentContributionDate: string | null;
};

export type ParliamentMemberActivity = {
  synopsis: string | null;
  votes: ParliamentVote[];
  writtenQuestions: ParliamentWrittenQuestion[];
  contributions: ParliamentContribution[];
  edms: ParliamentEdm[];
  presence: ParliamentPresenceMetrics;
};

function pickString(v: unknown): string | null {
  if (typeof v === "string" && v.trim()) return v.trim();
  return null;
}

function pickNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return null;
}

function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

async function fetchMembersEndpointJson(path: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${BASE}${path}`, { headers: { Accept: "application/json" } });
  if (!res.ok) return null;
  const json = (await res.json()) as unknown;
  if (json && typeof json === "object") return json as Record<string, unknown>;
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

export async function fetchParliamentMemberActivity(
  memberId: number,
  house: 1 | 2,
): Promise<ParliamentMemberActivity> {
  const [synopsisRes, votesRes, questionsRes, contribRes, edmsRes] = await Promise.all([
    fetchMembersEndpointJson(`/Members/${memberId}/Synopsis`),
    fetchMembersEndpointJson(`/Members/${memberId}/Voting?house=${house}&page=1`),
    fetchMembersEndpointJson(`/Members/${memberId}/WrittenQuestions?page=1`),
    fetchMembersEndpointJson(`/Members/${memberId}/ContributionSummary?page=1`),
    fetchMembersEndpointJson(`/Members/${memberId}/Edms?page=1`),
  ]);

  const synopsisRaw =
    typeof synopsisRes === "string"
      ? synopsisRes
      : synopsisRes != null && typeof synopsisRes.value === "string"
        ? synopsisRes.value
        : null;
  const synopsis = pickString(synopsisRaw);

  const votes = asArray<Record<string, unknown>>(votesRes?.items).map((item) => {
    const value = (item.value ?? {}) as Record<string, unknown>;
    const linkUrl = asArray<Record<string, unknown>>(item.links).find((l) => l.rel === "self")?.href;
    const inAye = Boolean(value.inAffirmativeLobby);
    const inNo = Boolean(value.inNegativeLobby);
    const isTeller = Boolean(value.actedAsTeller);
    const voted: ParliamentVote["voted"] = isTeller ? "Teller" : inAye ? "Aye" : inNo ? "No" : "Unknown";
    return {
      id: pickNumber(value.id) ?? 0,
      date: pickString(value.date),
      title: pickString(value.title) ?? "Division",
      divisionNumber: pickNumber(value.divisionNumber),
      numberInFavour: pickNumber(value.numberInFavour),
      numberAgainst: pickNumber(value.numberAgainst),
      voted,
      linkUrl: pickString(linkUrl),
    };
  });

  const writtenQuestions = asArray<Record<string, unknown>>(questionsRes?.items).map((item) => {
    const value = (item.value ?? {}) as Record<string, unknown>;
    const answeringBody = (value.answeringBody ?? {}) as Record<string, unknown>;
    const linkUrl = asArray<Record<string, unknown>>(item.links).find((l) => l.rel === "self")?.href;
    return {
      id: pickNumber(value.id) ?? 0,
      uin: pickString(value.uin),
      heading: pickString(value.heading),
      dateTabled: pickString(value.dateTabled),
      dateAnswered: pickString(value.dateAnswered),
      answeringBody: pickString(answeringBody.name) ?? pickString(answeringBody.shortName),
      questionText: pickString(value.questionText),
      answerText: pickString(value.answerText),
      linkUrl: pickString(linkUrl),
    };
  });

  const contributions = asArray<Record<string, unknown>>(contribRes?.items).map((item) => {
    const value = (item.value ?? {}) as Record<string, unknown>;
    const linkUrl = asArray<Record<string, unknown>>(item.links).find((l) => l.rel === "self")?.href;
    return {
      debateId: pickNumber(value.debateId),
      debateTitle: pickString(value.debateTitle),
      sittingDate: pickString(value.sittingDate),
      section: pickString(value.section),
      house: pickString(value.house),
      speechCount: pickNumber(value.speechCount) ?? 0,
      questionCount: pickNumber(value.questionCount) ?? 0,
      interventionCount: pickNumber(value.interventionCount) ?? 0,
      statementsCount: pickNumber(value.statementsCount) ?? 0,
      totalContributions: pickNumber(value.totalContributions) ?? 0,
      linkUrl: pickString(linkUrl),
    };
  });

  const edms = asArray<Record<string, unknown>>(edmsRes?.items).map((item) => {
    const value = (item.value ?? {}) as Record<string, unknown>;
    const linkUrl = asArray<Record<string, unknown>>(item.links).find((l) => l.rel === "self")?.href;
    return {
      id: pickNumber(value.id) ?? 0,
      number: pickString(value.number),
      title: pickString(value.title),
      dateTabled: pickString(value.dateTabled),
      sponsorsCount: pickNumber(value.sponsorsCount) ?? 0,
      linkUrl: pickString(linkUrl),
    };
  });

  const presence: ParliamentPresenceMetrics = {
    votesSampleCount: votes.length,
    ayeCount: votes.filter((v) => v.voted === "Aye").length,
    noCount: votes.filter((v) => v.voted === "No").length,
    tellerCount: votes.filter((v) => v.voted === "Teller").length,
    contributionsSampleCount: contributions.reduce((acc, c) => acc + c.totalContributions, 0),
    interventionsSampleCount: contributions.reduce((acc, c) => acc + c.interventionCount, 0),
    questionsSampleCount: contributions.reduce((acc, c) => acc + c.questionCount, 0),
    statementsSampleCount: contributions.reduce((acc, c) => acc + c.statementsCount, 0),
    mostRecentVoteDate: votes[0]?.date ?? null,
    mostRecentContributionDate: contributions[0]?.sittingDate ?? null,
  };

  return {
    synopsis,
    votes,
    writtenQuestions,
    contributions,
    edms,
    presence,
  };
}
