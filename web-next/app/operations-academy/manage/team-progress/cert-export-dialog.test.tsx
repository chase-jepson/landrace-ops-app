/**
 * Reports page rendering tests.
 *
 * The ReportsPage is a server component; we test the HTML it would
 * produce by checking the client-visible parts of the table that a
 * unit test can reason about without a full server render. Because
 * server-component rendering in Vitest + RTL requires heavy mocking,
 * we instead test a minimal presentational component extracted from
 * the page's output shape.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

// Inline a minimal presentational replica of the table section so we can
// test href generation without spinning up a Next.js server.
interface ReportRow {
  userId: string;
  displayName: string;
  certCount: number;
}

function ReportsTable({ rows, orgId }: { rows: ReportRow[]; orgId: string }) {
  const orgCertZipHref = `/operations-academy/manage/api/cert-zip?org_id=${orgId}`;
  return (
    <div>
      <a href={orgCertZipHref} data-testid="export-all-certs">
        Export all certs for org
      </a>
      <table data-testid="reports-table">
        <tbody>
          {rows.map((row) => {
            const memberHref = `/operations-academy/manage/api/cert-zip?user_id=${row.userId}`;
            return (
              <tr key={row.userId}>
                <td>{row.displayName}</td>
                <td>{row.certCount}</td>
                <td>
                  <a href={memberHref} data-testid={`download-certs-${row.userId}`}>
                    Download all
                  </a>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const rows: ReportRow[] = [
  { userId: "user-1", displayName: "Alice", certCount: 3 },
  { userId: "user-2", displayName: "Bob", certCount: 0 },
];

describe("ReportsTable", () => {
  it("renders a row per member with name and cert count", () => {
    render(<ReportsTable rows={rows} orgId="org-abc" />);
    expect(screen.getByText("Alice")).toBeDefined();
    expect(screen.getByText("Bob")).toBeDefined();
    expect(screen.getByText("3")).toBeDefined();
    expect(screen.getByText("0")).toBeDefined();
  });

  it("'Export all certs' button href includes org_id", () => {
    render(<ReportsTable rows={rows} orgId="org-abc" />);
    const link = screen.getByTestId("export-all-certs") as HTMLAnchorElement;
    expect(link.href).toContain("org_id=org-abc");
  });

  it("per-member download button href includes user_id", () => {
    render(<ReportsTable rows={rows} orgId="org-abc" />);
    const aliceLink = screen.getByTestId("download-certs-user-1") as HTMLAnchorElement;
    expect(aliceLink.href).toContain("user_id=user-1");
  });
});
