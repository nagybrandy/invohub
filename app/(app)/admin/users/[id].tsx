// app/(app)/admin/users/[id].tsx
// Admin: one user's activity timeline. Opening it is logged server-side.
import * as React from "react";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { PageHeader } from "@/components/layout/PageHeader";
import { ScreenLayout } from "@/components/layout/ScreenLayout";
import { apiFetch } from "@/lib/api/client";

type ActivityEvent = { id: string; name: string; platform: string | null; details: string; createdAt: string };

export default function AdminUserActivityScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [events, setEvents] = React.useState<ActivityEvent[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!id) return;
    apiFetch<{ events: ActivityEvent[] }>(`/api/admin/users/${encodeURIComponent(String(id))}/activity`)
      .then((r) => setEvents(r.events))
      .catch((e) => setError(e instanceof Error ? e.message : "error"));
  }, [id]);

  return (
    <ScreenLayout
      header={<PageHeader title={t("admin.analytics.activityTitle")} subtitle={t("admin.analytics.activitySubtitle")} />}
    >
      <VStack space="sm">
        {error ? <Text className="text-error-600">{error}</Text> : null}
        {!events && !error ? <Text className="text-muted-ink">{t("common.loading")}</Text> : null}
        {events && events.length === 0 ? <Text className="text-muted-ink">{t("admin.analytics.empty")}</Text> : null}
        {events?.map((e) => (
          <Card key={e.id} className="p-3">
            <HStack className="items-start justify-between gap-2">
              <VStack className="flex-1">
                <Text className="font-medium text-ink">{e.name}</Text>
                {e.details ? <Text size="sm" className="text-muted-ink">{e.details}</Text> : null}
              </VStack>
              <VStack className="items-end">
                <Text size="xs" className="text-muted-ink">{new Date(e.createdAt).toLocaleString("hu-HU")}</Text>
                {e.platform ? <Text size="xs" className="text-muted-ink">{e.platform}</Text> : null}
              </VStack>
            </HStack>
          </Card>
        ))}
      </VStack>
    </ScreenLayout>
  );
}
