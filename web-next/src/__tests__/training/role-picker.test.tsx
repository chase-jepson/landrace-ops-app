import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  RolePicker,
  LAUNCH_ROLES,
  NOT_IN_INDUSTRY_SLUG,
  NOT_IN_INDUSTRY_LABEL
} from "../../../components/operations-academy/training/RolePicker";

describe("RolePicker, Plan 30-04 role-picker", () => {
  it("renders all 4 options with the exact UI-SPEC labels", () => {
    render(<RolePicker selected={null} onSelect={() => {}} />);
    expect(screen.getByRole("button", { name: "Budtender" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Compliance Manager" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Store Manager / GM" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: NOT_IN_INDUSTRY_LABEL })
    ).toBeInTheDocument();
  });

  it("clicking each option invokes onSelect with the correct slug", () => {
    const onSelect = vi.fn();
    render(<RolePicker selected={null} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole("button", { name: "Budtender" }));
    expect(onSelect).toHaveBeenLastCalledWith("budtender");

    fireEvent.click(screen.getByRole("button", { name: "Compliance Manager" }));
    expect(onSelect).toHaveBeenLastCalledWith("compliance-manager");

    fireEvent.click(screen.getByRole("button", { name: "Store Manager / GM" }));
    expect(onSelect).toHaveBeenLastCalledWith("store-manager-gm");

    fireEvent.click(screen.getByRole("button", { name: NOT_IN_INDUSTRY_LABEL }));
    expect(onSelect).toHaveBeenLastCalledWith(NOT_IN_INDUSTRY_SLUG);

    expect(onSelect).toHaveBeenCalledTimes(4);
  });

  it("aria-pressed reflects the controlled `selected` prop", () => {
    const { rerender } = render(<RolePicker selected={null} onSelect={() => {}} />);
    for (const btn of screen.getAllByRole("button")) {
      expect(btn).toHaveAttribute("aria-pressed", "false");
    }

    rerender(<RolePicker selected="compliance-manager" onSelect={() => {}} />);
    expect(screen.getByRole("button", { name: "Compliance Manager" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: "Budtender" })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
    expect(
      screen.getByRole("button", { name: NOT_IN_INDUSTRY_LABEL })
    ).toHaveAttribute("aria-pressed", "false");
  });

  it("all buttons are type=button so they cannot submit a parent form", () => {
    render(<RolePicker selected={null} onSelect={() => {}} />);
    for (const btn of screen.getAllByRole("button")) {
      expect(btn).toHaveAttribute("type", "button");
    }
  });

  it("exports LAUNCH_ROLES with the three D-22 launch slugs in order", () => {
    expect(LAUNCH_ROLES.map((r) => r.slug)).toEqual([
      "budtender",
      "compliance-manager",
      "store-manager-gm"
    ]);
  });

  it("NOT_IN_INDUSTRY_SLUG is the stable 'not-in-industry' slug", () => {
    expect(NOT_IN_INDUSTRY_SLUG).toBe("not-in-industry");
  });
});
