import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { PatternsPanel } from "@/components/PatternsPanel";
import { fetchInputUrl } from "./fetchMockUrl";

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <Router>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </Router>
    );
  };
}

describe("PatternsPanel", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("same-day")) {
          return {
            ok: true,
            json: async () => ({
              clusters: [
                {
                  dateKey: "2024-06-15",
                  count: 2,
                  recordIds: [1, 2],
                  evidence: { high: 2, medium: 0, low: 0 },
                },
              ],
            }),
          };
        }
        if (url.includes("burst-activity")) {
          return {
            ok: true,
            json: async () => ({
              peakWindows: [
                {
                  windowStart: "2024-06-01",
                  windowEnd: "2024-06-30",
                  count: 3,
                  recordIds: [1, 2, 3],
                  evidence: { high: 3, medium: 0, low: 0 },
                },
              ],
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

  it("renders same-day and burst sections after fetch", async () => {
    render(
      <PatternsPanel
        entityType="person"
        entityId={1}
        recordTypeFilter="donation"
        timeWindowFilter="all"
      />,
      { wrapper: makeWrapper() },
    );
    await waitFor(() => {
      expect(screen.getByText(/3 records between 2024-06-01 and 2024-06-30/)).toBeInTheDocument();
    });
    expect(screen.getByText("When disclosures bunch together")).toBeInTheDocument();
    expect(screen.getByText(/2024-06-15/)).toBeInTheDocument();
    expect(screen.getByText(/30-day windows with the most records/i)).toBeInTheDocument();
    expect(screen.getByText(/3 records between 2024-06-01 and 2024-06-30/)).toBeInTheDocument();
  });
});
