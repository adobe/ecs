// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System, World, type F32, type U8 } from "../index.js";

const samples = Symbol();
const peaks = Symbol();
const name = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [samples]: { type: readonly F32[] };
        [peaks]: { type: readonly U8[] | null };
        [name]: { type: string };
    }
}

const spawn = System.create(({ commands }) => {
    commands.spawn([name, samples, peaks])({ [name]: "kick", [samples]: [0.5, 1, 0.25], [peaks]: null });
    commands.spawn([name, samples, peaks])({ [name]: "snare", [samples]: [0.75, 1.5], [peaks]: [300] });
});

// A kernel writing each element in place, marking each row changed once.
const halve = System.create({ kernel: true, components: { with: [samples] } }, row => {
    const values = row[samples];
    for (let i = 0; i < values.length; i++) values[i] = values[i] / 2;
    // Past the end: dropped.
    values[values.length] = 9;
});

// A new length is a whole new value.
const extend = System.create({ components: { with: [samples] } }, row => {
    row[samples] = [...row[samples], 0];
});

const reported: string[] = [];
const report = System.create({ readonly: true, components: { with: [name, samples, peaks], changed: [samples] } }, row => {
    reported.push(`${row[name]} ${row[samples].join(" ")} peaks ${row[peaks]?.join(" ") ?? "none"}`);
});

// Kept past the run, so the build gives it a copy, an array.
const kept: (readonly F32[])[] = [];
const keep = System.create({ readonly: true, components: { with: [samples] } }, row => {
    kept.push(row[samples]);
});

let heard = 0;
const listen = System.create({ readonly: true, components: { with: [samples] } }, row => {
    for (const value of row[samples]) heard += value;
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
