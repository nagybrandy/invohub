// lib/assistant/open-look-preview.ts
// "Teljes előnézet": the USER's own request to the existing sample-PDF route
// (POST /api/pdf-template renders with an unsaved template and writes nothing),
// opened with the existing PDF helpers. The model is not involved.
import { Platform } from "react-native";
import { getAuthBaseUrl } from "@/lib/auth-url";
import { createPdfObjectUrl, sharePdfBlob } from "@/lib/pdf-preview";

export async function openLookPreview(proposed: Record<string, unknown>): Promise<void> {
  const response = await fetch(`${getAuthBaseUrl()}/api/pdf-template`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(proposed),
  });
  if (!response.ok) throw new Error("preview failed");
  const blob = await response.blob();
  if (Platform.OS === "web") {
    window.open(createPdfObjectUrl(blob), "_blank", "noopener");
  } else {
    await sharePdfBlob(blob, "invoice-look-preview.pdf");
  }
}
