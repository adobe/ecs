// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System, Vec3, World, type F32, type U8 } from "../index.js";

const samples = Symbol();
const peaks = Symbol();
const hits = Symbol();
const name = Symbol();

/** A drum hit: when it sounds in its pattern, how loud, and where. */
type Hit = { readonly time: F32; readonly gain: F32; readonly pan: Vec3 };

declare module "@adobe/ecs" {
    interface Components {
        [samples]: { type: readonly F32[] };
        [peaks]: { type: readonly U8[] | null };
        [hits]: { type: readonly Hit[] };
        [name]: { type: string };
    }
}

const spawn = System.create(({ commands }) => {
    commands.spawn([name, samples, peaks, hits])({ [name]: "kick", [samples]: [0.5, 1, 0.25], [peaks]: null, [hits]: [{ time: 0, gain: 1, pan: [0, 0, 0] }, { time: 2, gain: 0.5, pan: [1, 0, 0] }] });
    commands.spawn([name, samples, peaks, hits])({ [name]: "snare", [samples]: [0.75, 1.5], [peaks]: [300], [hits]: [{ time: 1, gain: 0.75, pan: [-1, 0, 0] }] });
});

// A kernel writing each element in place, marking each row changed once.
const halve = System.create({ kernel: true, components: { with: [samples] } }, row => {
    const values = row[samples];
    for (let i = 0; i < values.length; i++) values[i] = values[i] / 2;
    // Past the end: dropped.
    values[values.length] = 9;
});

// A kernel writing one member of each struct in place.
const soften = System.create({ kernel: true, components: { with: [hits] } }, row => {
    const values = row[hits];
    for (let i = 0; i < values.length; i++) values[i].gain = values[i].gain / 2;
});

// A kernel writing a Vec3 member from Vec3's arithmetic, leaf by leaf, making no array.
const widen = System.create({ kernel: true, components: { with: [hits] } }, row => {
    const values = row[hits];
    for (let i = 0; i < values.length; i++) values[i].pan = Vec3.scale(values[i].pan, 2);
});

// A kernel replacing an array whole by a map of itself: one loop, each element's members stored in place.
const delay = System.create({ kernel: true, components: { with: [hits] } }, row => {
    row[hits] = row[hits].map(hit => ({ time: hit.time + 1, gain: hit.gain, pan: Vec3.negate(hit.pan) }));
});

// A new length is a whole new value.
const extend = System.create({ components: { with: [samples] } }, row => {
    row[samples] = [...row[samples], 0];
});

const reported: string[] = [];
const report = System.create({ readonly: true, components: { with: [name, samples, peaks, hits], changed: [samples, hits] } }, row => {
    const gains = row[hits].map(hit => `${hit.time}:${hit.gain}:${hit.pan[0]}`).join(" ");
    reported.push(`${row[name]} ${row[samples].join(" ")} peaks ${row[peaks]?.join(" ") ?? "none"} hits ${gains}`);
});

// Kept past the run, so the build gives it a copy, an array.
const kept: (readonly F32[])[] = [];
const keep = System.create({ readonly: true, components: { with: [samples] } }, row => {
    kept.push(row[samples]);
});

let heard = 0;
const listen = System.create({ readonly: true, components: { with: [samples, hits] } }, row => {
    for (const value of row[samples]) heard += value;
    for (const hit of row[hits]) heard += hit.gain;
});

const flush = (label: string): void => {
    console.log(label, reported.sort().join("; "));
    reported.length = 0;
};

export const main = async (): Promise<void> => {
    await using world = World.create();
    world.add(report);
    await world.run(spawn);
    flush("spawned:");
    await world.run(keep);
    await world.run(halve);
    flush("halved:");
    await world.run(soften);
    flush("softened:");
    await world.run(widen);
    flush("widened:");
    await world.run(delay);
    flush("delayed:");
    await world.run(extend);
    flush("extended:");
    console.log("kept:", kept.map(values => `${Array.isArray(values) ? "array" : "view"} ${values.join(" ")}`).sort().join("; "));
    // A joined thread reads them from shared memory.
    const channel = new MessageChannel();
    const [joined] = await Promise.all([World.join(channel.port2, { threads: [] }), world.share(channel.port1)]);
    await using other = joined;
    await other.run(listen);
    console.log("a joined thread hears", heard);
};
