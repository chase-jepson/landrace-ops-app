import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import {
  MyReportsTable,
  type MyReportsRow,
} from "@/components/compare/MyReportsTable";

function row(overrides: Partial<MyReportsRow> = {}): MyReportsRow {
  return {
    id: "run-1",
    created_at: "2026-05-06T12:00:00Z",
    status: "completed",
    store_name: "Example Store",
    store_city: "Springfield",
    store_state: "CA",
    ...overrides,
  };
}

describe("MyReportsTable", () => {
  it("renders an empty table layout when there are no rows", () => {
    render(<MyReportsTable rows={[]} />);
    // Header still present
    expect(screen.getByText("Date")).toBeInTheDocument();
    expect(screen.getByText("Store")).toBeInTheDocument();
    expect(screen.getByText("City")).toBeInTheDocument();
    expect(screen.getByText("State")).toBeInTheDocument();
    expect(screen.getByText("Status")).toBeInTheDocument();
    // Empty marker — table renders this when filters yield zero rows. The
    // unfiltered empty-state CTA lives in the page-level client wrapper.
    expect(
      screen.getByText(/no reports match these filters/i),
    ).toBeInTheDocument();
  });

  it("renders a completed run with separate store, city, state columns and a 'View report' link", () => {
    render(<MyReportsTable rows={[row({ id: "abc", status: "completed" })]} />);
    expect(screen.getByText("Example Store")).toBeInTheDocument();
    expect(screen.getByText("Springfield")).toBeInTheDocument();
    expect(screen.getByText("CA")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /View report/i });
    expect(link).toHaveAttribute(
      "href",
      "/market-scan/report/abc?tab=summary",
    );
  });

  it("links processing statuses to /processing/<id>", () => {
    render(
      <MyReportsTable
        rows={[
          row({ id: "p1", status: "reading" }),
          row({ id: "p2", status: "scoring" }),
          row({ id: "p3", status: "pending" }),
        ]}
      />,
    );
    const links = screen.getAllByRole("link", { name: /View progress/i });
    expect(links).toHaveLength(3);
    expect(links[0]).toHaveAttribute("href", "/market-scan/processing/p1");
  });

  it("renders failed and refunded with no link", () => {
    render(
      <MyReportsTable
        rows={[
          row({ id: "f1", status: "failed" }),
          row({ id: "r1", status: "refunded" }),
        ]}
      />,
    );
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Refunded")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /View/i })).toBeNull();
  });

  it("falls back gracefully when the store row was missing", () => {
    render(
      <MyReportsTable
        rows={[row({ store_name: null, store_city: null, store_state: null })]}
      />,
    );
    expect(screen.getByText("Unknown store")).toBeInTheDocument();
  });
});
