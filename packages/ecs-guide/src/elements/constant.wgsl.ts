// © 2026 Adobe. MIT License. See /LICENSE for details.
import { StreamLanguage } from "@codemirror/language";
import { tokenizer } from "./internal/function.tokenizer.js";

/** WGSL: its keywords, attributes as keywords, and its types. */
export const wgsl = StreamLanguage.define(tokenizer(/^\/\//, word =>
    /^(fn|let|var|const|if|else|for|loop|return|break|continue|struct|true|false|select|bitcast)$/.test(word) ? "keyword"
        : /^(f32|i32|u32|bool|vec[234][fiu]?|mat\dx\d[fh]?|array|ptr|storage|read|read_write|uniform|private|workgroup|atomic)$/.test(word) ? "typeName" : null));
