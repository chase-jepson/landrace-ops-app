"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Landrace Trivia room codes are minted server-side as "LAND-XXXXXX" where XXXXXX is
// a 6-character alphanumeric suffix. The inline join field on /trivia accepts
// either the full "LAND-XXXXXX" form or just the bare "XXXXXX" suffix, normalizes,
// validates the shape, then routes to /trivia/play/[code]. The actual room
// lookup happens on the play page; this guard is only about not sending users
// to obviously malformed URLs.
export function JoinByCodeForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  function normalize(raw: string): string | null {
    const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
    if (!cleaned) return null;
    const withPrefix = cleaned.startsWith("LAND-") ? cleaned : `LAND-${cleaned}`;
    if (!/^LAND-[A-Z0-9]{6}$/.test(withPrefix)) return null;
    return withPrefix;
  }

  function submit() {
    setError(null);
    const normalized = normalize(code);
    if (!normalized) {
      setError("Room codes look like LAND-XXXXXX, where XXXXXX is 6 characters.");
      return;
    }
    router.push(`/trivia/play/${normalized}`);
  }

  return (
    <div className="flex flex-col gap-2">
      <Input
        type="text"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
        }}
        placeholder="LAND-XXXXXX"
        maxLength={11}
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        aria-label="Room code"
      />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button
        variant="primary"
        onClick={submit}
        disabled={!code.trim()}
        className="w-full"
      >
        Join room
      </Button>
    </div>
  );
}
