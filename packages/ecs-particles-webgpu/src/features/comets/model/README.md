# model

Comets: each one's `trail`, an array of `Vec3` points in shared memory, its head first, and the `palette` resource,
an array of colors from a trail's head to its tail.

`spawn` places them deterministically and sets the palette. `advance` moves each trail one point along and its head by
its heading, in a kernel on the GPU, writing the arrays in place.
