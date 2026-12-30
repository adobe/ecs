// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { System } from "../../index.js";
import { requireDefinition, type Composite } from "../../interface/registry/index.js";
import type { Cadence } from "../../interface/resources/cadence.js";
import { backToBack, createLoop, type Clock, type LoopSettings } from "./loop.js";
import { createWorld } from "./create.js";
import { always } from "../../interface/resources/always.js";
import { clock } from "../../interface/resources/clock.js";
import { Observe } from "../../observe/index.js";

const count = Symbol("loopTest/count");
declare module "@adobe/ecs" {
    interface Components {
        [count]: { type: number };
    }
}

const increment = requireDefinition(System.create({ components: { with: [count] } }, row => { row[count] += 1; }));
const reader = requireDefinition(System.create({ components: { with: [count] } }, row => { void row[count]; }));
const ordered = requireDefinition(System.create({ components: { with: [count] }, after: [System.create({}, () => {})] }, row => { void row[count]; }));
const takesInput = requireDefinition(System.create({}, (_context, input: { readonly by: number }) => {}));

/** A host whose frames and timers run only when the test says, at the times it gives, its timers `early` milliseconds early. */
const createHost = (settings: { cadence: Cadence; always: boolean; wake: number }, early = 0) => {
    let time = 0;
    let frames: ((time: number) => void)[] = [];
    const timers: { at: number; callback: () => void; live: boolean }[] = [];
    const ticks: Clock[] = [];
    const host = {
        settings: (): LoopSettings => settings,
        tick: async (_: Composite, clock: Clock): Promise<void> => { ticks.push({ ...clock }); },
        now: () => time,
        frame: (callback: (time: number) => void) => {
            frames.push(callback);
            return () => { frames = frames.filter(other => other !== callback); };
        },
        timer: (callback: () => void, milliseconds: number) => {
            const timer = { at: time + Math.max(0, milliseconds - early), callback, live: true };
            timers.push(timer);
            return () => { timer.live = false; };
        },
    };
    /** Advances time, firing due timers, then gives a frame at the new time to whatever asked for one. */
    const advance = async (milliseconds: number, frame = true): Promise<void> => {
        time += milliseconds;
        // Those pending now: one asked for as another fires waits for the next advance, as the event loop's do.
        for (const timer of [...timers]) {
            if (timer.live && timer.at <= time) {
                timer.live = false;
                timer.callback();
            }
        }
        if (frame) {
            const due = frames;
            frames = [];
            for (const callback of due) callback(time);
        }
        // Ticks resolve through promises.
        for (let i = 0; i < 10; i++) await Promise.resolve();
    };
    /** Advances to the earliest timer, `beats` times, giving no frames. */
    const fire = async (beats: number): Promise<void> => {
        for (let i = 0; i < beats; i++) {
            const live = timers.filter(timer => timer.live);
            if (live.length === 0) throw new Error("No timer is pending.");
            await advance(Math.max(0, Math.min(...live.map(timer => timer.at)) - time), false);
        }
    };
    return { host, ticks, advance, fire, pending: () => frames.length + timers.filter(timer => timer.live).length };
};

describe("the loop", () => {
    it("runs no tick while quiet, and one on the beat after a run arrives", async () => {
        const { host, ticks, advance, pending } = createHost({ cadence: { kind: "frame" }, always: false, wake: Infinity });
        const loop = createLoop(host);
        loop.add(increment);
        await advance(16);
        expect(ticks).toEqual([]);
        expect(pending()).toBe(0);
        loop.arrived();
        loop.arrived();
        await advance(16);
        expect(ticks).toEqual([{ now: 32, delta: 0, tick: 0 }]);
        await advance(16);
        expect(ticks).toHaveLength(1);
        loop.arrived();
        await advance(16);
        expect(ticks[1]).toEqual({ now: 64, delta: 32, tick: 1 });
    });

    it("runs nothing while no system is added, even when runs arrive", async () => {
        const { host, ticks, advance, pending } = createHost({ cadence: { kind: "frame" }, always: true, wake: Infinity });
        const loop = createLoop(host);
        loop.arrived();
        await advance(16);
        expect([ticks.length, pending()]).toEqual([0, 0]);
    });

    it("ticks every frame while always is set", async () => {
        const settings = { cadence: { kind: "frame" } as Cadence, always: true, wake: Infinity };
        const { host, ticks, advance } = createHost(settings);
        createLoop(host).add(increment);
        for (let i = 0; i < 3; i++) await advance(10);
        expect(ticks.map(clock => clock.delta)).toEqual([0, 10, 10]);
        settings.always = false;
        await advance(10);
        await advance(10);
        expect(ticks).toHaveLength(3);
    });

    it("ticks once when a wake time comes, and not again for the same wake", async () => {
        const settings = { cadence: { kind: "frame" } as Cadence, always: false, wake: 50 };
        const { host, ticks, advance } = createHost(settings);
        createLoop(host).add(increment);
        await advance(40);
        expect(ticks).toEqual([]);
        await advance(20);
        expect(ticks.map(clock => clock.now)).toEqual([60]);
        await advance(100);
        expect(ticks).toHaveLength(1);
    });

    it("under a fixed cadence ticks once when a wake time comes, without waiting for a frame, and not again for the same wake", async () => {
        const { host, ticks, advance } = createHost({ cadence: { kind: "fixed", step: 10 }, always: false, wake: 50 });
        createLoop(host).add(increment);
        await advance(40, false);
        expect(ticks).toEqual([]);
        await advance(20, false);
        expect(ticks).toEqual([{ now: 60, delta: 10, tick: 0 }]);
        await advance(100, false);
        expect(ticks).toHaveLength(1);
    });

    it("ticks once for each run after being quiet under a fractional fixed cadence", async () => {
        const step = 1000 / 60;
        const { host, ticks, advance, pending } = createHost({ cadence: { kind: "fixed", step }, always: false, wake: Infinity });
        const loop = createLoop(host);
        loop.add(increment);
        await advance(160, false);
        expect(ticks).toEqual([]);
        loop.arrived();
        await advance(0, false);
        expect(ticks).toEqual([{ now: 160, delta: step, tick: 0 }]);
        expect(pending()).toBe(0);
        await advance(840, false);
        loop.arrived();
        await advance(0, false);
        expect(ticks).toEqual([{ now: 160, delta: step, tick: 0 }, { now: 1000, delta: step, tick: 1 }]);
        expect(pending()).toBe(0);
    });

    it("serves a due wake once under a fractional fixed cadence", async () => {
        const step = 1000 / 60;
        const { host, ticks, advance, pending } = createHost({ cadence: { kind: "fixed", step }, always: false, wake: 160 });
        createLoop(host).add(increment);
        await advance(159, false);
        expect(ticks).toEqual([]);
        await advance(1, false);
        await advance(840, false);
        expect(ticks).toEqual([{ now: 160, delta: step, tick: 0 }]);
        expect(pending()).toBe(0);
    });

    /** A loop with a run that arrived during its first tick, at 0, so the next beat is due a step later. */
    const createWithRunDuringTick = async (settings: { cadence: Cadence; always: boolean; wake: number }, early = 0) => {
        const created = createHost(settings, early);
        const loop = createLoop({
            ...created.host,
            tick: async (composite, clock) => {
                await created.host.tick(composite, clock);
                if (clock.tick === 0) loop.arrived();
            },
        });
        loop.add(increment);
        loop.arrived();
        await created.advance(0, false);
        expect(created.ticks).toEqual([{ now: 0, delta: settings.cadence.kind === "fixed" ? settings.cadence.step : 0, tick: 0 }]);
        return { ...created, loop };
    };

    it("keeps a run that arrived during a tick when a fixed cadence's timer fires early", async () => {
        const { ticks, fire, pending } = await createWithRunDuringTick({ cadence: { kind: "fixed", step: 10 }, always: false, wake: Infinity }, 0.5);
        await fire(1);
        expect([ticks.length, pending()]).toEqual([1, 1]);
        await fire(1);
        expect(ticks.slice(1)).toEqual([{ now: 10, delta: 10, tick: 1 }]);
        expect(pending()).toBe(0);
    });

    it("reaches the tick in a few beats when every timer fires early, rather than repeating with no time passing", async () => {
        const { host, ticks, fire, pending } = await createWithRunDuringTick({ cadence: { kind: "fixed", step: 10 }, always: false, wake: Infinity }, 0.75);
        // At 9.25, 9.5, 9.75 and 10.
        await fire(4);
        expect(host.now()).toBe(10);
        expect(ticks.slice(1)).toEqual([{ now: 10, delta: 10, tick: 1 }]);
        expect(pending()).toBe(0);
    });

    it("keeps the phase of an always world when every timer fires early", async () => {
        const { host, ticks, fire } = createHost({ cadence: { kind: "fixed", step: 10 }, always: true, wake: Infinity }, 0.75);
        createLoop(host).add(increment);
        await fire(1 + 4 * 3);
        expect(host.now()).toBe(30);
        expect(ticks.map(clock => clock.now)).toEqual([0, 10, 20, 30]);
    });

    it("ticks for a wake that came due by a beat that fired early", async () => {
        const settings = { cadence: { kind: "fixed", step: 10 } as Cadence, always: true, wake: Infinity };
        const { host, ticks, fire, pending } = createHost(settings, 0.5);
        createLoop(host).add(increment);
        await fire(1);
        settings.always = false;
        settings.wake = 9;
        await fire(1);
        expect([ticks.length, pending()]).toEqual([1, 1]);
        await fire(1);
        expect([ticks.length, pending()]).toEqual([2, 0]);
    });

    it("waits for a wake in a few beats when every timer fires early", async () => {
        const { host, ticks, fire, pending } = createHost({ cadence: { kind: "fixed", step: 10 }, always: false, wake: 50 }, 0.75);
        createLoop(host).add(increment);
        await fire(4);
        expect(ticks).toEqual([{ now: 50, delta: 10, tick: 0 }]);
        expect(pending()).toBe(0);
    });

    it("keeps a run when the step grows before its beat", async () => {
        const settings = { cadence: { kind: "fixed", step: 10 } as Cadence, always: false, wake: Infinity };
        const { ticks, fire, pending } = await createWithRunDuringTick(settings);
        settings.cadence = { kind: "fixed", step: 30 };
        await fire(1);
        expect(ticks).toHaveLength(1);
        await fire(1);
        expect(ticks.slice(1)).toEqual([{ now: 30, delta: 30, tick: 1 }]);
        expect(pending()).toBe(0);
    });

    it("keeps a run held by an early beat when the cadence changes to frames", async () => {
        const settings = { cadence: { kind: "fixed", step: 10 } as Cadence, always: false, wake: Infinity };
        const { ticks, fire, pending } = await createWithRunDuringTick(settings, 0.5);
        await fire(1);
        settings.cadence = { kind: "frame" };
        await fire(1);
        expect(ticks.slice(1)).toEqual([{ now: 10, delta: 10, tick: 1 }]);
        expect(pending()).toBe(0);
    });

    it("ticks for a run pending on a frame when the cadence becomes fixed", async () => {
        const settings = { cadence: { kind: "frame" } as Cadence, always: false, wake: Infinity };
        const { host, ticks, advance, pending } = createHost(settings);
        const loop = createLoop(host);
        loop.add(increment);
        loop.arrived();
        settings.cadence = { kind: "fixed", step: 1000 / 60 };
        await advance(160);
        expect(ticks).toEqual([{ now: 160, delta: 1000 / 60, tick: 0 }]);
        expect(pending()).toBe(0);
    });

    it("schedules nothing for a held run once every system is removed, and ticks for it once one is added", async () => {
        const { loop, ticks, fire, pending } = await createWithRunDuringTick({ cadence: { kind: "fixed", step: 10 }, always: false, wake: Infinity }, 0.5);
        await fire(1);
        loop.remove(increment);
        await fire(1);
        expect([ticks.length, pending()]).toEqual([1, 0]);
        loop.add(increment);
        await fire(1);
        expect(ticks.slice(1)).toEqual([{ now: 10, delta: 10, tick: 1 }]);
        expect(pending()).toBe(0);
    });

    it("catches up at most maxSteps for a run held through a long pause", async () => {
        const { ticks, fire, advance, pending } = await createWithRunDuringTick({ cadence: { kind: "fixed", step: 10, maxSteps: 2 }, always: false, wake: Infinity }, 0.5);
        await fire(1);
        await advance(1000, false);
        expect(ticks.map(clock => clock.now)).toEqual([0, 10, 20]);
        expect(pending()).toBe(0);
    });

    it("starts a new phase when a fixed cadence returns after frames", async () => {
        const settings = { cadence: { kind: "fixed", step: 10 } as Cadence, always: true, wake: Infinity };
        const { host, ticks, advance } = createHost(settings);
        createLoop(host).add(increment);
        await advance(0, false);
        settings.cadence = { kind: "frame" };
        await advance(10, false);
        await advance(100);
        settings.cadence = { kind: "fixed", step: 10 };
        await advance(100);
        expect(ticks.map(clock => clock.now)).toEqual([0, 10, 110, 210]);
    });

    it("starts a new phase for a system added long after the last was removed with a beat pending", async () => {
        const { host, ticks, advance, pending } = createHost({ cadence: { kind: "fixed", step: 10 }, always: true, wake: Infinity });
        const loop = createLoop(host);
        loop.add(increment);
        await advance(0, false);
        loop.remove(increment);
        await advance(10, false);
        expect(pending()).toBe(0);
        await advance(1000, false);
        loop.add(increment);
        await advance(0, false);
        expect(ticks.map(clock => clock.now)).toEqual([0, 1010]);
    });

    it("starts a new phase for a system added long after the last was removed during a tick", async () => {
        const { host, ticks, advance, pending } = createHost({ cadence: { kind: "fixed", step: 10 }, always: true, wake: Infinity });
        const loop = createLoop({
            ...host,
            tick: async (composite, clock) => {
                await host.tick(composite, clock);
                if (clock.tick === 0) loop.remove(increment);
            },
        });
        loop.add(increment);
        await advance(0, false);
        expect(pending()).toBe(0);
        await advance(1000, false);
        loop.add(increment);
        await advance(0, false);
        expect(ticks.map(clock => clock.now)).toEqual([0, 1000]);
    });

    it("keeps the phase when the only system is replaced within one turn", async () => {
        const { host, ticks, advance } = createHost({ cadence: { kind: "fixed", step: 10 }, always: true, wake: Infinity });
        const loop = createLoop(host);
        loop.add(increment);
        await advance(0, false);
        await advance(4, false);
        loop.remove(increment);
        loop.add(reader);
        await advance(11, false);
        expect(ticks.map(clock => clock.now)).toEqual([0, 10]);
    });

    it("ticks once a beat with a step of 0", async () => {
        const { ticks, advance, pending } = await createWithRunDuringTick({ cadence: { kind: "fixed", step: 0 }, always: false, wake: Infinity });
        await advance(5, false);
        expect(ticks.slice(1)).toEqual([{ now: 5, delta: 0, tick: 1 }]);
        expect(pending()).toBe(0);
    });

    it("under a fixed cadence ticks by step, at most maxSteps per beat, and builds no debt while quiet", async () => {
        const settings = { cadence: { kind: "fixed", step: 10, maxSteps: 2 } as Cadence, always: true, wake: Infinity };
        const { host, ticks, advance } = createHost(settings);
        createLoop(host).add(increment);
        await advance(0, false);
        expect(ticks).toEqual([{ now: 0, delta: 10, tick: 0 }]);
        await advance(10, false);
        expect(ticks.map(clock => clock.now)).toEqual([0, 10]);
        // Behind by 5 steps: 2 run and the rest of the debt is dropped.
        await advance(50, false);
        expect(ticks.map(clock => clock.now)).toEqual([0, 10, 20, 30]);
        await advance(10, false);
        expect(ticks.map(clock => clock.now)).toEqual([0, 10, 20, 30, 70]);
        expect(ticks.every(clock => clock.delta === 10)).toBe(true);
        settings.always = false;
        await advance(1000, false);
        expect(ticks).toHaveLength(5);
    });

    it("runs a fixed cadence's default of 4 steps per beat when behind", async () => {
        const { host, ticks, advance } = createHost({ cadence: { kind: "fixed", step: 1 }, always: true, wake: Infinity });
        createLoop(host).add(increment);
        await advance(0, false);
        await advance(100, false);
        expect(ticks).toHaveLength(5);
    });

    it("rejects a system that conflicts with one added and has no order to it, or takes input", () => {
        const { host } = createHost({ cadence: { kind: "frame" }, always: false, wake: Infinity });
        const loop = createLoop(host);
        loop.add(increment);
        expect(() => loop.add(reader)).toThrow('Systems "increment" and "reader" both access "loopTest/count" and one writes it');
        expect(() => loop.add(takesInput)).toThrow("takes input, which ticks don't pass");
        loop.add(increment);
        expect(() => loop.add(ordered)).toThrow("both access");
    });

    it("schedules nothing more once stopped", async () => {
        const { host, ticks, advance, pending } = createHost({ cadence: { kind: "frame" }, always: true, wake: Infinity });
        const loop = createLoop(host);
        loop.add(increment);
        loop.stop();
        await advance(16);
        expect([ticks.length, pending()]).toEqual([0, 0]);
        expect(() => loop.add(reader)).toThrow("disposed");
    });
});

describe("a world's loop platform", () => {
    it("can be given, so a back-to-back driver ticks as fast as tasks run", async () => {
        const driver = backToBack();
        const world = createWorld({ [always]: true }, { loop: driver });
        world.add(System.create({ components: { with: [count] } }, () => {}));
        const start = performance.now();
        // At 60 frames a second, a timer's frames would take 1.6 s.
        await new Promise<void>(resolve => {
            let ticks = 0;
            const unobserve = Observe.resource(world, clock)(() => {
                if (++ticks < 100) return;
                unobserve();
                resolve();
            });
        });
        expect(performance.now() - start).toBeLessThan(800);
        await world.dispose();
        driver.close();
    });
});
