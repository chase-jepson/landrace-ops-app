import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { WrapUp } from "@/components/trivia/WrapUp";

vi.mock("next/link", () => ({
  default: ({ href, children }: any) => <a href={typeof href === "string" ? href : "#"}>{children}</a>,
}));

import { vi } from "vitest";

describe("WrapUp", () => {
  const breakdown = [
    { team_id: "t1", name: "Gorilla Glue", avatar: "G", score: 1700, topic: "cannabinoid_distinction", source_course: "core-cannabis", correct: 4, total: 5 },
    { team_id: "t1", name: "Gorilla Glue", avatar: "G", score: 1700, topic: "compliance_floor", source_course: "elective-compliance-mastery", correct: 1, total: 4 },
  ];

  it("shows the team's overall score", () => {
    render(<WrapUp game="cannabis_knowledge" breakdown={breakdown} />);
    expect(screen.getByText("1700")).toBeInTheDocument();
  });

  it("links to the source course for weak topics", () => {
    render(<WrapUp game="cannabis_knowledge" breakdown={breakdown} />);
    const link = screen.getByText(/Compliance Mastery/i);
    expect(link.closest("a")).toHaveAttribute("href", expect.stringContaining("/operations-academy/elective-compliance-mastery"));
  });
});
