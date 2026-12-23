import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { PrintButton } from "@/app/market-scan/report/[id]/PrintButton";

describe("PrintButton", () => {
  it("renders a real <a download> when pdfUrl is set (eager path)", () => {
    render(
      <PrintButton
        runId="run-1"
        dispensaryName="Example Store"
        generatedAt="2026-05-06T12:00:00Z"
        pdfUrl="https://example.test/market-scan-pdfs/run-1/example-store-2026-05-06.pdf"
      />,
    );
    const link = screen.getByTestId("print-report-button") as HTMLAnchorElement;
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe(
      "https://example.test/market-scan-pdfs/run-1/example-store-2026-05-06.pdf",
    );
    // Filename should include the slugified store + ISO date.
    expect(link.getAttribute("download")).toBe(
      "market-scan-example-store-2026-05-06.pdf",
    );
  });

  it("renders a sync-fallback <button> when pdfUrl is null", () => {
    render(<PrintButton runId="run-2" pdfUrl={null} />);
    const button = screen.getByTestId("print-report-button");
    expect(button.tagName).toBe("BUTTON");
    expect(button.textContent).toContain("Download Report");
  });

  it("renders a sync-fallback <button> when pdfUrl is undefined", () => {
    render(<PrintButton runId="run-3" />);
    const button = screen.getByTestId("print-report-button");
    expect(button.tagName).toBe("BUTTON");
  });
});
