// lib/i18n/index.ts
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "@/lib/i18n/locales/en";
import hu from "@/lib/i18n/locales/hu";
import ar from "@/lib/i18n/locales/ar";
import fa from "@/lib/i18n/locales/fa";
import es from "@/lib/i18n/locales/es";
import ru from "@/lib/i18n/locales/ru";
import de from "@/lib/i18n/locales/de";
import fr from "@/lib/i18n/locales/fr";

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    hu: { translation: hu },
    ar: { translation: ar },
    fa: { translation: fa },
    es: { translation: es },
    ru: { translation: ru },
    de: { translation: de },
    fr: { translation: fr },
  },
  lng: "hu",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

export default i18n;
