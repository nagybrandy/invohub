// components/help/HelpHeading.tsx
// A heading with an explicit level (h1/h2/h3), independent of Gluestack's
// size -> tag mapping. Web renders the chosen tag via `as`; every platform
// also gets aria-level + the header role.
import type { ReactNode } from "react";
import { Platform } from "react-native";
import { Heading } from "@/components/ui/heading";

export function HelpHeading({
  level,
  className,
  children,
  testID,
}: {
  level: 1 | 2 | 3;
  className?: string;
  children: ReactNode;
  testID?: string;
}) {
  return (
    <Heading
      testID={testID}
      accessibilityRole="header"
      aria-level={level}
      {...(Platform.OS === "web" ? { as: `h${level}` } : {})}
      className={className}
    >
      {children}
    </Heading>
  );
}
