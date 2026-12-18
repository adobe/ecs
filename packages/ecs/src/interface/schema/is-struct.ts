// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from '../entity/entity.js';

type Method = (...parameters: never[]) => unknown;

/** Whether an object type has a method of its own, so it isn't data, looked at without recursing. */
type HasMethod<T> = true extends { [K in keyof T]-?: T[K] extends Method ? true : false }[keyof T] ? true : false;

/**
 * Whether a value is a struct: numbers, booleans, entities, fixed-length tuples and structs of those, so its schema has
 * a fixed size. A struct lives in shared memory, where every thread reads it.
 */
export type IsStruct<T> =
    [T] extends [number | boolean] ? true :
    [T] extends [Method] ? false :
    [T] extends [readonly unknown[]] ? (number extends T["length"] ? false : IsStruct<T[number]>) :
    [T] extends [object] ? (HasMethod<T> extends true ? false : false extends { [K in keyof T]-?: IsStruct<T[K]> }[keyof T] ? false : true) :
    false;

/**
 * Whether a value is comparable data, which a shared component holds: numbers, booleans, strings, arrays and plain
 * objects of those, compared by structure. Not `null`, maps, sets, functions or objects with methods.
 */
export type IsComparable<T> =
    [T] extends [number | boolean | string] ? true :
    [T] extends [Method] ? false :
    [T] extends [readonly unknown[]] ? IsComparable<T[number]> :
    [T] extends [object] ? (HasMethod<T> extends true ? false : false extends { [K in keyof T]-?: IsComparable<T[K]> }[keyof T] ? false : true) :
    false;

/** Whether a value is a string, a union of string literals or a string or `null`. */
export type IsString<T> = [T] extends [null] ? false : [T] extends [string | null] ? true : false;

/** Whether a value holds an entity anywhere, looked at through tuples and structs. */
type HoldsEntity<T> =
    [T] extends [Entity] ? true :
    [T] extends [readonly unknown[]] ? HoldsEntity<T[number]> :
    [T] extends [object] ? true extends { [K in keyof T]-?: HoldsEntity<T[K]> }[keyof T] ? true : false :
    false;

/**
 * Whether a value is a variable-length array of structs without entities, or one or `null`: of booleans, fixed-length
 * tuples and structs; an array of numbers is one too.
 */
export type IsStructArray<T> =
    [T] extends [null] ? false :
    [NonNullable<T>] extends [readonly unknown[]] ? (number extends NonNullable<T>["length"]
        ? IsStruct<NonNullable<T>[number]> extends true ? HoldsEntity<NonNullable<T>[number]> extends true ? false : true : false
        : false) :
    false;

/**
 * Whether a value lives in shared memory, where every thread reads it: a struct, a string or an array of structs
 * without entities, numbers among them. Any other value is an object, which lives on one logical thread's heap, other
 * variable-length arrays included.
 */
export type IsShared<T> = IsString<T> extends true ? true : IsStructArray<T> extends true ? true : IsStruct<T>;
