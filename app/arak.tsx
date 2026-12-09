// app/arak.tsx
// Public pricing page (Hungarian URL; the copy follows the UI language).
import { useTranslation } from "react-i18next";
import { PricingScreen } from "@/components/marketing/PricingPage";
import { SeoHead } from "@/components/marketing/SeoHead";
import { routes } from "@/lib/navigation";
import { buildPageSeo } from "@/lib/seo";

export default function PricingRoute() {
  const { t } = useTranslation();
  const seo = buildPageSeo({
    title: t("pricing.meta.title"),
    description: t("pricing.meta.description"),
    path: routes.pricing as string,
  });

  return (
    <>
      <SeoHead seo={seo} />
      <PricingScreen />
    </>
  );
}
