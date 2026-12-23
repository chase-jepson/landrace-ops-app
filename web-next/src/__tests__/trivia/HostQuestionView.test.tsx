import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { HostQuestionView } from "@/components/trivia/HostQuestionView";

describe("HostQuestionView", () => {
  const question = {
    ordinal: 1,
    round: 1,
    slot: 1,
    stem: "Which cannabinoid is most associated with sedation?",
    options: ["CBC", "CBG", "CBN", "CBD"],
    isSpeed: false,
    ttsUrl: null,
  };

  it("displays the stem and all four options", () => {
    render(<HostQuestionView question={question} timerSecondsLeft={25} teams={[]} />);
    expect(screen.getByText(/sedation/)).toBeInTheDocument();
    for (const opt of question.options) {
      expect(screen.getByText(opt)).toBeInTheDocument();
    }
  });

  it("shows ordinal and round indicator", () => {
    render(<HostQuestionView question={question} timerSecondsLeft={25} teams={[]} />);
    expect(screen.getByText(/Question 1 of 20/)).toBeInTheDocument();
    expect(screen.getByText(/Round 1/)).toBeInTheDocument();
  });

  it("shows the speed banner when isSpeed", () => {
    render(<HostQuestionView question={{ ...question, isSpeed: true }} timerSecondsLeft={12} teams={[]} />);
    expect(screen.getByText(/Speed Question/i)).toBeInTheDocument();
  });
});
