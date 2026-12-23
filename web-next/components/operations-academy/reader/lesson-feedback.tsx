"use client";

import { useState, useTransition, type ReactElement } from "react";
import { ThumbsUp, ThumbsDown, Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { submitLessonFeedback } from "@/lib/training/feedback-actions";

interface LessonFeedbackProps {
  lessonId: string;
}

const COMMENT_MAX = 280;

/**
 * Issue #17 (b): lightweight mid-lesson thumbs up/down with an optional
 * one-line comment. Rendered at the end of the last section by lesson-reader.
 *
 * Behavior:
 *   - First tap on a thumb persists the rating (optimistic UI flips state
 *     immediately; the server action runs in a transition).
 *   - The comment field reveals AFTER a rating is recorded so we capture
 *     the thumbs the moment the user has an opinion, not after they've
 *     written a sentence.
 *   - Re-tapping the same thumb does nothing; tapping the other thumb
 *     overwrites the prior row (server-side upsert).
 *   - "Sent" state shown after Save so the user knows their comment landed.
 */
export function LessonFeedback({ lessonId }: LessonFeedbackProps): ReactElement {
  const [rating, setRating] = useState<-1 | 1 | null>(null);
  const [comment, setComment] = useState("");
  const [commentSaved, setCommentSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const handleRate = (next: -1 | 1) => {
    if (rating === next) return;
    setError(null);
    setRating(next);
    setCommentSaved(false);
    startTransition(async () => {
      const result = await submitLessonFeedback(lessonId, next, null);
      if (!result.ok) {
        setError("We couldn't save your feedback. Try again in a moment.");
        setRating(null);
      }
    });
  };

  const handleSaveComment = () => {
    if (rating === null) return;
    setError(null);
    startTransition(async () => {
      const result = await submitLessonFeedback(lessonId, rating, comment);
      if (result.ok) {
        setCommentSaved(true);
      } else {
        setError("We couldn't save your comment. Try again in a moment.");
      }
    });
  };

  return (
    <section
      aria-label="Lesson feedback"
      className="mt-10 flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-5 md:p-6"
    >
      <div className="flex items-start gap-4">
        <div className="flex flex-1 flex-col gap-1">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-text-muted">
            Was this lesson useful?
          </p>
          <p className="text-sm leading-relaxed text-text-secondary">
            Your call helps us prioritize what to rewrite next.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ThumbButton
            label="Yes, useful"
            icon="up"
            active={rating === 1}
            pending={pending && rating === 1}
            onClick={() => handleRate(1)}
          />
          <ThumbButton
            label="Not really"
            icon="down"
            active={rating === -1}
            pending={pending && rating === -1}
            onClick={() => handleRate(-1)}
          />
        </div>
      </div>

      {rating !== null && (
        <div className="mt-2 flex flex-col gap-2">
          <label
            htmlFor={`lf-comment-${lessonId}`}
            className="text-[11px] font-medium uppercase tracking-[0.18em] text-text-muted"
          >
            {rating === 1 ? "What worked?" : "What would you change?"}
          </label>
          <textarea
            id={`lf-comment-${lessonId}`}
            value={comment}
            onChange={(e) => {
              setComment(e.target.value.slice(0, COMMENT_MAX));
              setCommentSaved(false);
            }}
            maxLength={COMMENT_MAX}
            rows={2}
            placeholder="Optional. One sentence is enough."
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

interface ThumbButtonProps {
  label: string;
  icon: "up" | "down";
  active: boolean;
  pending: boolean;
  onClick: () => void;
}

function ThumbButton({ label, icon, active, pending, onClick }: ThumbButtonProps): ReactElement {
  const Icon = icon === "up" ? ThumbsUp : ThumbsDown;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      disabled={pending}
      className={cn(
        "inline-flex h-10 w-10 items-center justify-center rounded-full border transition md:h-9 md:w-9",
        active
          ? "border-mint bg-mint/10 text-mint"
          : "border-border bg-bg-base text-text-muted hover:border-border-active hover:text-text-primary",
        pending && "opacity-60"
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
    </button>
  );
}
