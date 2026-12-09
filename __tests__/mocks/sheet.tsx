// __tests__/mocks/sheet.tsx
// Sheet mock for component tests: renders title, body and footer inline when open.
import * as React from "react";
import { Text as RNText, View } from "react-native";

export function Sheet({ open, title, children, footer, testID = "sheet" }: { open: boolean; title?: string; children?: React.ReactNode; footer?: React.ReactNode; testID?: string }) {
  if (!open) return null;
  return (
    <View testID={testID}>
      {title ? <RNText accessibilityRole="header">{title}</RNText> : null}
      {children}
      {footer}
    </View>
  );
}
