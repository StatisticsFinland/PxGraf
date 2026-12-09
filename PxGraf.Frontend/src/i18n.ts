/* istanbul ignore file */

import i18n from "i18next";
import { initializeI18n } from "./i18nBootstrap";

interface TranslationContent {
    [key: string]: unknown;
}

interface TranslationsConfig {
    availableTranslations: string[];
}

// Import all JSON files from the localization folder
const localizationFiles: Record<string, { default: TranslationContent }> = import.meta.glob('./localization/*.json', {eager: true});

async function loadTranslations() {
    // Check if translationsConfig.json is among the imported files
    const translationsConfigPath: string = './localization/translationsConfig.json';
    const translationsConfig: TranslationsConfig | null =
        localizationFiles[translationsConfigPath]?.default as unknown as TranslationsConfig ??
        null;

    // Define available languages primarily from translationsConfig.json, otherwise from the imported file names
    const availableLanguages = translationsConfig?.availableTranslations ?? Object.keys(localizationFiles)
        .map(file => file.replace('./localization/', '').replace('.json', ''))
        .filter(lang => lang !== 'translationsConfig');

    // Load translations for available languages
    const resources = Object.fromEntries(
        availableLanguages.map(lang => [
            lang,
            { translation: localizationFiles[`./localization/${lang}.json`]?.default },
        ])
    );

    return { resources, availableLanguages };
}

async function initI18n() {
    const { resources, availableLanguages } = await loadTranslations();
    await initializeI18n(i18n, resources, availableLanguages);
}

initI18n();
export default i18n;