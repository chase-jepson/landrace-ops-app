import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Input } from "../../components/ui/input";

describe("Input primitive", () => {
  it("renders default variant with token utilities", () => {
    render(<Input placeholder="type" />);
    const input = screen.getByPlaceholderText("type");
    expect(input.className).toContain("bg-bg-elevated");
    expect(input.className).toContain("border-border");
  });

  it("error variant applies destructive border", () => {
    render(<Input variant="error" placeholder="e" />);
    expect(screen.getByPlaceholderText("e").className).toContain("border-destructive");
  });

  it("leadingIcon renders icon wrapper + input padding-left", () => {
    render(
      <Input
        placeholder="search"
        leadingIcon={<svg data-testid="icon" />}
      />
    );
    const icon = screen.getByTestId("icon");
    expect(icon).toBeDefined();
    const input = screen.getByPlaceholderText("search");
    expect(input.className).toContain("pl-11");
  });

  it("forwards arbitrary input props (type, name, value)", () => {
    render(<Input type="email" name="email" defaultValue="a@b.com" />);
    const input = screen.getByDisplayValue("a@b.com") as HTMLInputElement;
    expect(input.type).toBe("email");
    expect(input.name).toBe("email");
  });
});
