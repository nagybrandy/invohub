// components/dashboard/DashboardStatList.tsx
// Phones only (compact pass 2026-12-07, B5): the two Főoldal stat cards merge
// into ONE card of two rows — label + period line on the left, amount on the
// right — instead of two 139px cards side by side. Same values, same testIDs.
import { Info } from "lucide-react-native";
import { Box } from "@/components/ui/box";
import { Card } from "@/components/ui/card";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { Tooltip } from "@/components/ui/tooltip";
import { splitMoney } from "@/lib/dashboard/money-parts";
import { useIconColors } from "@/lib/theme/icon-colors";

export type DashboardStatRow = {
  testID: string;
  label: string;
  /** Already formatted money, e.g. "810 425 Ft". */
  amount: string;
  sub: string;
  info?: string;
  infoLabel?: string;
};

export function DashboardStatList({ rows, loading = false }: { rows: DashboardStatRow[]; loading?: boolean }) {
  const icons = useIconColors();
  return (
    <Card testID="dashboard-stat-list" className="gap-0 overflow-hidden p-0">
      {rows.map((row, index) => {
        const money = splitMoney(row.amount);
        const rowClass = `min-h-11 flex-row items-center justify-between gap-3 px-4 py-1.5 ${index > 0 ? "border-t border-line" : ""}`;
        if (loading) {
          return (
            <Box key={row.testID} testID={`${row.testID}-skeleton`} className={rowClass}>
              <Box className="gap-1">
                <Box className="h-3 w-24 animate-pulse rounded bg-neutral-wash" />
                <Box className="h-3 w-32 animate-pulse rounded bg-neutral-wash" />
              </Box>
              <Box className="h-5 w-20 animate-pulse rounded bg-neutral-wash" />
            </Box>
          );
        }
        return (
          <Box key={row.testID} testID={row.testID} className={rowClass}>
            <Box className="min-w-0 flex-1">
              <HStack className="items-center gap-2">
                <Text className="min-w-0 shrink text-[13px] font-medium text-ink">{row.label}</Text>
                {row.info ? (
                  <Tooltip content={row.info} testID={`${row.testID}-tooltip`}>
                    <Pressable
                      testID={`${row.testID}-info`}
                      accessibilityRole="button"
                      accessibilityLabel={row.infoLabel ?? row.label}
                      className="-m-[13px] h-11 w-11 items-center justify-center"
                    >
                      <Box className="h-[18px] w-[18px] items-center justify-center rounded-full border border-line-strong">
                        <Info size={10} color={icons.muted} />
                      </Box>
                    </Pressable>
                  </Tooltip>
                ) : null}
              </HStack>
              <Text className="text-xs text-muted-ink" numberOfLines={1}>
                {row.sub}
              </Text>
            </Box>
            <HStack className="shrink-0 items-baseline gap-1">
              <Text className="text-[17px] font-bold tabular-nums text-ink">{money.value}</Text>
              {money.unit ? <Text className="text-xs font-semibold text-muted-ink">{money.unit}</Text> : null}
            </HStack>
          </Box>
        );
      })}
    </Card>
  );
}
