// lib/companies/pick-logo.native.ts
// TODO(needs-human-review): the repo has no native file/image picker
// dependency (expo-image-picker / expo-document-picker). Until one is added
// native users upload their logo from the web app; preview and remove work.
export const LOGO_ACCEPT = "image/png,image/jpeg,image/svg+xml";
export const logoPickerSupported = false;

export async function pickLogoFile(): Promise<string | null> {
  return null;
}
