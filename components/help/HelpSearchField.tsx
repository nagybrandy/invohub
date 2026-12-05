// components/help/HelpSearchField.tsx
// The help search box (spec §4.7): searchbox semantics, 44x44 clear button.
// The caller owns the debounce (hooks/useHelpSearch).
import { Search, X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import { Input, InputField } from "@/components/ui/input";
import { Pressable } from "@/components/ui/pressable";
import { useIconColors } from "@/lib/theme/icon-colors";

export function HelpSearchField({
  value,
  onChangeText,
  onClear,
  className = "",
}: {
  value: string;
  onChangeText: (value: string) => void;
  onClear: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const icons = useIconColors();
  return (
    <Box accessibilityRole="search" className={`w-full ${className}`}>
    <Input className="h-11 w-full">
      <Search size={16} color={icons.faint} />
      <InputField
        testID="help-search-input"
        value={value}
        onChangeText={onChangeText}
        placeholder={t("help.searchPlaceholder")}
        accessibilityLabel={t("help.searchLabel")}
        role="searchbox"
        returnKeyType="search"
        onKeyPress={(e: { nativeEvent?: { key?: string } }) => {
          if (e.nativeEvent?.key === "Escape") onClear();
        }}
      />
      {value ? (
        <Pressable
          testID="help-search-clear"
          accessibilityRole="button"
          accessibilityLabel={t("help.searchClear")}
          onPress={onClear}
          className="h-11 w-11 items-center justify-center"
        >
          <X size={16} color={icons.muted} />
        </Pressable>
      ) : null}
    </Input>
    </Box>
  );
}
