import React from "react";
import { useParams } from "wouter";
import { useGetPersonBySlug, getGetPersonBySlugQueryKey } from "@workspace/api-client-react";
import { Container, ProfileHeader, TimelineList, EmptyState } from "@/components/shared";
import { formatPersonSubtitle, formatMoney } from "@/lib/format";
import { Loader2, AlertCircle, CalendarClock } from "lucide-react";

export default function PersonProfile() {
  const params = useParams();
  const slug = params.slug || "";
  
  const { data: person, isLoading, isError } = useGetPersonBySlug(slug, {
    query: { queryKey: getGetPersonBySlugQueryKey(slug), enabled: slug.length > 0 }
  });

  if (isLoading) {
    return (
      <Container className="py-20 flex flex-col items-center justify-center text-muted-foreground">
        <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
        <p>Loading profile...</p>
      </Container>
    );
  }

  if (isError || !person) {
    return (
      <Container className="py-20">
        <EmptyState 
          icon={AlertCircle}
          title="Profile not found" 
          description={`We couldn't find a record for the person slug: "${slug}". They may not be in our database.`} 
        />
      </Container>
    );
  }

  const subtitle = formatPersonSubtitle(person.party, person.chamber, person.constituency);
  
  // Calculate stats to display
  const stats = [
    { label: "Total Records", value: person.summaryStats.totalRecords },
    { label: "Donations", value: person.summaryStats.totalDonations },
    { label: "Interests", value: person.summaryStats.totalInterests },
    { label: "Travel", value: person.summaryStats.totalTravel },
  ];

  return (
    <>
      <ProfileHeader 
        title={person.name}
        subtitle={subtitle}
        stats={stats}
      />
      
      <Container className="pb-24">
        <div className="flex items-center justify-between mb-8 pb-4 border-b border-border">
          <h2 className="text-2xl font-serif font-bold text-foreground flex items-center gap-2">
            <CalendarClock className="w-6 h-6 text-primary" /> Record Timeline
          </h2>
          <span className="text-sm font-medium text-muted-foreground">Sorted chronologically</span>
        </div>
        
        <TimelineList records={person.records} />
      </Container>
    </>
  );
}
