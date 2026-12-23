"use client";

import { useState, useTransition, type ReactElement } from "react";
import { Star, Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { submitCourseFeedback } from "@/lib/training/feedback-actions";

interface CourseFeedbackProps {
  courseId: string;
  courseTitle: string;
}

const COMMENT_MAX = 1000;

/**
 * Issue #17 (a): course-level rating + "what would you change" free-text,
 * rendered on the final section-quiz result screen when the user has just
 * finished the course. 1-5 stars; rating is recorded the moment they pick
 * one so we capture the star even if they bail on the comment.
 */
export function CourseFeedback({ courseId, courseTitle }: CourseFeedbackProps): ReactElement {
  const [rating, setRating] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [commentSaved, setCommentSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const handleRate = (next: number) => {
    if (rating === next) return;
    setError(null);
    setRating(next);
    setCommentSaved(false);
    startTransition(async () => {
      const result = await submitCourseFeedback(courseId, next, null);
      if (!result.ok) {
        setError("We couldn't save your rating. Try again in a moment.");
        setRating(null);
      }
    });
  };

  const handleSaveComment = () => {
    if (rating === null) return;
    setError(null);
    startTransition(async () => {
      const result = await submitCourseFeedback(courseId, rating, comment);
      if (result.ok) {
        setCommentSaved(true);
      } else {
        setError("We couldn't save your comment. Try again in a moment.");
      }
    });
  };

  return (
    <section
      aria-label="Course feedback"
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6 md:p-8"
    >
      <div className="flex flex-col gap-2">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Course feedback
        </p>
        <h2 className="text-2xl font-semibold tracking-tight text-text-primary md:text-3xl">
          How was {courseTitle}?
        </h2>
        <p className="text-sm leading-relaxed text-text-secondary md:text-base">
          One question: would you tell a fellow operator this course was worth
          their time? Your rating tells us what to keep; your note tells us
          what to fix.
        </p>
      </div>

      <div
        className="flex items-center gap-1"
        role="radiogroup"
        aria-label="Course rating, 1 to 5"
      >
        {[1, 2, 3, 4, 5].map((n) => {
          const isFilled = hovered !== null ? n <= hovered : rating !== null && n <= rating;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n === 1 ? "" : "s"}`}
              onClick={() => handleRate(n)}
              onMouseEnter={() => setHovered(n)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(n)}
              onBlur={() => setHovered(null)}
              disabled={pending}
              className={cn(
                "inline-flex h-10 w-10 items-center justify-center rounded-full transition",
                "hover:bg-bg-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
              )}
            >
              <Star
                className={cn(
                  "h-6 w-6 transition",
                  isFilled ? "fill-mint text-mint" : "text-text-muted"
                )}
                aria-hidden
              />
            </button>
          );
        })}
        {rating !== null && (
          <span className="ml-3 text-sm text-text-secondary tabular-nums">
            {rating} of 5
          </span>
        )}
      </div>

      {rating !== null && (
        <div className="flex flex-col gap-2">
          <label
            htmlFor={`cf-comment-${courseId}`}
            className="text-[11px] font-medium uppercase tracking-[0.18em] text-text-muted"
          >
            What would you change?
          </label>
          <textarea
            id={`cf-comment-${courseId}`}
            value={comment}
            onChange={(e) => {
              setComment(e.target.value.slice(0, COMMENT_MAX));
              setCommentSaved(false);
            }}
            maxLength={COMMENT_MAX}
            rows={4}
            placeholder="Optional. What worked, what felt thin, where you got stuck."
            className="w-full resize-none rounded-[var(--radius-input)] border border-border bg-bg-base px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-mint focus:outline-none focus-visible:ring-2 focus-visible:ring-mint-glow"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-text-muted tabular-nums">
              {comment.length}/{COMMENT_MAX}
            </span>
            <div className="flex items-center gap-3">
              {commentSaved && (
                <span className="inline-flex items-center gap-1 text-[11px] uppercase tracking-wider text-mint">
                  <Check className="h-3 w-3" aria-hidden />
                  Sent
                </span>
              )}
              <button
                type="button"
                onClick={handleSaveComment}
                disabled={pending || comment.trim().length === 0}
                className={cn(
                  "inline-flex h-9 items-center justify-center rounded-[var(--radius-pill)] px-4 text-xs font-medium uppercase tracking-wider transition",
                  pending || comment.trim().length === 0
                    ? "cursor-not-allowed border border-border bg-bg-base text-text-muted"
                    : "bg-mint text-bg-base hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
                )}
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}
