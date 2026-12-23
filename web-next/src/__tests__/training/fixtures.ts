// Shared Phase 30 training fixtures. Imported by component tests and RLS tests.
export const COURSE_FIXTURE = {
  id: "00000000-0000-0000-0000-000000000001",
  slug: "core-cannabis",
  title: "Core Cannabis",
  type: "core" as const,
  role_slug: null,
  is_prerequisite: true,
  description: "Baseline cannabis knowledge every user starts with.",
  order: 1,
};

export const LESSON_FIXTURE = {
  id: "00000000-0000-0000-0000-000000000010",
  course_id: COURSE_FIXTURE.id,
  slug: "cannabis-101-what-is-cannabis",
  title: "Cannabis 101: What Is Cannabis",
  summary:
    "Baseline definitions of the cannabis plant, THC, CBD, and how products trace to plants.",
  content_md: "## The plant\nCannabis sativa is a flowering plant...",
  key_takeaways: [
    "Cannabis is a flowering plant; buds are the commercial product.",
    "THC is the primary psychoactive cannabinoid.",
    "CBD is a non-intoxicating cannabinoid.",
  ],
  estimated_minutes: 12,
  order: 1,
};

export function buildQuestionPool(lessonId: string = LESSON_FIXTURE.id) {
  return Array.from({ length: 20 }, (_, i) => ({
    id: `00000000-0000-0000-0000-0000000001${String(i).padStart(2, "0")}`,
    lesson_id: lessonId,
    question: `Sample question ${i + 1}?`,
    options: ["Option A", "Option B", "Option C", "Option D"],
    correct_index: i % 4,
    explanation: `Explanation ${i + 1}.`,
    order: i + 1,
  }));
}

export const USER_A_ID = "11111111-1111-1111-1111-111111111111";
export const USER_B_ID = "22222222-2222-2222-2222-222222222222";
