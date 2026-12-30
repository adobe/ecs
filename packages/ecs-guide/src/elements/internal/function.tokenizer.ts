// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { StreamParser } from "@codemirror/language";

/** A line-at-a-time tokenizer: comments from `comment`, strings in double quotes, numbers, then words by `wordTag`. */
export const tokenizer = (comment: RegExp, wordTag: (word: string) => string | null): StreamParser<{ readonly block: boolean }> => ({
    token: stream => {
        if (stream.eatSpace()) return null;
        if (stream.match(comment)) {
            stream.skipToEnd();
            return "comment";
        }
        if (stream.match(/^"(?:[^"\\]|\\.)*"/)) return "string";
        if (stream.match(/^[-+]?(?:0x[0-9a-fA-F_]+|(?:\d[\d_]*\.?\d*(?:[eE][-+]?\d+)?)|inf|nan(?::0x[0-9a-f]+)?)[uif]?(?:32|16)?\b/)) return "number";
        if (stream.match(/^\$[\w.$]+/)) return "labelName";
        const word = stream.match(/^[A-Za-z_][\w.]*/);
        if (typeof word === "object" && word !== null) return wordTag(word[0]);
        stream.next();
        return null;
    },
    startState: () => ({ block: false }),
});
