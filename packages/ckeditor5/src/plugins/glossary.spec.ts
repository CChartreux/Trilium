import { type ClassicEditor, Essentials, Paragraph, CodeBlock, Code } from "ckeditor5";
import { afterEach, describe, expect, it } from "vitest";

import { createTestEditor } from "../../test/editor-kit.js";
import Glossary, { createGlossaryMatcher, type GlossaryTerm } from "./glossary.js";

describe("createGlossaryMatcher", () => {
    const find = (terms: GlossaryTerm[], text: string) =>
        createGlossaryMatcher(terms)(text).map(({ id, start, end }) => `${id}:${text.slice(start, end)}`);

    it("finds whole words in any case, with plural and possessive endings and punctuation around", () => {
        const terms = [ { id: "cable", term: "Koaxialkabel" }, { id: "dep", term: "dependency" }, { id: "fft", term: "FFT" } ];
        expect(find(terms, "Ein koaxialkabel, zwei Koaxialkabeln. (FFT's) dependencies!"))
            .toEqual([ "cable:koaxialkabel", "cable:Koaxialkabeln", "fft:FFT's", "dep:dependencies" ]);
        expect(find(terms, "Koaxialkabelstecker and FFTW")).toEqual([]);
    });

    it("prefers the longer term, matches across spaces and finds aliases", () => {
        const terms = [
            { id: "short", term: "transfer" },
            { id: "long", term: "transfer function", aliases: [ "Übertragungsfunktion" ] }
        ];
        expect(find(terms, "The transfer  functions, a transfer, die Übertragungsfunktionen."))
            .toEqual([ "long:transfer  functions", "short:transfer", "long:Übertragungsfunktionen" ]);
        expect(find([], "anything")).toEqual([]);
    });
});

describe("Glossary", () => {
    let editor: ClassicEditor | undefined;
    let notify = () => {};

    afterEach(async () => {
        await editor?.destroy();
        editor = undefined;
    });

    async function create(terms: GlossaryTerm[]) {
        const created = await createTestEditor([ Essentials, Paragraph, CodeBlock, Code, Glossary ], {
            glossary: {
                getTerms: () => terms,
                subscribe: (listener) => {
                    notify = listener;
                    return () => { notify = () => {}; };
                },
                getHref: (id) => `#root/_hidden/_dictionaries/${id}`
            }
        });
        editor = created;
        return created;
    }

    const underlined = (instance: ClassicEditor) => [ ...(instance.editing.view.getDomRoot()?.querySelectorAll(".tn-glossary-term") ?? []) ]
        .map((element) => `${element.textContent}@${element.getAttribute("data-href")}`);

    it("underlines the terms in the editing view only, and leaves code alone", async () => {
        const instance = await create([ { id: "t1", term: "sampling" } ]);
        instance.setData("<p>Sampling and <code>sampling</code>.</p><pre><code class=\"language-plaintext\">sampling</code></pre>");
        instance.plugins.get(Glossary).scan();

        expect(underlined(instance)).toEqual([ "Sampling@#root/_hidden/_dictionaries/t1" ]);
        expect(instance.getData()).not.toContain("tn-glossary-term");
    });

    it("finds new terms when the glossary changes and follows edits", async () => {
        const terms: GlossaryTerm[] = [];
        const instance = await create(terms);
        instance.setData("<p>Aliasing appears.</p>");
        instance.plugins.get(Glossary).scan();
        expect(underlined(instance)).toEqual([]);

        terms.push({ id: "a", term: "aliasing" });
        notify();
        instance.plugins.get(Glossary).scan();
        expect(underlined(instance)).toEqual([ "Aliasing@#root/_hidden/_dictionaries/a" ]);

        instance.setData("<p>No term.</p>");
        instance.plugins.get(Glossary).scan();
        expect(underlined(instance)).toEqual([]);
    });
});
