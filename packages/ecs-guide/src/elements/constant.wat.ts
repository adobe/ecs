// © 2026 Adobe. MIT License. See /LICENSE for details.
import { StreamLanguage } from "@codemirror/language";
import { tokenizer } from "./internal/function.tokenizer.js";

/** WASM's text format: instructions and module fields as keywords, types as types, `$names` as labels. */
export const wat = StreamLanguage.define(tokenizer(/^;;/, word =>
    /^(i32|i64|f32|f64|v128|funcref|externref)$/.test(word) ? "typeName"
        : /^(module|type|func|param|result|local|import|export|memory|shared|offset|align)$/.test(word) ? "keyword"
            : word.includes(".") || /^(block|loop|if|else|end|br|br_if|call|drop|select|return|nop|unreachable)$/.test(word) ? "atom" : null));
