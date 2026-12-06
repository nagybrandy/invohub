// __tests__/mocks/button-spinner.tsx
// Button mock for component tests: like gluestack-ui.tsx's Button but with a
// ButtonSpinner, and `isDisabled` mirrored onto `disabled` so tests can assert it.
import * as React from "react";
import { Pressable as RNPressable, Text as RNText, View, type PressableProps, type TextProps } from "react-native";

export function Button({ children, isDisabled, onPress, ...props }: PressableProps & { isDisabled?: boolean; variant?: string; size?: string }) {
  return (
    <RNPressable {...props} onPress={isDisabled ? undefined : onPress} disabled={isDisabled} accessibilityState={{ disabled: !!isDisabled }}>
      {children}
    </RNPressable>
  );
}
export function ButtonText(props: TextProps) {
  return <RNText {...props} />;
}
export function ButtonSpinner() {
  return <View testID="button-spinner" />;
}
