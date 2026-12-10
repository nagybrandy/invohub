// The client's font table must be exactly what the PDF renderer can emit:
// every registered name, and the very same files. (jest turns an asset
// require into the number 1, so the file of each entry is read from the
// source text of paper-font-assets.ts.)
/** @jest-environment node */
import fs from "node:fs";
import path from "node:path";
import {
  ALL_PAPER_FONT_FILES,
  PAPER_FONT_FILES,
  PAPER_FONT_ROLES,
  PDF_FONT_BOLD,
  PDF_FONT_REGULAR,
  resolvePdfFontFiles,
} from "@/lib/invoices/pdf-fonts";
import { PAPER_FONT_ASSETS } from "@/lib/invoices/paper/paper-font-assets";

const SOURCE = fs.readFileSync(path.join(__dirname, "paper-font-assets.ts"), "utf8");
const fileFor = (name: string): string | undefined => {
  const match = SOURCE.match(new RegExp(`"?${name}"?:\\s*require\\("\\.\\./\\.\\./\\.\\./assets/fonts/pdf/([^"]+)"\\)`));
  return match?.[1];
};

describe("PAPER_FONT_ASSETS", () => {
  const emitted = [
    PDF_FONT_REGULAR,
    PDF_FONT_BOLD,
    ...Object.keys(PAPER_FONT_FILES).flatMap((style) => PAPER_FONT_ROLES.map((role) => `IHPaper-${style}-${role}`)),
  ];

  it("has exactly the names registerPaperFonts / registerDocumentFonts can emit", () => {
    expect(Object.keys(PAPER_FONT_ASSETS).sort()).toEqual([...emitted].sort());
    expect(emitted).toHaveLength(17);
  });

  it("points every paper name at the same file as PAPER_FONT_FILES", () => {
    for (const [style, files] of Object.entries(PAPER_FONT_FILES)) {
      for (const role of PAPER_FONT_ROLES) {
        expect(fileFor(`IHPaper-${style}-${role}`)).toBe(files[role]);
      }
    }
  });

  it("points the legacy names at the Noto pair resolvePdfFontFiles loads", () => {
    const noto = resolvePdfFontFiles()!;
    expect(fileFor(PDF_FONT_REGULAR)).toBe(path.basename(noto.regular));
    expect(fileFor(PDF_FONT_BOLD)).toBe(path.basename(noto.bold));
  });

  it("only references files that exist", () => {
    for (const rel of [...ALL_PAPER_FONT_FILES, "NotoSans-Regular.ttf", "NotoSans-Bold.ttf"]) {
      expect(fs.existsSync(path.join(process.cwd(), "assets/fonts/pdf", rel))).toBe(true);
    }
  });
});
