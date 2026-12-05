// lib/search/fold.ts
// Accent-insensitive folding shared by the global search and the help centre
// search: NFD, strip combining marks, lower-case, plus an origin map back to
// the original characters so highlights keep the accented text.

export function foldChar(ch: string): string {
  return ch
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** Lower-cased, accent-free text plus, for every folded unit, the index of the original character. */
export function fold(text: string): { folded: string; origin: number[] } {
  let folded = "";
  const origin: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const piece = foldChar(text[i]);
    for (let j = 0; j < piece.length; j += 1) {
      folded += piece[j];
      origin.push(i);
    }
  }
  return { folded, origin };
}
