import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// Stub the generic Combobox, assert the domain wrapper forwards the right props
vi.mock("@/components/ui/combobox", () => ({
  Combobox: vi.fn((props: any) => (
    <button
      data-testid="combobox-stub"
      data-value={props.value ?? ""}
      data-placeholder={props.placeholder}
      data-search-placeholder={props.searchPlaceholder}
      data-empty={props.emptyMessage}
      data-has-queryfn={props.queryFn ? "true" : "false"}
      data-seed-value={props.seedSelected?.value ?? ""}
      data-seed-label={props.seedSelected?.label ?? ""}
      data-seed-description={props.seedSelected?.description ?? ""}
      onClick={() => props.onChange("abc-123")}
    />
  ))
}));

// Stub the api module, Combobox is stubbed so listDispensaries is
// never actually called in these tests, but we still stub it to keep
// the module graph clean.
vi.mock("@/lib/api", () => ({
  listDispensaries: vi.fn(async () => ({ data: [], next_cursor: null, has_more: false, total: 0 }))
}));

import { DispensaryCombobox } from "./dispensary-combobox";

describe("DispensaryCombobox", () => {
  it("passes an async queryFn to the underlying Combobox", () => {
    render(<DispensaryCombobox value={null} onValueChange={() => {}} />);
    expect(screen.getByTestId("combobox-stub").getAttribute("data-has-queryfn")).toBe("true");
  });

  it("passes through value prop unchanged", () => {
    render(<DispensaryCombobox value="d-2" onValueChange={() => {}} />);
    expect(screen.getByTestId("combobox-stub").getAttribute("data-value")).toBe("d-2");
  });

  it("uses default placeholder when prop omitted", () => {
    render(<DispensaryCombobox value={null} onValueChange={() => {}} />);
    expect(screen.getByTestId("combobox-stub").getAttribute("data-placeholder")).toBe(
      "Select your home dispensary…"
    );
  });

  it("custom placeholder overrides default", () => {
    render(<DispensaryCombobox value={null} onValueChange={() => {}} placeholder="Pick one" />);
    expect(screen.getByTestId("combobox-stub").getAttribute("data-placeholder")).toBe("Pick one");
  });

  it("emptyMessage prompts the user to type to search", () => {
    render(<DispensaryCombobox value={null} onValueChange={() => {}} />);
    expect(screen.getByTestId("combobox-stub").getAttribute("data-empty")).toBe(
      "Type 2+ characters to search"
    );
  });

  it("forwards onChange (onValueChange) to parent", () => {
    const onValueChange = vi.fn();
    render(<DispensaryCombobox value={null} onValueChange={onValueChange} />);
    fireEvent.click(screen.getByTestId("combobox-stub"));
    expect(onValueChange).toHaveBeenCalledWith("abc-123");
  });

  it("seeds selected option from selectedDispensary when id matches value", () => {
    render(
      <DispensaryCombobox
        value="d-9"
        onValueChange={() => {}}
        selectedDispensary={{
          id: "d-9",
          name: "Example Store",
          city: "Springfield",
          state: "CO",
          address: "100 Main St"
        }}
      />
    );
    const stub = screen.getByTestId("combobox-stub");
    expect(stub.getAttribute("data-seed-value")).toBe("d-9");
    expect(stub.getAttribute("data-seed-label")).toBe("Example Store");
    // Description rolls address + "City, ST".
    expect(stub.getAttribute("data-seed-description")).toBe("100 Main St · Springfield, CO");
  });

  it("does not seed when selectedDispensary.id does not match value", () => {
    render(
      <DispensaryCombobox
        value="d-9"
        onValueChange={() => {}}
        selectedDispensary={{ id: "d-different", name: "Stale" }}
      />
    );
    expect(screen.getByTestId("combobox-stub").getAttribute("data-seed-value")).toBe("");
  });
});
