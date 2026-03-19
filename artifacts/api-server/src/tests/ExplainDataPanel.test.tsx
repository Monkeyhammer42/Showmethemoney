import * as React from "react";
import { render, screen } from "@testing-library/react";
import { Router } from "wouter";
import { describe, expect, it } from "vitest";
import ExplainDataPanel from "@/components/ExplainDataPanel";

describe("ExplainDataPanel", () => {
  it("renders heading and source links", () => {
    render(
      <Router>
        <ExplainDataPanel
          sources={[{ id: 42, name: "Demo register", url: "https://example.com/src" }]}
          note="Test note"
          confidenceDecay={{ label: "Freshness", level: "Medium" }}
        />
      </Router>,
    );
    expect(screen.getByRole("heading", { name: /Where does this come from/i })).toBeInTheDocument();
    expect(screen.getByText("Demo register")).toBeInTheDocument();
    expect(screen.getByText(/Test note/i)).toBeInTheDocument();
  });
});
