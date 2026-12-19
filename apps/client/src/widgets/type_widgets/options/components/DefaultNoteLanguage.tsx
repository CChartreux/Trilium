import { useMemo } from "preact/hooks";

import { getAvailableLocales, t } from "../../../../services/i18n";
import { OptionCardSection } from "../../../react/Card";
import { useTriliumOption } from "../../../react/hooks/options";
import { LocaleSelector } from "./LocaleSelector";

/** Edits `defaultContentLanguage` on the Language & Region and Text Notes pages. */
export function DefaultNoteLanguage() {
    const [ defaultContentLanguage, setDefaultContentLanguage ] = useTriliumOption("defaultContentLanguage");
    // Anything a note can be written in, so this keeps the content-only right-to-left locales.
    const locales = useMemo(
        () => getAvailableLocales().filter(locale => !locale.devOnly || glob.isDev), []);

    return (
        <OptionCardSection
            name="default-content-language"
            label={t("i18n.default-content-language")}
            description={t("i18n.default-content-language-description")}
        >
            <LocaleSelector
                locales={locales}
                currentValue={defaultContentLanguage}
                onChange={setDefaultContentLanguage}
                defaultLocale={{ id: "", name: t("i18n.default-content-language-auto") }}
            />
        </OptionCardSection>
    );
}
