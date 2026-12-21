import type { i18n as I18nInstance, Resource } from "i18next";
import detector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

export async function initializeI18n(
    instance: I18nInstance,
    resources: Resource,
    availableLanguages: string[],
): Promise<void> {
    instance.on('languageChanged', (lng) => {
        document.documentElement.setAttribute('lang', lng);
    });

    await instance
        .use(detector)
        .use(initReactI18next)
        .init({
            resources,
            fallbackLng: availableLanguages[0],
            interpolation: {
                escapeValue: false,
            },
        });
}
