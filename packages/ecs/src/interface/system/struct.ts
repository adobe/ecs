// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../component/component.js';
import type { Resource } from '../resource/resource.js';
import type { IsStruct, IsStructArray } from '../schema/is-struct.js';

/** Components whose values are structs, which kernels read and write. */
export type StructComponent = { [K in Component.Key]: IsStruct<Component<K>> extends true ? K : never }[Component.Key];

/** Components whose values are arrays of structs or numbers, which live in shared memory, and render shaders read. */
export type ArrayComponent = { [K in Component.Key]: IsStructArray<Component<K>> extends true ? K : never }[Component.Key];

/** Resources whose values are arrays of structs or numbers, which render shaders read. */
export type ArrayResource = { [K in Resource.Key]: IsStructArray<Resource<K>> extends true ? K : never }[Resource.Key];

/** Resources whose values are structs, which kernels read. */
export type StructResource = { [K in Resource.Key]: IsStruct<Resource<K>> extends true ? K : never }[Resource.Key];
