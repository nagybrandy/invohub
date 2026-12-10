// app/(app)/help/index.tsx
// /help (and /help?q=…): desktop shows the first video or the search results,
// phones show the grouped list.
import { HelpScreen } from "@/components/help/HelpScreen";

export default function HelpIndexRoute() {
  return <HelpScreen />;
}
