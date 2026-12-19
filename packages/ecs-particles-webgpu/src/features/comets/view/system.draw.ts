// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Gpu, System } from '@adobe/ecs';
import { Cache, Frame, View } from '@adobe/ecs-gpu';
import { advance, palette, trail } from '../model/index.js';

/** The most points a trail has, which each comet draws as many vertices of. */
const longest = 64;

const declaration = {
    shader: { group: 0, accessors: { cometTrail: trail }, resources: { cometPalette: palette } },
    after: [advance, Frame.update],
    before: [Frame.present],
} as const;

/**
 * Draws each comet's trail as points into every view, a comet an instance and a point a vertex, colored from the
 * palette by how far along its trail the point is; a view draws once its pipeline is compiled.
 */
export const draw: System = System.render(declaration, ({ device, encoder, tables }, { resources }) => {
    for (const view of resources[View.states]?.values() ?? []) {
        const { pipeline } = pipelines(device, view.target.format);
        if (pipeline === null) continue;
        const pass = View.begin(encoder, view);
        pass.setPipeline(pipeline);
        pass.setBindGroup(1, view.bindGroup);
        for (const table of tables) {
            table.bind(pass);
            pass.draw(longest, table.count);
        }
        pass.end();
    }
});

/** The vertex and fragment stages, after the world's declarations and the view's: a point a trail's point, wrapped into the view. */
const shader = `
struct Point { @builtin(position) position: vec4f, @location(0) color: vec4f }

@vertex fn vertexMain(@builtin(vertex_index) index: u32, @builtin(instance_index) row: u32) -> Point {
    let length = cometTrail_length(row);
    // Past this trail's end: outside the clip space, so not drawn.
    if (index >= length) { return Point(vec4f(2.0, 2.0, 0.0, 1.0), vec4f(0.0)); }
    let p = cometTrail(row, index).xy;
    let wrapped = p - floor(p / view.size) * view.size;
    let clip = wrapped / view.size * 2.0 - 1.0;
    let shade = cometPalette(index * cometPalette_length() / length);
    return Point(vec4f(clip.x, -clip.y, 0.0, 1.0), vec4f(shade.rgb * shade.a, 1.0));
}

@fragment fn fragmentMain(point: Point) -> @location(0) vec4f { return point.color; }
`;

/** Each device's pipeline for each target format, null until it's compiled. */
const pipelines = Cache.perDevice((device: GPUDevice, format: GPUTextureFormat) => {
    const made = { pipeline: null as GPURenderPipeline | null };
    const module = device.createShaderModule({ code: `${Gpu.wgsl(draw)}${View.wgsl(1)}${shader}` });
    void device.createRenderPipelineAsync({
        layout: device.createPipelineLayout({ bindGroupLayouts: [Gpu.layout(device), View.layout(device)] }),
        vertex: { module, entryPoint: "vertexMain" },
        fragment: { module, entryPoint: "fragmentMain", targets: [{ format }] },
        primitive: { topology: "point-list" },
    }).then(pipeline => { made.pipeline = pipeline; });
    return made;
}, format => format);
