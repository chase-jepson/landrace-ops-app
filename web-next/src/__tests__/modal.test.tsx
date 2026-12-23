import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Modal, ModalContent, ModalTitle } from "../../components/ui/modal";

describe("Modal primitive", () => {
  it("renders content in a portal when open=true", () => {
    render(
      <Modal open>
        <ModalContent>
          <ModalTitle>Hello</ModalTitle>
          <p>body</p>
        </ModalContent>
      </Modal>
    );
    expect(screen.getByText("Hello")).toBeDefined();
    expect(screen.getByText("body")).toBeDefined();
  });

  it("ModalContent uses token utilities (bg-bg-elevated + border-border + radius-card)", () => {
    render(
      <Modal open>
        <ModalContent data-testid="content">
          <ModalTitle>Title</ModalTitle>
        </ModalContent>
      </Modal>
    );
    const content = screen.getByTestId("content");
    expect(content.className).toContain("bg-bg-elevated");
    expect(content.className).toContain("border-border");
    expect(content.className).toContain("rounded-[var(--radius-card)]");
  });

  it("uses z-index tokens, no hardcoded numbers", () => {
    const src = readFileSync(path.resolve(__dirname, "../../components/ui/modal.tsx"), "utf8");
    expect(src).toContain("z-[var(--z-modal-backdrop)]");
    expect(src).toContain("z-[var(--z-modal)]");
    const literalZ = src.match(/\bz-\d{1,4}\b/g);
    expect(literalZ, `modal.tsx has hardcoded z-index: ${literalZ?.join(", ")}`).toBeNull();
  });
});
