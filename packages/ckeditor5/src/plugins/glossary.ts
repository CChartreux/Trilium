import "../theme/glossary.css";

import { type ModelElement, type ModelRange, Plugin } from "ckeditor5";

/** A term of the glossary, with the other spellings it is also found by. */
export interface GlossaryTerm {
    id: string;
    term: string;
    aliases?: string[];
}

/** Where a term occurs in a text: from `start` up to `end`, as offsets of the text. */
export interface GlossaryMatch {
    id: string;
    start: number;
    end: number;
}

const MARKER_GROUP = "glossary";
const TERM_CLASS = "tn-glossary-term";
/** How long the document rests after a change before its terms are found again, in milliseconds. */
const SCAN_DELAY = 250;
/**
 * The endings a word takes in a plural or a possessive, in English and German: the term is found
 * with any one of them on its last word.
 */
const ENDINGS = [ "s", "es", "e", "en", "n", "er", "ern", "'s", "’s", "'", "’" ];

/**
 * Finds the terms of the glossary in a text: whole words, in any case, with a plural or possessive
 * ending on the last word, `y` → `ies` included, and any run of spaces between the words of a term.
 * A longer term wins over a shorter one at the same place.
 */
export function createGlossaryMatcher(terms: GlossaryTerm[]): (text: string) => GlossaryMatch[] {
    const spellings = terms
        .flatMap(({ id, term, aliases = [] }) => [ term, ...aliases ].map((spelling) => ({ id, spelling: spelling.trim() })))
        .filter(({ spelling }) => spelling.length > 0)
        .sort((a, b) => b.spelling.length - a.spelling.length);
    if (!spellings.length) return () => [];

    const endings = ENDINGS.map(escapeRegExp).join("|");
    const pattern = spellings.map(({ spelling }) => {
        const words = spelling.split(/\s+/).map(escapeRegExp).join("\\s+");
        const plural = /[^aeiou]y$/i.test(spelling) ? `|${words.slice(0, -1)}ies` : "";
        return `((?:${words})(?:${endings})?${plural})`;
    }).join("|");
    const regExp = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`, "giu");

    return (text) => {
        const matches: GlossaryMatch[] = [];
        for (const match of text.matchAll(regExp)) {
            const group = match.findIndex((value, index) => index > 0 && value !== undefined);
            const index = match.index ?? 0;
            matches.push({ id: spellings[group - 1].id, start: index, end: index + match[0].length });
        }
        return matches;
    };
}

/**
 * Underlines the terms of the glossary wherever they occur in the note, in the color of the
 * numbering, and gives each one the address of its note, which the host shows the definition of on
 * hover. The underlines are markers of the editing view only, so they are never saved with the
 * note. Code blocks and inline code are left out.
 */
export default class Glossary extends Plugin {

    static get pluginName() {
        return "Glossary" as const;
    }

    private matcher: (text: string) => GlossaryMatch[] = () => [];
    private timeout?: ReturnType<typeof setTimeout>;
    private unsubscribe?: () => void;

    init() {
        const editor = this.editor;
        const config = editor.config.get("glossary");
        if (!config) return;

        editor.conversion.for("editingDowncast").markerToHighlight({
            model: MARKER_GROUP,
            view: (data) => ({
                classes: TERM_CLASS,
                attributes: { "data-href": config.getHref(data.markerName.split(":")[1]) },
                priority: 5
            })
        });

        const update = () => {
            this.matcher = createGlossaryMatcher(config.getTerms());
            this.schedule(0);
        };
        this.unsubscribe = config.subscribe?.(update);
        this.listenTo(editor.model.document, "change:data", () => this.schedule(SCAN_DELAY));
        this.listenTo(editor.data, "set", () => this.schedule(0), { priority: "lowest" });
        editor.on("ready", update);
    }

    override destroy() {
        clearTimeout(this.timeout);
        this.unsubscribe?.();
        super.destroy();
    }

    private schedule(delay: number) {
        clearTimeout(this.timeout);
        this.timeout = setTimeout(() => this.scan(), delay);
    }

    /** Marks every term in the document, keeping the markers that stay where they are. */
    scan() {
        const editor = this.editor;
        if (editor.state === "destroyed") return;
        // Changing the view while a word is composed would break the composition.
        if (editor.editing.view.document.isComposing) {
            this.schedule(SCAN_DELAY);
            return;
        }
        const model = editor.model;
        const wanted: { id: string; range: ModelRange }[] = [];
        for (const root of model.document.getRoots()) {
            if (root.rootName === "$graveyard") continue;
            for (const { item } of model.createRangeIn(root).getWalker({ ignoreElementEnd: true })) {
                if (!item.is("element") || item.is("element", "codeBlock") || !model.schema.checkChild(item, "$text")) continue;
                for (const { id, start, end } of this.matcher(getBlockText(item))) {
                    wanted.push({ id, range: model.createRange(model.createPositionAt(item, start), model.createPositionAt(item, end)) });
                }
            }
        }

        const existing = [ ...model.markers.getMarkersGroup(MARKER_GROUP) ];
        const kept = new Set<string>();
        const added = wanted.filter(({ id, range }) => {
            const same = existing.find((marker) => !kept.has(marker.name)
                && marker.name.split(":")[1] === id && marker.getRange().isEqual(range));
            if (same) kept.add(same.name);
            return !same;
        });
        const removed = existing.filter((marker) => !kept.has(marker.name));
        if (!added.length && !removed.length) return;

        model.change((writer) => {
            for (const marker of removed) writer.removeMarker(marker);
            let counter = 0;
            for (const { id, range } of added) {
                let name: string;
                do {
                    name = `${MARKER_GROUP}:${id}:${counter++}`;
                } while (model.markers.has(name));
                writer.addMarker(name, { range, usingOperation: false, affectsData: false });
            }
        });
    }
}

/**
 * The text of a block, with a character for each element in it, so that an offset of the text is
 * an offset in the block. Inline code takes spaces, so no term is found in it.
 */
function getBlockText(block: ModelElement) {
    return [ ...block.getChildren() ].map((child) => {
        if (!child.is("$text")) return "￼";
        return child.hasAttribute("code") ? " ".repeat(child.data.length) : child.data;
    }).join("");
}

function escapeRegExp(text: string) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

declare module "ckeditor5" {
    interface EditorConfig {
        glossary?: {
            /** The terms to underline. */
            getTerms(): GlossaryTerm[];
            /** Calls `listener` whenever the terms change, and returns the function that stops it. */
            subscribe?(listener: () => void): () => void;
            /** The address of the note of a term, which a hover previews. */
            getHref(id: string): string;
        };
    }
}
