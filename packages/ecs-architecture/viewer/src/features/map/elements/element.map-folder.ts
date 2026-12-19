// © 2026 Adobe. MIT License. See /LICENSE for details.
/**
 * `<map-folder>`: a folder, which opens and folds: `heading` names it and `variant` says what it is, a `group` of
 * folders, or a `module`. `open` opens it; while `foldable` a user opens and folds it too,
 * which dispatches `folder-toggle`, and otherwise its heading has no caret. While `focusable`, its heading has a button dispatching `folder-focus`. While `expandable`, a
 * feature with sub-features, its heading has a button showing whether they're `expanded`, dispatching `feature-expand`.
 * A `tag`, such as `archetype`, says what it is beside its heading, and each of its `documents` is a button there, which a
 * click on pins without folding it. What it holds goes in `body`.
 */
export class MapFolder extends HTMLElement {
    #parts: Parts | null = null;

    get heading(): string {
        return this.#built().name.textContent ?? "";
    }

    set heading(value: string) {
        this.#built().name.textContent = value;
    }

    get tag(): string {
        return this.#built().tag.textContent ?? "";
    }

    set tag(value: string) {
        const { tag } = this.#built();
        tag.textContent = value;
        tag.hidden = value === "";
    }

    get variant(): MapFolderVariant {
        return this.#variant;
    }

    set variant(value: MapFolderVariant) {
        this.#variant = value;
        this.#built().details.className = `folder ${value}`;
    }

    get open(): boolean {
        return this.#built().details.open;
    }

    set open(value: boolean) {
        this.#open = value;
        this.#built().details.open = value;
    }

    get foldable(): boolean {
        return !this.#built().summary.classList.contains("unfoldable");
    }

    set foldable(value: boolean) {
        this.#built().summary.classList.toggle("unfoldable", !value);
    }

    get focusable(): boolean {
        return !this.#built().focus.hidden;
    }

    set focusable(value: boolean) {
        this.#built().focus.hidden = !value;
    }

    get expandable(): boolean {
        return !this.#built().expand.hidden;
    }

    set expandable(value: boolean) {
        this.#built().expand.hidden = !value;
    }

    get expanded(): boolean {
        return this.#built().expand.getAttribute("aria-expanded") === "true";
    }

    set expanded(value: boolean) {
        const { expand } = this.#built();
        expand.setAttribute("aria-expanded", String(value));
        expand.textContent = value ? "⊟" : "⊞";
        expand.title = value ? "Hide its sub-features" : "Show its sub-features";
    }

    /** The names of its documents, each a button beside its heading. */
    get documents(): readonly string[] {
        return this.#built().documents.map(button => button.textContent ?? "");
    }

    set documents(names: readonly string[]) {
        const parts = this.#built();
        for (const button of parts.documents) button.remove();
        parts.documents = names.map(name => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "folder-doc";
            // A place, so a click on it pins its node.
            button.setAttribute("place", "");
            button.textContent = name;
            // The button is in the heading, whose clicks fold the folder.
            button.addEventListener("click", event => event.preventDefault());
            parts.expand.before(button);
            return button;
        });
    }

    /** The button of the document at `index`, null past the last. */
    documentAt(index: number): HTMLButtonElement | null {
        return this.#built().documents[index] ?? null;
    }

    /** What it holds. */
    get body(): HTMLElement {
        return this.#built().body;
    }

    /** Its heading, which stays showing while it's folded. */
    get summary(): HTMLElement {
        return this.#built().summary;
    }

    #variant: MapFolderVariant = "group";
    /** Whether it's open as last set or toggled, so only a user's toggle dispatches `folder-toggle`. */
    #open = false;

    #built(): Parts {
        if (this.#parts !== null) return this.#parts;
        const details = this.appendChild(document.createElement("details"));
        details.className = "folder group";
        const summary = details.appendChild(document.createElement("summary"));
        const name = summary.appendChild(document.createElement("span"));
        const tag = summary.appendChild(document.createElement("span"));
        tag.className = "folder-tag";
        tag.hidden = true;
        const expand = summary.appendChild(document.createElement("button"));
        expand.className = "folder-expand";
        expand.hidden = true;
        name.className = "folder-name";
        const focus = summary.appendChild(document.createElement("button"));
        focus.className = "folder-focus";
        focus.title = "Show only this folder";
        focus.textContent = "⤢";
        focus.hidden = true;
        const body = details.appendChild(document.createElement("div"));
        body.className = "folder-body";
        expand.addEventListener("click", event => {
            event.preventDefault();
            this.dispatchEvent(new CustomEvent("feature-expand", { detail: null, bubbles: true }));
        });
        focus.addEventListener("click", event => {
            // The button is in the heading, whose clicks fold the folder.
            event.preventDefault();
            this.dispatchEvent(new CustomEvent("folder-focus", { detail: null, bubbles: true }));
        });
        summary.addEventListener("click", event => {
            if (summary.classList.contains("unfoldable")) event.preventDefault();
        });
        details.addEventListener("toggle", () => {
            if (details.open === this.#open) return;
            this.#open = details.open;
            this.dispatchEvent(new CustomEvent("folder-toggle", { detail: null, bubbles: true }));
        });
        this.#parts = { details, summary, name, tag, expand, focus, body, documents: [] };
        this.expanded = false;
        return this.#parts;
    }
}

/** What a folder is: a group of folders, or a module. */
type MapFolderVariant = "group" | "module";

type Parts = { readonly details: HTMLDetailsElement; readonly summary: HTMLElement; readonly name: HTMLElement; readonly tag: HTMLElement; readonly expand: HTMLButtonElement; readonly focus: HTMLButtonElement; readonly body: HTMLElement; documents: HTMLButtonElement[] };

type MapFolderEvents = {
    readonly "folder-focus": CustomEvent<null>;
    readonly "folder-toggle": CustomEvent<null>;
    readonly "feature-expand": CustomEvent<null>;
};

declare global {
    interface HTMLElementTagNameMap {
        "map-folder": MapFolder;
    }
    interface HTMLElementEventMap extends MapFolderEvents {}
}
