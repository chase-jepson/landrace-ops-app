import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Link } from "../../components/ui/link";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...rest }: any) => (
    <a href={typeof href === "string" ? href : "#"} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  )
}));

describe("Link primitive", () => {
  it("renders next/link anchor with default variant", () => {
    render(<Link href="/x">Home</Link>);
    const a = screen.getByRole("link", { name: "Home" });
    expect(a.getAttribute("href")).toBe("/x");
    expect(a.className).toContain("text-text-primary");
    expect(a.className).toContain("hover:text-mint");
  });

  it("muted variant applies secondary token", () => {
    render(<Link href="/x" variant="muted">muted</Link>);
    expect(screen.getByRole("link").className).toContain("text-text-secondary");
  });

  it("external renders target=_blank + rel=noopener noreferrer", () => {
    render(<Link href="https://example.com" external>Ext</Link>);
    const a = screen.getByRole("link", { name: "Ext" });
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("asChild renders the child element with link variant classes", () => {
    render(
      <Link asChild>
        <button type="button">Click</button>
      </Link>
    );
    const btn = screen.getByRole("button", { name: "Click" });
    expect(btn.tagName).toBe("BUTTON");
    expect(btn.className).toContain("text-text-primary");
  });

  it("forwards prefetch prop to NextLink", () => {
    render(<Link href="/x" prefetch={false}>no-prefetch</Link>);
    const a = screen.getByRole("link");
    expect(a.getAttribute("data-prefetch")).toBe("false");
  });
});
