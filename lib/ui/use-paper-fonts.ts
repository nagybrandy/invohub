// lib/ui/use-paper-fonts.ts
// Loads, through expo-font, only the invoice-paper fonts a display list uses
// (@font-face on web, the native font registry on iOS / Android) and reports
// when they are all ready, so the canvas draws the real glyph shapes and
// never flashes a fallback face. Names without an asset (the Helvetica last
// resort of the PDF renderer) are ignored: the system font stands in. A font
// that fails to load counts as settled, so it can never hide the invoice.
import * as React from "react";
import * as Font from "expo-font";
import { PAPER_FONT_ASSETS } from "@/lib/invoices/paper/paper-font-assets";

export function usePaperFonts(names: readonly string[] | undefined): boolean {
  const key = (names ?? []).filter((name) => name in PAPER_FONT_ASSETS).join("|");
  const [settled, setSettled] = React.useState<ReadonlySet<string>>(new Set());
  const wanted = key ? key.split("|") : [];
  const pending = wanted.filter((name) => !Font.isLoaded(name) && !settled.has(name));

  React.useEffect(() => {
    if (pending.length === 0) return;
    let cancelled = false;
    const toLoad = Object.fromEntries(pending.map((name) => [name, PAPER_FONT_ASSETS[name]!]));
    Font.loadAsync(toLoad as never)
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSettled((prev) => new Set([...prev, ...pending]));
      });
    return () => {
      cancelled = true;
    };
    // `pending` is derived from `key` and `settled`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending.join("|")]);

  return pending.length === 0;
}
