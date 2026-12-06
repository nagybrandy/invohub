// lib/invoices/paper/paper-font-assets.ts
// The EXACT TTFs the issued PDF embeds, as static require()s Metro can bundle,
// keyed by the name the display list's text ops carry (the name the font was
// registered under in pdfkit): IHPaper-<style>-<role> for the paper layouts,
// InvoHubSans[-Bold] for the legacy layout. paper-font-assets.test.ts keeps
// the keys and files equal to pdf-fonts.ts (PAPER_FONT_FILES / the Noto pair).
// The app never loads these in Node: only the client (use-paper-fonts) does.
/* eslint-disable @typescript-eslint/no-require-imports */

export type FontAsset = number | string | { uri: string };

export const PAPER_FONT_ASSETS: Record<string, FontAsset> = {
  InvoHubSans: require("../../../assets/fonts/pdf/NotoSans-Regular.ttf"),
  "InvoHubSans-Bold": require("../../../assets/fonts/pdf/NotoSans-Bold.ttf"),

  "IHPaper-invohub-head500": require("../../../assets/fonts/pdf/stack-sans/StackSansNotch-Medium.ttf"),
  "IHPaper-invohub-head600": require("../../../assets/fonts/pdf/stack-sans/StackSansNotch-SemiBold.ttf"),
  "IHPaper-invohub-head700": require("../../../assets/fonts/pdf/stack-sans/StackSansNotch-Bold.ttf"),
  "IHPaper-invohub-body400": require("../../../assets/fonts/pdf/stack-sans/StackSansText-Regular.ttf"),
  "IHPaper-invohub-body700": require("../../../assets/fonts/pdf/stack-sans/StackSansText-Bold.ttf"),

  "IHPaper-classic-head500": require("../../../assets/fonts/pdf/source/SourceSerif4-Medium.ttf"),
  "IHPaper-classic-head600": require("../../../assets/fonts/pdf/source/SourceSerif4-SemiBold.ttf"),
  "IHPaper-classic-head700": require("../../../assets/fonts/pdf/source/SourceSerif4-Bold.ttf"),
  "IHPaper-classic-body400": require("../../../assets/fonts/pdf/source/SourceSans3-Regular.ttf"),
  "IHPaper-classic-body700": require("../../../assets/fonts/pdf/source/SourceSans3-Bold.ttf"),

  "IHPaper-round-head500": require("../../../assets/fonts/pdf/nunito/Nunito-Medium.ttf"),
  "IHPaper-round-head600": require("../../../assets/fonts/pdf/nunito/Nunito-SemiBold.ttf"),
  "IHPaper-round-head700": require("../../../assets/fonts/pdf/nunito/Nunito-Bold.ttf"),
  "IHPaper-round-body400": require("../../../assets/fonts/pdf/nunito/NunitoSans-Regular.ttf"),
  "IHPaper-round-body700": require("../../../assets/fonts/pdf/nunito/NunitoSans-Bold.ttf"),
};
