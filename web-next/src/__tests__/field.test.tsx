import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Field } from "../../components/ui/field";
import { Input } from "../../components/ui/input";

describe("Field wrapper", () => {
  it("renders label + input with explicit htmlFor", () => {
    render(
      <Field label="Email" htmlFor="email">
        <Input id="email" />
      </Field>
    );
    const label = screen.getByText("Email");
    expect(label.tagName).toBe("LABEL");
    expect(label.getAttribute("for")).toBe("email");
  });

  it("error renders role=alert and wires aria-invalid + aria-describedby", () => {
    render(
      <Field label="Email" htmlFor="email" error="Required">
        <Input id="email" />
      </Field>
    );
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Required");
    const input = screen.getByLabelText("Email") as HTMLInputElement;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toContain(alert.id);
  });

  it("helper wires aria-describedby and renders helper text", () => {
    render(
      <Field label="Email" htmlFor="email" helper="We never share it">
        <Input id="email" />
      </Field>
    );
    const helper = screen.getByText("We never share it");
    const input = screen.getByLabelText("Email") as HTMLInputElement;
    expect(input.getAttribute("aria-describedby")).toContain(helper.id);
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });

  it("required renders a visually marked asterisk", () => {
    render(
      <Field label="Name" htmlFor="name" required>
        <Input id="name" />
      </Field>
    );
    const asterisk = screen.getByText("*");
    expect(asterisk.getAttribute("aria-hidden")).toBe("true");
  });

  it("auto-generates id when neither htmlFor nor child.id provided", () => {
    render(
      <Field label="Auto">
        <Input />
      </Field>
    );
    const input = screen.getByLabelText("Auto") as HTMLInputElement;
    expect(input.id).toMatch(/.+/);
  });
});
