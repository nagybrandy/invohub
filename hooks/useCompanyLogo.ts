// hooks/useCompanyLogo.ts
// The account's invoice logo: load, upload (replace) and remove.
import * as React from "react";
import { ApiError, apiFetch } from "@/lib/api/client";
import type { StoredLogo } from "@/lib/companies/logo-service";

export type LogoErrorKey = "tooLarge" | "unsupportedType" | "unsafeSvg" | "companyRequired" | "failed";

export function useCompanyLogo() {
  const [logo, setLogo] = React.useState<StoredLogo | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<LogoErrorKey | null>(null);

  React.useEffect(() => {
    let live = true;
    apiFetch<{ logo: StoredLogo | null }>("/api/company/logo")
      .then((data) => live && setLogo(data.logo))
      .catch(() => undefined)
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);

  const run = React.useCallback(async (call: () => Promise<{ logo: StoredLogo | null }>) => {
    setBusy(true);
    setError(null);
    try {
      const data = await call();
      setLogo(data.logo);
      return data.logo;
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setError(
        code === "tooLarge" || code === "unsupportedType" || code === "unsafeSvg" || code === "companyRequired"
          ? code
          : "failed"
      );
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);

  const upload = React.useCallback(
    (base64: string) =>
      run(() => apiFetch("/api/company/logo", { method: "POST", body: JSON.stringify({ base64 }) })),
    [run]
  );
  const remove = React.useCallback(() => run(() => apiFetch("/api/company/logo", { method: "DELETE" })), [run]);

  return { logo, loading, busy, error, upload, remove };
}
