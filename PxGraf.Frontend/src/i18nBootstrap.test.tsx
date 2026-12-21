import React from 'react';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { createInstance } from 'i18next';
import { initializeI18n } from './i18nBootstrap';

const { I18nextProvider, useTranslation } =
    jest.requireActual<typeof import('react-i18next')>('react-i18next');

function TranslationProbe() {
    const { t } = useTranslation();
    return <span>{t('greeting')}</span>;
}

describe('initializeI18n', () => {
    afterEach(() => {
        document.documentElement.removeAttribute('lang');
    });

    it('loads translations and updates the document language when changed', async () => {
        const instance = createInstance();
        await initializeI18n(instance, {
            en: { translation: { greeting: 'Hello' } },
            fi: { translation: { greeting: 'Hei' } },
        }, ['en', 'fi']);

        render(
            <I18nextProvider i18n={instance}>
                <TranslationProbe />
            </I18nextProvider>
        );

        expect(screen.getByText('Hello')).toBeInTheDocument();

        await act(async () => {
            await instance.changeLanguage('fi');
        });

        expect(screen.getByText('Hei')).toBeInTheDocument();
        expect(document.documentElement).toHaveAttribute('lang', 'fi');
    });
});
