// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Gpu } from "../interface/gpu/gpu.js";
import { gpuDevice } from "../interface/resources/gpu-device.js";
import { workers } from "../interface/resources/workers.js";
import { System, type Vec3 } from "../index.js";
import { createWorld } from "../implementation/world/create.js";
import type { Benchmark } from "./benchmark.js";

// 10K entities' 16-point trails drawn as points: read from each entity's array by a render system's accessors, from
// 160K entities of a point each, and from a vertex buffer the CPU builds from the arrays each frame.

const trail = Symbol("arrayRender/trail");
const point = Symbol("arrayRender/point");
declare module "@adobe/ecs" {
    export interface Components {
        [trail]: { type: readonly Vec3[] };
        [point]: { type: Vec3 };
    }
}

const rows = 10_000;
const length = 16;
const size = 256;
const at = (i: number, k: number): Vec3 => [(i * 7 + k) % size, (i * 13 + k * 3) % size, 0];
const seedTrails = System.create({}, ({ commands }) => {
    for (let i = 0; i < rows; i++) commands.spawn([trail])({ [trail]: Array.from({ length }, (_, k) => at(i, k)) });
});
const seedPoints = System.create({}, ({ commands }) => {
    for (let i = 0; i < rows; i++) for (let k = 0; k < length; k++) commands.spawn([point])({ [point]: at(i, k) });
});
/** A CPU kernel moving every point, which the next draw uploads. */
const shift = System.create({ kernel: true, components: { with: [trail] } }, row => {
    const points = row[trail];
    for (let i = 0; i < points.length; i++) points[i][0] = (points[i][0] + 1) % size;
});

/** Clip space of a pixel's point, and a pass drawing white points into a target. */
const clip = `fn ecs_clip(at: vec3f) -> vec4f { return vec4f((at.x + 0.5) / ${size}.0 * 2.0 - 1.0, 1.0 - (at.y + 0.5) / ${size}.0 * 2.0, 0.0, 1.0); }
@fragment fn fragment() -> @location(0) vec4f { return vec4f(1.0); }`;

type Drawn = { pipeline: GPURenderPipeline | null; target: GPUTextureView | null };

const pipelineOf = (device: GPUDevice, code: string, buffers: readonly GPUVertexBufferLayout[] = [], layouts: readonly GPUBindGroupLayout[] = [Gpu.layout(device)]): GPURenderPipeline => {
    const module = device.createShaderModule({ code: `${code}\n${clip}` });
    return device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
        vertex: { module, entryPoint: "vertex", buffers },
        fragment: { module, entryPoint: "fragment", targets: [{ format: "rgba8unorm" }] },
        primitive: { topology: "point-list" },
    });
};

const arraysState: Drawn = { pipeline: null, target: null };
const drawTrails = System.render({ shader: { accessors: { trailPoint: trail } }, after: [shift] }, ({ encoder, tables }) => {
    if (arraysState.pipeline === null || arraysState.target === null) return;
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: arraysState.target, loadOp: "clear", storeOp: "store" }] });
    pass.setPipeline(arraysState.pipeline);
    for (const table of tables) {
        table.bind(pass);
        pass.draw(length, table.count);
    }
    pass.end();
});
const pointsState: Drawn = { pipeline: null, target: null };
const drawPoints = System.render({ shader: { accessors: { onePoint: point } } }, ({ encoder, tables }) => {
    if (pointsState.pipeline === null || pointsState.target === null) return;
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: pointsState.target, loadOp: "clear", storeOp: "store" }] });
    pass.setPipeline(pointsState.pipeline);
    for (const table of tables) {
        table.bind(pass);
        pass.draw(1, table.count);
    }
    pass.end();
});
const shiftThenDraw = System.create({ systems: [shift, drawTrails] });

/** A vertex buffer the CPU fills from every row's array each frame, and its draw. */
let built: { device: GPUDevice; buffer: GPUBuffer; data: Float32Array<ArrayBuffer>; pipeline: GPURenderPipeline; target: GPUTextureView } | null = null;
const buildVertices = System.create({ components: { with: [trail] }, after: [shift] }, row => {
    if (built === null) return;
    const points = row[trail];
    for (let i = 0; i < points.length; i++) {
        const [x, y, z] = points[i];
        built.data[cursor++] = x;
        built.data[cursor++] = y;
        built.data[cursor++] = z;
    }
});
let cursor = 0;
const resetCursor = System.create({ before: [buildVertices] }, () => { cursor = 0; });
const buildFrame = System.create({ systems: [resetCursor, shift, buildVertices] });

export const arrayRenderBenchmarks = (device: GPUDevice, timed: (run: () => Promise<unknown>) => Promise<number>): readonly Benchmark[] => {
    const target = (): GPUTextureView => device.createTexture({ size: [size, size], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT }).createView();
    const best = { bytes: length * 12, basis: "A row's 16 12-byte points, read by the vertex shader.", on: "gpu" } as const;
    return [{
        name: "gpu render arrays 10K",
        operation: "A render system drawing each of 10K rows' 16 points from its `readonly Vec3[]`: an instance a row, a vertex an element, read through its array accessor.",
        per: "rows", n: rows, typical: [1_000, 10_000], best,
        run: async () => {
            const world = createWorld({ [workers]: 0, [gpuDevice]: device });
            try {
                arraysState.pipeline = pipelineOf(device, `${Gpu.wgsl(drawTrails)}
@vertex fn vertex(@builtin(vertex_index) index: u32, @builtin(instance_index) row: u32) -> @builtin(position) vec4f {
    if (index >= trailPoint_length(row)) { return vec4f(2.0, 2.0, 0.0, 1.0); }
    return ecs_clip(trailPoint(row, index));
}`);
                arraysState.target = target();
                await world.run(seedTrails);
                await world.run(drawTrails);
                return await timed(() => world.run(drawTrails));
            }
            finally {
                await world.dispose();
            }
        },
    }, {
        name: "gpu render points 160K",
        operation: "The same points as 160K entities of one `Vec3` each, an instance each, read through a column accessor.",
        per: "rows", n: rows, typical: [1_000, 10_000], best,
        run: async () => {
            const world = createWorld({ [workers]: 0, [gpuDevice]: device });
            try {
                pointsState.pipeline = pipelineOf(device, `${Gpu.wgsl(drawPoints)}
@vertex fn vertex(@builtin(instance_index) row: u32) -> @builtin(position) vec4f { return ecs_clip(onePoint(row)); }`);
                pointsState.target = target();
                await world.run(seedPoints);
                await world.run(drawPoints);
                return await timed(() => world.run(drawPoints));
            }
            finally {
                await world.dispose();
            }
        },
    }, {
        name: "gpu render arrays changed 10K",
        operation: "A CPU kernel moving every point, then the render system, whose run uploads every row's array first.",
        per: "rows", n: rows, typical: [1_000, 10_000], best: { ...best, bytes: 4 * length * 12, basis: "The kernel reads and writes a row's points, the upload writes them, and the vertex shader reads them." },
        run: async () => {
            const world = createWorld({ [workers]: 0, [gpuDevice]: device });
            try {
                arraysState.pipeline = pipelineOf(device, `${Gpu.wgsl(drawTrails)}
@vertex fn vertex(@builtin(vertex_index) index: u32, @builtin(instance_index) row: u32) -> @builtin(position) vec4f {
    if (index >= trailPoint_length(row)) { return vec4f(2.0, 2.0, 0.0, 1.0); }
    return ecs_clip(trailPoint(row, index));
}`);
                arraysState.target = target();
                await world.run(seedTrails);
                await world.run(shiftThenDraw);
                return await timed(() => world.run(shiftThenDraw));
            }
            finally {
                await world.dispose();
            }
        },
    }, {
        name: "gpu render cpu vertex buffer 10K",
        operation: "The same kernel, then a system copying every row's points into a vertex buffer the CPU writes to the GPU and draws, as an app without array accessors would.",
        per: "rows", n: rows, typical: [1_000, 10_000], best: { ...best, bytes: 4 * length * 12, basis: "The kernel reads and writes a row's points, the copy reads them, the upload writes them, and the vertex shader reads them." },
        run: async () => {
            const world = createWorld({ [workers]: 0 });
            const buffer = device.createBuffer({ size: rows * length * 12, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
            try {
                const pipeline = pipelineOf(device, "@vertex fn vertex(@location(0) at: vec3f) -> @builtin(position) vec4f { return ecs_clip(at); }",
                    [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x3" }] }], []);
                built = { device, buffer, data: new Float32Array(rows * length * 3), pipeline, target: target() };
                await world.run(seedTrails);
                const frame = async (): Promise<void> => {
                    await world.run(buildFrame);
                    if (built === null) return;
                    device.queue.writeBuffer(buffer, 0, built.data);
                    const encoder = device.createCommandEncoder();
                    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: built.target, loadOp: "clear", storeOp: "store" }] });
                    pass.setPipeline(built.pipeline);
                    pass.setVertexBuffer(0, buffer);
                    pass.draw(cursor / 3);
                    pass.end();
                    device.queue.submit([encoder.finish()]);
                };
                await frame();
                return await timed(frame);
            }
            finally {
                built = null;
                buffer.destroy();
                await world.dispose();
            }
        },
    }];
};
