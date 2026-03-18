import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

async function main() {
  console.log("Seeding UK Local Influence Tracker (Canterbury demo)...");

  // Clean existing demo data (Canterbury council and related)
  const existing = await prisma.council.findUnique({ where: { slug: "canterbury-city" } });
  if (existing) {
    await prisma.attendanceRecord.deleteMany({});
    await prisma.committeeMembership.deleteMany({});
    await prisma.registerOfInterest.deleteMany({});
    await prisma.relationshipEdge.deleteMany({});
    await prisma.planningApplication.deleteMany({});
    await prisma.postcode.deleteMany({});
    await prisma.meeting.deleteMany({});
    await prisma.ward.deleteMany({});
    await prisma.person.deleteMany({});
    await prisma.committee.deleteMany({});
    await prisma.sourceDocument.deleteMany({});
    await prisma.council.deleteMany({ where: { slug: "canterbury-city" } });
    await prisma.organisation.deleteMany({
      where: {
        slug: { in: ["abc-homes-ltd", "xyz-planning-consultants", "kent-property-group"] },
      },
    });
  }

  const council = await prisma.council.create({
    data: {
      name: "Canterbury City Council",
      slug: "canterbury-city",
      type: "district",
      region: "Kent",
      website: "https://www.canterbury.gov.uk",
    },
  });

  const wardNames = [
    "Herne Bay Central",
    "Herne Bay East",
    "Canterbury South",
    "Whitstable West",
    "Blean Forest",
  ];
  const wards = await Promise.all(
    wardNames.map((name) =>
      prisma.ward.create({
        data: { name, slug: slug(name), councilId: council.id },
      })
    )
  );

  const peopleData = [
    { name: "Jane Doe", party: "Conservative", wardIndex: 0 },
    { name: "Alex Khan", party: "Labour", wardIndex: 0 },
    { name: "John Smith", party: "Conservative", wardIndex: 1 },
    { name: "Maria Lopez", party: "Labour", wardIndex: 1 },
    { name: "Alan Davies", party: "Conservative", wardIndex: 2 },
    { name: "Sarah Green", party: "Green", wardIndex: 2 },
    { name: "David Brown", party: "Conservative", wardIndex: 3 },
    { name: "Emma Wilson", party: "Labour", wardIndex: 3 },
    { name: "James Taylor", party: "Conservative", wardIndex: 4 },
    { name: "Lisa Patel", party: "Labour", wardIndex: 4 },
  ];
  const people = await Promise.all(
    peopleData.map((p) =>
      prisma.person.create({
        data: {
          name: p.name,
          slug: slug(p.name),
          party: p.party,
          councilId: council.id,
          wardId: wards[p.wardIndex].id,
        },
      })
    )
  );

  const committees = await Promise.all([
    prisma.committee.create({
      data: {
        name: "Planning Committee",
        slug: "planning",
        councilId: council.id,
        type: "planning",
      },
    }),
    prisma.committee.create({
      data: {
        name: "Housing Committee",
        slug: "housing",
        councilId: council.id,
        type: "housing",
      },
    }),
    prisma.committee.create({
      data: {
        name: "Overview & Scrutiny",
        slug: "overview-scrutiny",
        councilId: council.id,
        type: "scrutiny",
      },
    }),
  ]);

  const planningCommittee = committees[0];
  const housingCommittee = committees[1];

  await Promise.all([
    prisma.committeeMembership.create({
      data: { personId: people[0].id, committeeId: planningCommittee.id, role: "Chair" },
    }),
    prisma.committeeMembership.create({
      data: { personId: people[1].id, committeeId: planningCommittee.id, role: "Member" },
    }),
    prisma.committeeMembership.create({
      data: { personId: people[2].id, committeeId: planningCommittee.id, role: "Member" },
    }),
    prisma.committeeMembership.create({
      data: { personId: people[3].id, committeeId: planningCommittee.id, role: "Member" },
    }),
    prisma.committeeMembership.create({
      data: { personId: people[4].id, committeeId: planningCommittee.id, role: "Member" },
    }),
    prisma.committeeMembership.create({
      data: { personId: people[0].id, committeeId: housingCommittee.id, role: "Member" },
    }),
    prisma.committeeMembership.create({
      data: { personId: people[1].id, committeeId: housingCommittee.id, role: "Chair" },
    }),
    prisma.committeeMembership.create({
      data: { personId: people[5].id, committeeId: housingCommittee.id, role: "Member" },
    }),
  ]);

  const orgs = await Promise.all([
    prisma.organisation.create({
      data: { name: "ABC Homes Ltd", slug: "abc-homes-ltd", type: "company" },
    }),
    prisma.organisation.create({
      data: { name: "XYZ Planning Consultants", slug: "xyz-planning-consultants", type: "company" },
    }),
    prisma.organisation.create({
      data: { name: "Kent Property Group", slug: "kent-property-group", type: "company" },
    }),
  ]);

  const sources = await Promise.all([
    prisma.sourceDocument.create({
      data: {
        title: "Register of Interests – Canterbury City Council (2025)",
        url: "https://example.gov.uk/register-2025",
        type: "register",
        councilId: council.id,
        publishedAt: new Date("2025-01-15"),
        excerpt: "Published register of members' interests.",
      },
    }),
    prisma.sourceDocument.create({
      data: {
        title: "Planning Committee minutes – February 2026",
        url: "https://example.gov.uk/minutes-feb-2026",
        type: "minutes",
        councilId: council.id,
        publishedAt: new Date("2026-02-20"),
        excerpt: "Minutes of the Planning Committee meeting.",
      },
    }),
    prisma.sourceDocument.create({
      data: {
        title: "Planning application 123/2026 – public notice",
        url: "https://example.gov.uk/planning-123-2026",
        type: "planning_notice",
        councilId: council.id,
        publishedAt: new Date("2026-01-10"),
        excerpt: "Application for residential development.",
      },
    }),
  ]);

  const registerSource = sources[0];
  const minutesSource = sources[1];

  const meetings = await Promise.all([
    prisma.meeting.create({
      data: {
        committeeId: planningCommittee.id,
        date: new Date("2026-02-15"),
        title: "Planning Committee",
        agendaUrl: "https://example.gov.uk/agenda-1",
        minutesUrl: "https://example.gov.uk/minutes-1",
        sourceDocumentId: minutesSource.id,
      },
    }),
    prisma.meeting.create({
      data: {
        committeeId: planningCommittee.id,
        date: new Date("2026-01-18"),
        title: "Planning Committee",
        agendaUrl: "https://example.gov.uk/agenda-2",
        minutesUrl: "https://example.gov.uk/minutes-2",
      },
    }),
    prisma.meeting.create({
      data: {
        committeeId: housingCommittee.id,
        date: new Date("2026-02-01"),
        title: "Housing Committee",
        agendaUrl: "https://example.gov.uk/agenda-h1",
      },
    }),
  ]);

  const planningMeeting = meetings[0];
  const membersPlanning = people.slice(0, 5);

  for (const meeting of meetings) {
    const committee = await prisma.committee.findUnique({
      where: { id: meeting.committeeId },
      include: { memberships: true },
    });
    if (!committee) continue;
    for (const m of committee.memberships) {
      const status = meeting.id === planningMeeting.id && m.personId === people[2].id ? "absent" : "present";
      await prisma.attendanceRecord.create({
        data: { meetingId: meeting.id, personId: m.personId, status },
      });
    }
  }

  await prisma.registerOfInterest.create({
    data: {
      personId: people[0].id,
      sourceDocumentId: registerSource.id,
      category: "employment",
      description: "Director of Kent Property Group",
      organisationId: orgs[2].id,
      declaredAt: new Date("2025-01-01"),
    },
  });
  await prisma.registerOfInterest.create({
    data: {
      personId: people[2].id,
      sourceDocumentId: registerSource.id,
      category: "employment",
      description: "Employment with XYZ Planning Consultants",
      organisationId: orgs[1].id,
      declaredAt: new Date("2025-01-01"),
    },
  });
  await prisma.registerOfInterest.create({
    data: {
      personId: people[4].id,
      sourceDocumentId: registerSource.id,
      category: "property",
      description: "Owner of property at 1 High Street",
      declaredAt: new Date("2025-01-01"),
    },
  });

  await prisma.relationshipEdge.create({
    data: {
      fromEntityType: "Person",
      fromEntityId: people[2].id,
      toEntityType: "Organisation",
      toEntityId: orgs[1].id,
      sourceDocumentId: registerSource.id,
      label: "employment",
      directness: "direct",
      fromPersonId: people[2].id,
      toOrganisationId: orgs[1].id,
    },
  });
  await prisma.relationshipEdge.create({
    data: {
      fromEntityType: "Person",
      fromEntityId: people[0].id,
      toEntityType: "Organisation",
      toEntityId: orgs[2].id,
      sourceDocumentId: registerSource.id,
      label: "director",
      directness: "direct",
      fromPersonId: people[0].id,
      toOrganisationId: orgs[2].id,
    },
  });

  const planningNotice = sources[2];
  await prisma.planningApplication.create({
    data: {
      ref: "123/2026",
      councilId: council.id,
      address: "Land at Seaside Road, Herne Bay",
      developerOrgId: orgs[0].id,
      committeeId: planningCommittee.id,
      status: "submitted",
      sourceDocumentId: planningNotice.id,
    },
  });

  const herneBayCentral = wards[0];
  const postcodes = ["CT6 5DL", "CT6 5DN", "CT65EQ"];
  for (const pc of postcodes) {
    await prisma.postcode.create({
      data: {
        postcode: pc.replace(/\s/g, "").toUpperCase(),
        wardId: herneBayCentral.id,
        councilId: council.id,
      },
    });
  }

  console.log("Seed complete: 1 council,", wards.length, "wards,", people.length, "councillors,");
  console.log(committees.length, "committees,", meetings.length, "meetings,", orgs.length, "organisations,");
  console.log(sources.length, "sources, 1 planning application,", postcodes.length, "postcodes.");
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
