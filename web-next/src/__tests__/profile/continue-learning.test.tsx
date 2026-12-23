import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ContinueLearning } from "@/app/profile/continue-learning";
import type { InProgressCourse } from "@/lib/training/queries";

const COURSES: InProgressCourse[] = [
  {
    slug: "alpha",
    title: "Alpha",
    completedCount: 1,
    totalLessons: 3,
    resumeLessonSlug: "a-two",
    lastTouchedAt: "2026-05-05T00:00:00Z"
  },
  {
    slug: "beta",
    title: "Beta",
    completedCount: 2,
    totalLessons: 5,
    resumeLessonSlug: "b-three",
    lastTouchedAt: "2026-05-01T00:00:00Z"
  }
];

describe("ContinueLearning (#346)", () => {
  it("renders each started course with progress + a resume link to the next lesson", () => {
    render(<ContinueLearning courses={COURSES} />);
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("1 of 3 lessons")).toBeInTheDocument();
    expect(screen.getByText("2 of 5 lessons")).toBeInTheDocument();

    const alpha = screen.getByText("Alpha").closest("a");
    expect(alpha).toHaveAttribute("href", "/operations-academy/alpha/a-two");
    const beta = screen.getByText("Beta").closest("a");
    expect(beta).toHaveAttribute("href", "/operations-academy/beta/b-three");
  });

  it("marks the first (most-recent) course as the primary 'pick up' entry", () => {
    render(<ContinueLearning courses={COURSES} />);
    expect(screen.getByText(/pick up where you left off/i)).toBeInTheDocument();
  });

  it("shows an empty state with a browse link when nothing is started", () => {
    render(<ContinueLearning courses={[]} />);
    expect(screen.getByText(/have not started a course/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /browse courses/i })).toHaveAttribute(
      "href",
      "/operations-academy"
    );
  });
});
