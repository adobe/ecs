// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Node } from 'estree';
import { children } from './estree.js';

/**
 * The code from `start` to `end` with the rewrites inside it made, and with `added` made too, which hold only there: an
 * element's members as a loop reads them, wherever inside the rewrites around them they are.
 */
export type Slice = (start: number, end: number, added?: readonly Rewrite[]) => string;

/**
 * A replacement of the code from `start` to `end`, its text written from slices of that code, so what's rewritten inside
 * it stays rewritten. It may read all of its range, to wrap it, or parts of it, taking the rest apart.
 */
export type Rewrite = { readonly start: number; readonly end: number; readonly text: (slice: Slice) => string };

/** A rewrite putting `before` and `after` around the code from `start` to `end`. */
export const wrapping = ({ start, end }: { readonly start: number; readonly end: number }, before: string, after: string): Rewrite =>
    ({ start, end, text: slice => `${before}${slice(start, end)}${after}` });

/**
 * `rewrites` with those that keep each node's text whole wherever a rewrite puts it: a sequence in parentheses, which
 * its node's range leaves out, so it stays one argument; and a shorthand property's value, once rewritten, after its key.
 */
export const withWholeNodes = (program: Node, rewrites: readonly Rewrite[]): readonly Rewrite[] => {
    const inner: Rewrite[] = [];
    const outer: Rewrite[] = [];
    const ranges = new Set(rewrites.map(({ start, end }) => `${start} ${end}`));
    const visit = (node: Node, parent: Node | null): void => {
        // A statement's or a loop's sequence is never an argument, and one starting a line would call the line before it.
        if (node.type === "SequenceExpression" && parent?.type !== "ExpressionStatement" && parent?.type !== "ForStatement") inner.push(wrapping(node, "(", ")"));
        if (node.type === "ObjectExpression") {
            for (const property of node.properties) {
                if (property.type === "Property" && property.shorthand && property.key.type === "Identifier" && ranges.has(`${property.value.start} ${property.value.end}`)) {
                    outer.push(wrapping(property.value, `${property.key.name}: `, ""));
                }
            }
        }
        for (const child of children(node)) visit(child, node);
    };
    visit(program, null);
    return [...inner, ...rewrites, ...outer];
};

/** Rewrites with each before those inside it; of two of one range, the later given is the outer. */
const outermostFirst = (rewrites: readonly Rewrite[]): readonly Rewrite[] => rewrites.map((rewrite, order) => ({ rewrite, order }))
    .sort((a, b) => a.rewrite.start - b.rewrite.start || b.rewrite.end - a.rewrite.end || b.order - a.order).map(({ rewrite }) => rewrite);

/** How many lines a text ends. */
const linesIn = (text: string): number => text.split("\n").length - 1;

/** Slices `code` with those of `ordered` from `first` on, for the text of `within`, whose own they follow. */
const slicing = (code: string, ordered: readonly Rewrite[], first: number, within: Rewrite | null): Slice => (start, end, added = []) => {
    if (within !== null && (start < within.start || end > within.end)) throw new Error(`internal: a rewrite of ${within.start}–${within.end} reads ${start}–${end}`);
    if (added.length > 0) return slicing(code, outermostFirst([...added, ...ordered.slice(first).reverse()]), 0, within)(start, end);
    let text = "";
    let at = start;
    for (let i = first; i < ordered.length; i++) {
        const rewrite = ordered[i];
        if (rewrite.start >= end) break;
        // Before the slice, or inside a rewrite made; or around the slice, taken apart by the rewrite reading it.
        if (rewrite.end <= at || (rewrite.start <= start && rewrite.end >= end && (rewrite.start < start || rewrite.end > end))) continue;
        if (rewrite.start < at || rewrite.end > end) throw new Error(`internal: rewrites cross at ${rewrite.start}–${rewrite.end}`);
        const written = rewrite.text(slicing(code, ordered, i + 1, rewrite));
        // The lines it dropped follow it, so none after it moves: a line's end after a whole node parses as a space does.
        text += code.slice(at, rewrite.start) + written + "\n".repeat(Math.max(0, linesIn(code.slice(rewrite.start, rewrite.end)) - linesIn(written)));
        at = rewrite.end;
    }
    return text + code.slice(at, end);
};

/**
 * `code` with `rewrites` made, each inside those around it, in whatever order they're given; of two of one range, the
 * later is around the earlier. Two that cross, which no two nodes' ranges do, are an internal error.
 */
export const rewritten = (code: string, rewrites: readonly Rewrite[]): string => slicing(code, outermostFirst(rewrites), 0, null)(0, code.length);
