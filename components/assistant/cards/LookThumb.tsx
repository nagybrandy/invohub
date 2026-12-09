// components/assistant/cards/LookThumb.tsx
// Schematic top of an invoice page: layout rule/band/frame, accent colour,
// logo slot on the chosen side, grey bars. It is NOT a PDF render and says so
// in its accessibility label. The accent comes from a validated hex through a
// single flattened style object (a dynamic colour cannot be a class).
import { Image, StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";
import { Box } from "@/components/ui/box";
import type { LookSnapshot } from "@/lib/assistant/cards";

const HEX = /^#[0-9a-fA-F]{6}$/;

export type LookThumbProps = {
  snapshot: LookSnapshot;
  /** Local copy of a PNG/JPEG the user attached or stored (never an SVG, never sent anywhere). */
  logoUri?: string;
  testID?: string;
};

export function LookThumb({ snapshot, logoUri, testID }: LookThumbProps) {
  const { t } = useTranslation();
  const accent = HEX.test(snapshot.accentColor) ? snapshot.accentColor : "#3F6BC4";
  const accentBg = StyleSheet.flatten({ backgroundColor: accent });
  const accentBorder = StyleSheet.flatten({ borderColor: accent });
  const logoOnRight = snapshot.logoPosition === "right";
  const band = snapshot.layout === "band";
  const frame = snapshot.layout === "frame";
  const clean = snapshot.layout === "clean";
  const showLogo = snapshot.logoMode !== "none";
  const layoutName = t(`settings.pdfScreen.layout${snapshot.layout.charAt(0).toUpperCase()}${snapshot.layout.slice(1)}`, {
    defaultValue: snapshot.layout,
  });
  const logoName = t(
    snapshot.logoMode === "own"
      ? "settings.pdfScreen.logoOwn"
      : snapshot.logoMode === "none"
        ? "settings.pdfScreen.logoNone"
        : "settings.pdfScreen.logoMonogram",
  );

  return (
    <Box
      testID={testID}
      accessibilityLabel={t("assistant.look.thumbA11y", { layout: layoutName, logo: logoName })}
      accessible
      className={`h-[132px] w-[176px] phone:h-[112px] phone:w-[140px] overflow-hidden rounded-[6px] border bg-white ${
        frame ? "border-2" : "border-line-strong"
      }`}
      style={frame ? accentBorder : undefined}
    >
      <Box
        testID={testID ? `${testID}-header` : undefined}
        className={`flex-row items-center gap-2 px-2.5 py-2 ${logoOnRight ? "flex-row-reverse" : ""} ${band ? "" : clean ? "border-b-2" : ""}`}
        style={band ? accentBg : clean ? accentBorder : undefined}
      >
        {showLogo ? (
          <Box
            testID={testID ? `${testID}-logo` : undefined}
            className={`h-6 w-6 items-center justify-center overflow-hidden ${snapshot.logoMode === "own" && logoUri ? "" : "rounded-full"}`}
            style={snapshot.logoMode === "own" ? undefined : band ? StyleSheet.flatten({ backgroundColor: "#ffffff" }) : accentBg}
          >
            {snapshot.logoMode === "own" && logoUri ? (
              <Image source={{ uri: logoUri }} resizeMode="contain" accessibilityLabel="" className="h-full w-full" />
            ) : snapshot.logoMode === "own" ? (
              <Box className="h-full w-full rounded-[3px] bg-line-strong" />
            ) : null}
          </Box>
        ) : null}
        <Box className="h-2 flex-1 rounded-full" style={band ? StyleSheet.flatten({ backgroundColor: "#ffffff" }) : accentBg} />
      </Box>
      <Box className="gap-1.5 px-2.5 py-2">
        <Box className="h-1.5 w-3/4 rounded-full bg-line" />
        <Box className="h-1.5 w-1/2 rounded-full bg-line" />
        <Box className="h-1.5 w-5/6 rounded-full bg-line" />
        <Box className="h-1.5 w-2/3 rounded-full bg-line" />
      </Box>
    </Box>
  );
}
