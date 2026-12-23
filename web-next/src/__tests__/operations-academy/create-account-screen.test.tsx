import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { CreateAccountScreen } from "@/components/operations-academy/paywall/CreateAccountScreen";

const course = { title: "Core Cannabis", lessonCount: 12, totalQuestions: 40 };

describe("CreateAccountScreen (#345 free-account gate)", () => {
  it("shows the 'create a free profile to unlock full access' messaging", () => {
    render(<CreateAccountScreen course={course} next="/operations-academy/core-cannabis/intro" />);
    expect(screen.getByText(/create a free profile to unlock full access/i)).toBeInTheDocument();
    expect(screen.getByText("Core Cannabis")).toBeInTheDocument();
  });

  it("links Sign up + Sign in with the return-to (next) preserved", () => {
    render(<CreateAccountScreen course={course} next="/operations-academy/core-cannabis/intro" />);
    const signup = screen.getByRole("link", { name: /create free profile/i });
    const signin = screen.getByRole("link", { name: /sign in/i });
    expect(signup).toHaveAttribute(
      "href",
      "/signup?next=%2Foperations-academy%2Fcore-cannabis%2Fintro"
    );
    expect(signin).toHaveAttribute(
      "href",
      "/signin?next=%2Foperations-academy%2Fcore-cannabis%2Fintro"
    );
  });

  it("does not frame it as a paid purchase", () => {
    render(<CreateAccountScreen course={course} next="/x" />);
    // No "buy" CTA - this is the free gate, not the paywall.
    expect(screen.queryByText(/buy/i)).toBeNull();
    expect(screen.getByText(/no payment required/i)).toBeInTheDocument();
  });
});
