import type { GlossaryTerm } from "@triliumnext/ckeditor5/src/plugins/glossary.js";

import type FNote from "../entities/fnote.js";
import dialog from "./dialog.js";
import froca from "./froca.js";
import { t } from "./i18n.js";
import type LoadResults from "./load_results.js";
import noteCreateService from "./note_create.js";
import server from "./server.js";
import toast from "./toast.js";
import { escapeHtml } from "./utils.js";

/** The hidden folder of the glossary. Every note below it is a term, except the folders. */
export const GLOSSARY_ROOT = "_dictionaries";
/** The label that gives a term other spellings it is also found by. */
const ALIAS_LABEL = "alias";

let terms: GlossaryTerm[] = [];
/** The notes of the glossary, the folders included, whose changes load the terms again. */
let knownNoteIds = new Set<string>([ GLOSSARY_ROOT ]);
let loading: Promise<void> | undefined;
let reloadTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

/**
 * The configuration of the `Glossary` plugin of the text editor: the terms, loaded on first use,
 * and the address that the note tooltip previews the definition of.
 */
export function getGlossaryConfig() {
    void ensureLoaded();
    return {
        getTerms: () => terms,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        getHref: (noteId: string) => `#root/_hidden/${GLOSSARY_ROOT}/${noteId}`
    };
}

/** Loads the terms again when a note, branch or label of the glossary changed. */
export function handleGlossaryChanges(loadResults: LoadResults) {
    const touches = loadResults.getNoteIds().some((noteId) => knownNoteIds.has(noteId))
        || loadResults.getBranchRows().some((row) => knownNoteIds.has(row.parentNoteId ?? "") || knownNoteIds.has(row.noteId ?? ""))
        || loadResults.getAttributeRows().some((row) => knownNoteIds.has(row.noteId ?? ""));
    if (!touches) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => void load(), 100);
}

/**
 * Saves `selection` as a term of the glossary with the definition the user types, or changes the
 * definition of the term of that name.
 */
export async function addGlossaryTerm(selection: string) {
    const term = selection.replace(/\s+/g, " ").trim();
    if (!term) return;
    await ensureLoaded();
    const existing = await findTermNote(term);
    const definition = await dialog.prompt({
        title: t(existing ? "glossary.edit_title" : "glossary.add_title"),
        message: t("glossary.definition_of", { term }),
        defaultValue: existing ? toPlainText((await existing.getContent()) ?? "") : ""
    });
    if (definition === null) return;
    const content = `<p>${escapeHtml(definition.trim())}</p>`;
    if (existing) {
        await server.put(`notes/${existing.noteId}/data`, { content });
    } else {
        await noteCreateService.createNote(GLOSSARY_ROOT, {
            title: term, content, type: "text", activate: false
        });
    }
    toast.showMessage(t("glossary.saved", { term }));
    await load();
}

function ensureLoaded() {
    loading ??= load();
    return loading;
}

async function load() {
    const root = await froca.getNote(GLOSSARY_ROOT, true);
    const found: GlossaryTerm[] = [];
    const seen = new Set<string>([ GLOSSARY_ROOT ]);
    const visit = async (note: FNote) => {
        for (const child of await note.getChildNotes()) {
            if (seen.has(child.noteId)) continue;
            seen.add(child.noteId);
            if (child.type === "book" || child.hasChildren()) {
                await visit(child);
            }
            if (child.type !== "book" && child.title.trim()) {
                found.push({ id: child.noteId, term: child.title, aliases: child.getOwnedLabels(ALIAS_LABEL).map((label) => label.value).filter((value) => !!value) });
            }
        }
    };
    if (root) await visit(root);
    terms = found;
    knownNoteIds = seen;
    for (const listener of listeners) listener();
}

async function findTermNote(term: string) {
    const match = terms.find((candidate) => candidate.term.localeCompare(term, undefined, { sensitivity: "accent" }) === 0);
    return match ? await froca.getNote(match.id) : null;
}

function toPlainText(html: string) {
    return new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() ?? "";
}
