// A radio group of chips, shared by the assistant's form cards.
import * as React from "react";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";

export function Chips<T extends string>({ options, value, onChange, label, testPrefix, disabled }: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  label: string;
  testPrefix: string;
  disabled: boolean;
}) {
  return (
    <HStack className="flex-wrap gap-1.5" accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            testID={`${testPrefix}-${o.value}`}
            onPress={() => onChange(o.value)}
            className={`min-h-[40px] phone:min-h-[44px] justify-center rounded-control border px-3 ${selected ? "border-primary bg-primary-wash" : "border-line bg-surface"}`}
          >
            <Text className={`text-[13px] ${selected ? "font-semibold text-primary-ink" : "text-ink"}`}>{o.label}</Text>
          </Pressable>
        );
      })}
    </HStack>
  );
}
