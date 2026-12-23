/**
 * Resolve once `predicate()` returns true. Used after `router.refresh()` to
 * keep a modal open until the RSC update has actually landed in the DOM.
 *
 * - Always waits at least `minMs` so the user perceives the "Refreshing..."
 *   state, even when the predicate matches synchronously (cached RSC, fast
 *   network). Default 250ms.
 * - Watches the document with a MutationObserver until the predicate flips
 *   true or the `timeoutMs` safety elapses. Default 5s.
 * - Always resolves — never throws. The boolean tells the caller whether
 *   the predicate matched (true) or timed out (false).
 *
 * Edge case: when re-creating a role with the same name as one just deleted,
 * the predicate may be true on entry because Next swapped the new RSC in
 * synchronously. The minMs floor prevents the modal from feeling like it
 * "skipped" the refresh phase.
 */
export function waitForDom(
  predicate: () => boolean,
  {
    timeoutMs = 5000,
    minMs = 250,
  }: { timeoutMs?: number; minMs?: number } = {}
): Promise<boolean> {
  return new Promise((resolve) => {
    const startedAt = performance.now();
    let settled = false;

    const finish = (matched: boolean) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      clearTimeout(safetyTimer);
      const elapsed = performance.now() - startedAt;
      const remaining = Math.max(0, minMs - elapsed);
      setTimeout(() => resolve(matched), remaining);
    };

    if (predicate()) {
      finish(true);
      return;
    }

    const observer = new MutationObserver(() => {
      if (predicate()) finish(true);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    const safetyTimer = setTimeout(() => finish(false), timeoutMs);
  });
}

/**
 * Returns true if any text node within the given container exactly matches
 * `text` (trim-compared). Useful for checking whether a renamed role's new
 * name has shown up in the matrix table.
 */
export function hasExactText(text: string, container: HTMLElement = document.body): boolean {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    if ((node.textContent ?? "").trim() === text) return true;
    node = walker.nextNode();
  }
  return false;
}
