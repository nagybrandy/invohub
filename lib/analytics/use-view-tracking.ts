// lib/analytics/use-view-tracking.ts
// Sends one cookieless view beacon per route change (app/api/analytics/view)
// and, on web, loads Vercel Speed Insights (cookieless page-speed metrics).
// Fire-and-forget: a failed beacon is ignored.
import * as React from "react";
import { Platform } from "react-native";
import { usePathname } from "expo-router";
import { injectSpeedInsights } from "@vercel/speed-insights";

import { getAuthBaseUrl } from "@/lib/auth-url";

let speedInsightsInjected = false;

function utmSourceFromLocation(): string | undefined {
  if (Platform.OS !== "web" || typeof window === "undefined") return undefined;
  return new URLSearchParams(window.location.search).get("utm_source") ?? undefined;
}

export function useViewTracking(): void {
  const pathname = usePathname();
  const last = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (Platform.OS !== "web" || speedInsightsInjected) return;
    speedInsightsInjected = true;
    try {
      injectSpeedInsights();
    } catch {
      // never block the app on a metrics script
    }
  }, []);

  React.useEffect(() => {
    if (!pathname || pathname === last.current) return;
    last.current = pathname;
    const body = JSON.stringify({ path: pathname, platform: Platform.OS, utmSource: utmSourceFromLocation() });
    try {
      void fetch(`${getAuthBaseUrl()}/api/analytics/view`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body,
      }).catch(() => undefined);
    } catch {
      // ignore
    }
  }, [pathname]);
}
