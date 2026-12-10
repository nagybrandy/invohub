// app/(app)/help/[slug].tsx
// /help/[slug]?t=95&q=árfolyam — one help video. Unknown and coming_soon slugs
// render the help not-found state (HelpScreen), never an error page.
import { useLocalSearchParams } from "expo-router";
import { HelpScreen } from "@/components/help/HelpScreen";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function HelpVideoRoute() {
  const params = useLocalSearchParams<{ slug?: string | string[]; t?: string | string[] }>();
  return <HelpScreen slug={first(params.slug) ?? ""} t={first(params.t)} />;
}
