import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimelineAnalyticsV2 } from "@/components/TimelineAnalyticsV2";
import { fetchInputUrl } from "./fetchMockUrl";

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("TimelineAnalyticsV2", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("role-switching")) {
          return {
            ok: true,
            json: async () => ({
              buckets: [{ bucketKey: "2024-01", counts: { donation: 2, interest: 1 } }],
            }),
          };
        }
        if (url.includes("temporal-gaps")) {
          return {
            ok: true,
            json: async () => ({
              gaps: [
                {
                  recordType: "donation",
                  occurrences: 3,
                  largestGapDays: 120,
                  largestGap: { from: "2023-01-01", to: "2023-05-01" },
                  topGaps: [],
                },
              ],
            }),
          };
        }
        if (url.includes("timeline/combined")) {
          return { ok: true, json: async () => ({ events: [] }) };
        }
        if (url.includes("filing-behaviour")) {
          return {
            ok: true,
            json: async () => ({
              sampleCount: 4,
              medianLagDays: 5,
              buckets: { "0-1d": 1, "2-7d": 1, "8-30d": 1, "31d+": 1 },
            }),
          };
        }
        return { ok: false, status: 500, text: async () => "", json: async () => ({}) };
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders timeline analysis sections", async () => {
    render(
      <TimelineAnalyticsV2
        entityType="person"
        entityId={1}
        recordTypeFilter="all"
        timeWindowFilter="all"
      />,
      { wrapper: makeWrapper() },
    );
    await waitFor(
      () => {
        expect(screen.getByText(/How disclosure types stack up by period/i)).toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    expect(screen.getByText(/Timeline analysis — what you’re looking at/i)).toBeInTheDocument();
    expect(screen.getByText(/2024-01/)).toBeInTheDocument();
    expect(screen.getByText(/Median lag — when data landed/i)).toBeInTheDocument();
  });
});
