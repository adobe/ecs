// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Gpu } from "../../interface/gpu/gpu.js";
import { gpuDevice } from "../../interface/resources/gpu-device.js";
import { workers } from "../../interface/resources/workers.js";
import { System, Vec3, type U8 } from "../../index.js";
import { createWorld } from "./create.js";
import { gpu } from "./gpu.test-helper.js";

const trail = Symbol("arrayRenderTest/trail");
const shades = Symbol("arrayRenderTest/shades");
const tag = Symbol("arrayRenderTest/tag");
const palette = Symbol("arrayRenderTest/palette");

declare module "@adobe/ecs" {
    interface Resources {
        [palette]: { type: readonly U8[]; default: [] };
    }
    interface Components {
        [trail]: { type: readonly Vec3[] };
        [shades]: { type: readonly U8[] };
        [tag]: { type: boolean };
    }
}

const size = 8;

/** Two entities of different lengths: their points are pixels, their shades those pixels' red. */
const spawn = System.create({}, ({ commands }) => {
    commands.spawn([trail, shades])({ [trail]: [[0, 0, 0], [1, 1, 0], [2, 2, 0]], [shades]: [10, 20, 30] });
    commands.spawn([trail, shades, tag])({ [trail]: [[7, 0, 0]], [shades]: [200], [tag]: true });
});
/** The CPU moves the first entity's last point. */
const nudge = System.create({ components: { with: [trail], not: [tag] } }, row => {
    row[trail][2][0] = 5;
});
/** A GPU kernel moves every point down a pixel. */
const lower = System.create({ kernel: "gpu", components: { with: [trail] } }, row => {
    const points = row[trail];
    for (let i = 0; i < points.length; i++) points[i][1] = points[i][1] + 1;
});

const device = async (): Promise<GPUDevice> => {
    const adapter = await navigator.gpu.requestAdapter();
    if (adapter === null) throw new Error("No WebGPU adapter.");
    return adapter.requestDevice();
};

/** The red of each pixel a render system drawing each entity's points as pixels leaves, after `systems` ran. */
const drawn = async (systems: readonly System[]): Promise<number[]> => {
    const own = await device();
    const texture = own.createTexture({ size: [size, size], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    let pipeline: GPURenderPipeline | null = null;
    const draw = System.render({ shader: { accessors: { point: trail, shade: shades } } }, ({ encoder, tables }) => {
        if (pipeline === null) return;
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: texture.createView(), loadOp: "clear", clearValue: [0, 0, 0, 0], storeOp: "store" }] });
        pass.setPipeline(pipeline);
        for (const table of tables) {
            table.bind(pass);
            // A vertex per element of the longest array; the rest of a shorter one's are left out of the clip space.
            pass.draw(3, table.count);
        }
        pass.end();
    });
    const module = own.createShaderModule({
        code: `${Gpu.wgsl(draw)}
struct Out { @builtin(position) position: vec4f, @location(0) red: f32 }
@vertex fn vertex(@builtin(vertex_index) index: u32, @builtin(instance_index) row: u32) -> Out {
    if (index >= point_length(row)) { return Out(vec4f(2.0, 2.0, 0.0, 1.0), 0.0); }
    let at = point(row, index);
    return Out(vec4f((at.x + 0.5) / ${size}.0 * 2.0 - 1.0, 1.0 - (at.y + 0.5) / ${size}.0 * 2.0, 0.0, 1.0), f32(shade(row, index)) / 255.0);
}
@fragment fn fragment(input: Out) -> @location(0) vec4f { return vec4f(input.red, 0.0, 0.0, 1.0); }`,
    });
    pipeline = own.createRenderPipeline({
        layout: own.createPipelineLayout({ bindGroupLayouts: [Gpu.layout(own)] }),
        vertex: { module, entryPoint: "vertex" },
        fragment: { module, entryPoint: "fragment", targets: [{ format: "rgba8unorm" }] },
        primitive: { topology: "point-list" },
    });
    const world = createWorld({ [workers]: 0, [gpuDevice]: own });
    await world.run(spawn);
    for (const system of systems) await world.run(system);
    await world.run(draw);
    // Rows of the copy are 256 bytes apart, as WebGPU aligns them.
    const staging = own.createBuffer({ size: size * 256, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    // Each run's work is submitted as it ends, so the copy follows the draw.
    const encoder = own.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer: staging, bytesPerRow: 256 }, [size, size]);
    own.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const bytes = new Uint8Array(staging.getMappedRange());
    const reds = Array.from({ length: size * size }, (_, k) => bytes[Math.floor(k / size) * 256 + (k % size) * 4] ?? 0);
    await world.dispose();
    own.destroy();
    return reds;
};

/** The reds `drawn` gives where each of `points` is lit, `[x, y, red]`, every other pixel 0. */
const lit = (...points: readonly (readonly [number, number, number])[]): number[] => {
    const reds = new Array<number>(size * size).fill(0);
    for (const [x, y, red] of points) reds[y * size + x] = red;
    return reds;
};

describe("arrays in render systems", () => {
    it.runIf(gpu)("draw each row's elements through its accessors, its length bounding them", async () => {
        expect(await drawn([])).toEqual(lit([0, 0, 10], [1, 1, 20], [2, 2, 30], [7, 0, 200]));
    });
    it.runIf(gpu)("draw what the CPU wrote in place, uploaded first, and what a GPU kernel wrote", async () => {
        expect(await drawn([nudge])).toEqual(lit([0, 0, 10], [1, 1, 20], [5, 2, 30], [7, 0, 200]));
        expect(await drawn([nudge, lower])).toEqual(lit([0, 1, 10], [1, 2, 20], [5, 3, 30], [7, 1, 200]));
    });
});

/** A CPU system writing the palette's first entry. */
const repaint = System.create({}, ({ resources }) => { resources[palette][0] = 90; });

/** The red of each pixel a render system drawing each entity's first point in its palette entry, by row, leaves. */
const paletted = async (systems: readonly System[]): Promise<number[]> => {
    const own = await device();
    const texture = own.createTexture({ size: [size, size], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    let pipeline: GPURenderPipeline | null = null;
    const draw = System.render({ shader: { accessors: { point: trail }, resources: { tint: palette } } }, ({ encoder, tables }) => {
        if (pipeline === null) return;
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: texture.createView(), loadOp: "clear", clearValue: [0, 0, 0, 0], storeOp: "store" }] });
        pass.setPipeline(pipeline);
        for (const table of tables) {
            table.bind(pass);
            pass.draw(1, table.count);
        }
        pass.end();
    });
    const module = own.createShaderModule({
        code: `${Gpu.wgsl(draw)}
struct Out { @builtin(position) position: vec4f, @location(0) red: f32 }
@vertex fn vertex(@builtin(instance_index) row: u32) -> Out {
    let at = point(row, 0u);
    // A row past the palette's end reads its last entry.
    let entry = min(u32(at.x) / 7u, tint_length() - 1u);
    return Out(vec4f((at.x + 0.5) / ${size}.0 * 2.0 - 1.0, 1.0 - (at.y + 0.5) / ${size}.0 * 2.0, 0.0, 1.0), f32(tint(entry)) / 255.0);
}
@fragment fn fragment(input: Out) -> @location(0) vec4f { return vec4f(input.red, 0.0, 0.0, 1.0); }`,
    });
    pipeline = own.createRenderPipeline({
        layout: own.createPipelineLayout({ bindGroupLayouts: [Gpu.layout(own)] }),
        vertex: { module, entryPoint: "vertex" },
        fragment: { module, entryPoint: "fragment", targets: [{ format: "rgba8unorm" }] },
        primitive: { topology: "point-list" },
    });
    const world = createWorld({ [workers]: 0, [gpuDevice]: own, [palette]: [50, 60] });
    await world.run(spawn);
    for (const system of systems) await world.run(system);
    await world.run(draw);
    const staging = own.createBuffer({ size: size * 256, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const encoder = own.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer: staging, bytesPerRow: 256 }, [size, size]);
    own.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const bytes = new Uint8Array(staging.getMappedRange());
    const reds = Array.from({ length: size * size }, (_, k) => bytes[Math.floor(k / size) * 256 + (k % size) * 4] ?? 0);
    await world.dispose();
    own.destroy();
    return reds;
};

describe("resource arrays in render systems", () => {
    it.runIf(gpu)("read a resource's array by index, with no row, and what the CPU wrote to it, uploaded first", async () => {
        // The first entity's first point is at x 0, entry 0; the second's at x 7, entry 1.
        expect(await paletted([])).toEqual(lit([0, 0, 50], [7, 0, 60]));
        expect(await paletted([repaint])).toEqual(lit([0, 0, 90], [7, 0, 60]));
    });
});
