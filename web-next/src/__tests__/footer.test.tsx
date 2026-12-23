import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { FooterView } from "@/components/footer";

describe("FooterView", () => {
  it("shows only Product links present in the allow-list", () => {
    render(
      <FooterView
        visibleHrefs={["/operations-academy"]} // market-scan + catalog NOT allowed
        companyLinks={[{ href: "/about", label: "About" }]}
      />
    );
    expect(screen.getByText("Operations Academy")).toBeInTheDocument();
    expect(screen.queryByText("Curated Catalog")).not.toBeInTheDocument();
    expect(screen.queryByText("Market Scan")).not.toBeInTheDocument();
  });

  it("renders only the Company links it is given (graceful omission of unbuilt pages)", () => {
    render(<FooterView visibleHrefs={["/operations-academy"]} companyLinks={[]} />);
    expect(screen.queryByText("About")).not.toBeInTheDocument();
  });

  it("always shows Legal links", () => {
    render(<FooterView visibleHrefs={["/operations-academy"]} companyLinks={[]} />);
    expect(screen.getByText("Privacy")).toBeInTheDocument();
    expect(screen.getByText("Terms")).toBeInTheDocument();
  });

  it("shows Landrace Trivia only when /trivia is in the allow-list (flag gate; admins always get it)", () => {
    const { rerender } = render(
      <FooterView visibleHrefs={["/operations-academy"]} companyLinks={[]} />
    );
    expect(screen.queryByText("Landrace Trivia")).not.toBeInTheDocument();

    rerender(
      <FooterView visibleHrefs={["/operations-academy", "/trivia"]} companyLinks={[]} />
    );
    expect(screen.getByText("Landrace Trivia")).toBeInTheDocument();
  });
});
