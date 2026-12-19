# view

Draws the comets with WebGPU, as points into every view: each comet an instance, each point of its trail a vertex,
read through the trail's array accessor, `cometTrail(row, index)`, and colored from the palette resource's,
`cometPalette(index)`, with no row. Vertices past a trail's `cometTrail_length(row)` aren't drawn. Positions wrap, as
the particles' do.
