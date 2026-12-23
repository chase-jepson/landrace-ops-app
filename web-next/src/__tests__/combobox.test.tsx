import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";
import { Combobox, type ComboboxOption } from "../../components/ui/combobox";

const OPTIONS: ComboboxOption[] = [
  { value: "a", label: "Apple" },
  { value: "b", label: "Banana" },
  { value: "c", label: "Cherry" }
];

function Wrapper({ initial = null, queryFn }: { initial?: string | null; queryFn?: any }) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <Combobox
      options={queryFn ? undefined : OPTIONS}
      queryFn={queryFn}
      value={value}
      onChange={setValue}
      placeholder="Pick a fruit"
      data-testid="trigger"
    />
  );
}

describe("Combobox primitive", () => {
  it("renders trigger with placeholder when value is null", () => {
    render(<Wrapper />);
    const trigger = screen.getByTestId("trigger");
    expect(trigger.textContent).toContain("Pick a fruit");
  });

  it("trigger shows selected label when value matches an option", () => {
    render(<Wrapper initial="b" />);
    const trigger = screen.getByTestId("trigger");
    expect(trigger.textContent).toContain("Banana");
  });

  it("clicking trigger opens popover and renders all options", async () => {
    render(<Wrapper />);
    fireEvent.click(screen.getByTestId("trigger"));
    await waitFor(() => {
      expect(screen.getByText("Apple")).toBeDefined();
      expect(screen.getByText("Banana")).toBeDefined();
      expect(screen.getByText("Cherry")).toBeDefined();
    });
  });

  it("selecting an option fires onChange and closes popover", async () => {
    render(<Wrapper />);
    fireEvent.click(screen.getByTestId("trigger"));
    await waitFor(() => screen.getByText("Banana"));
    fireEvent.click(screen.getByText("Banana"));
    await waitFor(() => {
      const trigger = screen.getByTestId("trigger");
      expect(trigger.textContent).toContain("Banana");
    });
  });

  it("queryFn is called with search input and populates list", async () => {
    const queryFn = vi.fn(async (search: string) => {
      return OPTIONS.filter((o) => o.label.toLowerCase().includes(search.toLowerCase()));
    });
    render(<Wrapper queryFn={queryFn} />);
    await waitFor(() => expect(queryFn).toHaveBeenCalledWith(""));
    fireEvent.click(screen.getByTestId("trigger"));
    await waitFor(() => screen.getByPlaceholderText("Search…"));
    fireEvent.change(screen.getByPlaceholderText("Search…"), { target: { value: "ap" } });
    await waitFor(() => expect(queryFn).toHaveBeenCalledWith("ap"));
  });

  it("CommandEmpty renders when no options match", async () => {
    render(<Wrapper />);
    fireEvent.click(screen.getByTestId("trigger"));
    await waitFor(() => screen.getByPlaceholderText("Search…"));
    fireEvent.change(screen.getByPlaceholderText("Search…"), { target: { value: "zzz" } });
    await waitFor(() => {
      expect(screen.getByText("No results")).toBeDefined();
    });
  });
});
