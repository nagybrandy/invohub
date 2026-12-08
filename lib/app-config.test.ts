// lib/app-config.test.ts
// Guards the iOS/Android release config that App Store review depends on.
import appJson from "../app.json";
import easJson from "../eas.json";

const expo = (appJson as { expo: Record<string, any> }).expo;

describe("app.json release config", () => {
  it("shows the product name on the home screen", () => {
    expect(expo.name).toBe("InvoHub");
  });

  it("declares no non-exempt encryption (skips the export-compliance prompt)", () => {
    expect(expo.ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false);
  });

  it("ships a privacy manifest with the required-reason APIs the app uses", () => {
    const manifest = expo.ios.privacyManifests;
    expect(manifest.NSPrivacyTracking).toBe(false);
    expect(manifest.NSPrivacyTrackingDomains).toEqual([]);
    const types = manifest.NSPrivacyAccessedAPITypes.map((t: { NSPrivacyAccessedAPIType: string }) => t.NSPrivacyAccessedAPIType);
    expect(types).toEqual(
      expect.arrayContaining([
        "NSPrivacyAccessedAPICategoryUserDefaults",
        "NSPrivacyAccessedAPICategoryFileTimestamp",
        "NSPrivacyAccessedAPICategorySystemBootTime",
        "NSPrivacyAccessedAPICategoryDiskSpace",
      ])
    );
    for (const t of manifest.NSPrivacyAccessedAPITypes) {
      expect(t.NSPrivacyAccessedAPITypeReasons.length).toBeGreaterThan(0);
    }
  });

  it("is iPhone-only for the first release (no iPad screenshots needed)", () => {
    expect(expo.ios.supportsTablet).toBe(false);
  });
});

describe("eas.json production build", () => {
  const prod = (easJson as { build: Record<string, any> }).build.production;

  it("points the store build at the production API, never localhost", () => {
    const url: string = prod.env.EXPO_PUBLIC_AUTH_BASE_URL;
    expect(url).toMatch(/^https:\/\//);
    expect(url).not.toMatch(/localhost|127\.0\.0\.1/);
  });

  it("shows the in-app account deletion request in store builds (App Store 5.1.1(v))", () => {
    expect(prod.env.EXPO_PUBLIC_ACCOUNT_DELETION_ENABLED).toBe("true");
  });
});
