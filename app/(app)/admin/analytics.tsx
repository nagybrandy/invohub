// app/(app)/admin/analytics.tsx
// Admin analytics dashboard (plan docs/plans/2026-12-09-analytics-and-admin-activity.md §7).
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Card } from "@/components/ui/card";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { StatCard } from "@/components/layout/StatCard";
import { apiFetch } from "@/lib/api/client";

type Point = { day: string; count: number };
export type AnalyticsPayload = {
  kpis: Record<string, number>;
  trends: Record<string, Point[]>;
  usage: { name: string; platform: string; count: number }[];
  funnel90d: { step: string; users: number }[];
  accessLog: { adminId: string | null; targetUserId: string | null; createdAt: string }[];
};

const KPI_ORDER = [
  "activeUsers1d",
  "activeUsers7d",
  "activeUsers30d",
  "signups30d",
  "invoicesIssued30d",
  "navErrorRate30d",
  "assistantActions30d",
  "payingAccounts",
];

function formatKpi(key: string, value: number): string {
  return key === "navErrorRate30d" ? `${Math.round(value * 1000) / 10}%` : String(value);
}

/** Bars as boxes: no chart library, works the same on web and native. */
function Sparkline({ points }: { points: Point[] }) {
  const max = Math.max(1, ...points.map((p) => p.count));
  return (
    <HStack className="h-10 items-end gap-px">
      {points.map((p) => (
        <Box
          key={p.day}
          className="flex-1 rounded-sm bg-primary"
          style={{ height: `${Math.max(4, (p.count / max) * 100)}%` }}
        />
      ))}
    </HStack>
  );
}

export default function AdminAnalyticsScreen() {
  const { t } = useTranslation();
  const [data, setData] = React.useState<AnalyticsPayload | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    apiFetch<AnalyticsPayload>("/api/admin/analytics")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "error"));
  }, []);

  const first = data?.funnel90d[0]?.users ?? 0;

  return (
    <ScreenLayout header={<PageHeader title={t("admin.analytics.title")} subtitle={t("admin.analytics.subtitle")} />}>
      <VStack space="lg">
        {error ? <Text className="text-error-600">{error}</Text> : null}
        {!data && !error ? <Text className="text-muted-ink">{t("common.loading")}</Text> : null}
        {data ? (
          <>
            <HStack space="md" className="flex-wrap">
              {KPI_ORDER.map((key) => (
                <StatCard key={key} label={t(`admin.analytics.kpi.${key}`)} value={formatKpi(key, data.kpis[key] ?? 0)} />
              ))}
            </HStack>

            <Card className="p-4">
              <VStack space="md">
                <Text className="font-semibold text-ink">{t("admin.analytics.trends")}</Text>
                {Object.entries(data.trends).map(([name, points]) => (
                  <VStack key={name} space="xs">
                    <HStack className="justify-between">
                      <Text size="sm" className="text-ink">{name}</Text>
                      <Text size="sm" className="text-muted-ink">{points.reduce((a, p) => a + p.count, 0)}</Text>
                    </HStack>
                    <Sparkline points={points} />
                  </VStack>
                ))}
              </VStack>
            </Card>

            <Card className="p-4">
              <VStack space="sm">
                <Text className="font-semibold text-ink">{t("admin.analytics.funnel")}</Text>
                {data.funnel90d.map((s) => (
                  <HStack key={s.step} className="justify-between">
                    <Text size="sm" className="text-ink">{s.step}</Text>
                    <Text size="sm" className="text-muted-ink">
                      {s.users}
                      {first > 0 ? ` (${Math.round((s.users / first) * 100)}%)` : ""}
                    </Text>
                  </HStack>
                ))}
              </VStack>
            </Card>

            <Card className="p-4">
              <VStack space="sm">
                <Text className="font-semibold text-ink">{t("admin.analytics.usage")}</Text>
                {data.usage.length === 0 ? <Text size="sm" className="text-muted-ink">{t("admin.analytics.empty")}</Text> : null}
                {data.usage.map((u) => (
                  <HStack key={`${u.name}-${u.platform}`} className="justify-between">
                    <Text size="sm" className="text-ink">
                      {u.name}
                      {u.platform ? ` · ${u.platform}` : ""}
                    </Text>
                    <Text size="sm" className="text-muted-ink">{u.count}</Text>
                  </HStack>
                ))}
              </VStack>
            </Card>

            <Card className="p-4">
              <VStack space="sm">
                <Text className="font-semibold text-ink">{t("admin.analytics.accessLog")}</Text>
                {data.accessLog.length === 0 ? <Text size="sm" className="text-muted-ink">{t("admin.analytics.empty")}</Text> : null}
                {data.accessLog.map((a) => (
                  <Text key={`${a.createdAt}-${a.targetUserId}`} size="sm" className="text-muted-ink">
                    {new Date(a.createdAt).toLocaleString("hu-HU")} ·{" "}
                    {t("admin.analytics.accessLogEntry", { admin: a.adminId ?? "?", target: a.targetUserId ?? "?" })}
                  </Text>
                ))}
              </VStack>
            </Card>
          </>
        ) : null}
      </VStack>
    </ScreenLayout>
  );
}
