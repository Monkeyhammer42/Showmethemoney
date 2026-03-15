import { pgEnum } from "drizzle-orm/pg-core";

export const entityTypeEnum = pgEnum("entity_type", [
  "person",
  "organisation",
  "appg",
]);

export const sourceTypeEnum = pgEnum("source_type", [
  "register_of_interests",
  "electoral_commission",
  "companies_house",
  "parliamentary_record",
  "appg_register",
  "lobbying_register",
  "manual_entry",
  "other",
]);

export const reviewStatusEnum = pgEnum("review_status", [
  "unreviewed",
  "auto_ingested",
  "human_checked",
  "disputed",
  "corrected",
]);

export const recordTypeEnum = pgEnum("record_type", [
  "donation",
  "interest",
  "travel",
  "appg_officer",
  "appg_support",
]);

export const directnessEnum = pgEnum("directness", ["direct", "inferred"]);

export const confidenceBandEnum = pgEnum("confidence_band", [
  "low",
  "medium",
  "high",
]);

export const ingestionStatusEnum = pgEnum("ingestion_status", [
  "pending",
  "running",
  "completed",
  "failed",
]);

export const watchlistCheckFrequencyEnum = pgEnum("watchlist_check_frequency", [
  "hourly",
  "daily",
  "weekly",
  "monthly",
  "manual",
]);

export const relationTypeEnum = pgEnum("relation_type", [
  "donated_to",
  "received_donation_from",
  "has_interest_in",
  "officer_of",
  "supports_appg",
  "sponsored_travel_for",
  "lobbied_by",
  "associated_with",
]);
