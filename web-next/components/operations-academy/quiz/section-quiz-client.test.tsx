import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const { recordQuizAttempt } = vi.hoisted(() => ({ recordQuizAttempt: vi.fn() }));
vi.mock("@/lib/training/progress-actions", () => ({ recordQuizAttempt }));

import { SectionQuizClient } from "./section-quiz-client";

const questions = ["q1", "q2"].map((id, i) => ({
  id,
  lessonId: "lesson-1",
  question: `Question ${id}?`,
  options: ["First", "Second", "Third", "Fourth"],
  order: i
}));

function answerBoth(): void {
  render(
    <SectionQuizClient
      courseSlug="c" courseId="c1" courseTitle="Course" lessonId="lesson-1"
      lessonSlug="l" lessonTitle="Lesson" questions={questions}
      nextLesson={{ slug: "n", title: "Next one" }}
    />
  );
  fireEvent.click(screen.getByLabelText(/First/));
  fireEvent.click(screen.getByRole("button", { name: /next question/i }));
  fireEvent.click(screen.getByLabelText(/Second/));
  expect(recordQuizAttempt).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /see your score/i }));
}

beforeEach(() => recordQuizAttempt.mockReset());

describe("SectionQuizClient", () => {
  it("sends the complete attempt, then shows the server's answers", async () => {
    recordQuizAttempt.mockResolvedValue({
      ok: true,
      results: [
        { questionId: "q2", isCorrect: false, correctIndex: 3, explanation: "Because of that." },
        { questionId: "q1", isCorrect: true, correctIndex: 0, explanation: null }
      ]
    });
    answerBoth();
    expect(await screen.findByText(/1 of 2 correct/)).toBeInTheDocument();
    expect(recordQuizAttempt).toHaveBeenCalledWith("lesson-1", [
      { questionId: "q1", chosenIndex: 0 },
      { questionId: "q2", chosenIndex: 1 }
    ]);
    expect(screen.getByText("Fourth")).toBeInTheDocument();
    expect(screen.getByText("Because of that.")).toBeInTheDocument();
  });

  it("shows which questions were wrong after a failed attempt, without the answers", async () => {
    recordQuizAttempt.mockResolvedValue({
      ok: true,
      results: [
        { questionId: "q1", isCorrect: true },
        { questionId: "q2", isCorrect: false }
      ]
    });
    answerBoth();
    expect(await screen.findByText(/1 of 2 correct/)).toBeInTheDocument();
    expect(screen.getByText(/correct answers appear after you pass/i)).toBeInTheDocument();
    expect(screen.queryByText("Correct answer")).not.toBeInTheDocument();
    const [first, second] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent(/Question 01, right/);
    expect(second).toHaveTextContent(/Question 02, wrong/);
  });

  it("keeps the answers and lets the learner try again when saving fails", async () => {
    recordQuizAttempt.mockResolvedValue({ ok: false, reason: "P0001" });
    answerBoth();
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't save your attempt/);
    fireEvent.click(screen.getByRole("button", { name: /see your score/i }));
    expect(recordQuizAttempt).toHaveBeenCalledTimes(2);
    expect(recordQuizAttempt.mock.calls[1]).toEqual(recordQuizAttempt.mock.calls[0]);
  });
});
