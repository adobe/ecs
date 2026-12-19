// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from '../archetype/archetype.js';
import { Entity } from './entity.js';
import { System } from '../system/system.js';
import type { Commands } from '../system/commands.js';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const check = <_T extends true>() => { };

const transform = Symbol("entityTypeTest/transform");
const health = Symbol("entityTypeTest/health");
const extra = Symbol("entityTypeTest/extra");
const parent = Symbol("entityTypeTest/parent");
const target = Symbol("entityTypeTest/target");
const children = Symbol("entityTypeTest/children");
const owner = Symbol("entityTypeTest/owner");

const Node = [transform, health] as const satisfies Archetype;

declare module '@adobe/ecs' {
    export interface Components {
        [transform]: { type: number };
        [health]: { type: number };
        [extra]: { type: number };
        [parent]: { type: Entity<typeof Node>; reference: "owner" };
        [target]: { type: Entity<[typeof transform, typeof health]>; reference: "weak" };
        [children]: { type: Entity<typeof Node>[] };
        [owner]: { type: Entity; reference: "weak" };
    }
}

// Subtyping: Entity<[a, b]> <: Entity<[a]> <: Entity.
declare const nodeEntity: Entity<typeof Node>;
declare const transformEntity: Entity<[typeof transform]>;
declare const anyEntity: Entity;
declare const bigEntity: Entity<[typeof transform, typeof health, typeof extra]>;

const widened1: Entity<[typeof transform]> = nodeEntity;
const widened2: Entity = nodeEntity;
const widened3: Entity = transformEntity;
const widened4: Entity<typeof Node> = bigEntity;
void [widened1, widened2, widened3, widened4];

// @ts-expect-error Entity<[transform]> lacks health
const narrowFail1: Entity<typeof Node> = transformEntity;
// @ts-expect-error untyped Entity lacks transform
const narrowFail2: Entity<[typeof transform]> = anyEntity;
// @ts-expect-error Entity<Node> lacks extra
const narrowFail3: Entity<[typeof transform, typeof health, typeof extra]> = nodeEntity;
void [narrowFail1, narrowFail2, narrowFail3];

// Entity.none is assignable to every Entity<C> and Entity, and `let x = Entity.none` accepts any entity.
const noneNode: Entity<typeof Node> = Entity.none;
const noneTransform: Entity<[typeof transform]> = Entity.none;
const noneAny: Entity = Entity.none;
let unannotated = Entity.none;
unannotated = nodeEntity;
unannotated = anyEntity;
let annotatedNode: Entity<typeof Node> = Entity.none;
annotatedNode = nodeEntity;
// @ts-expect-error annotatedNode requires Node
annotatedNode = transformEntity;
// @ts-expect-error plain number is not Entity.none
const notEntity: typeof Entity.none = 0;
void [noneNode, noneTransform, noneAny, unannotated, annotatedNode, notEntity];

// commands.spawn returns Entity<C> for tuples and Entity for dynamic arrays.
export const testCommands = (commands: Commands): void => {
    const spawnedNode = commands.spawn(Node)({ [transform]: 1, [health]: 2 });
    const asNode: Entity<typeof Node> = spawnedNode;
    const asTransform: Entity<[typeof transform]> = spawnedNode;
    const asAny: Entity = spawnedNode;
    // @ts-expect-error spawnedNode lacks extra
    const asExtra: Entity<[typeof extra]> = spawnedNode;
    void [asNode, asTransform, asAny, asExtra];

    // Valid reference writes.
    commands.add(spawnedNode, parent, spawnedNode);
    commands.add(spawnedNode, parent, Entity.none);
    commands.add(spawnedNode, target, spawnedNode);
    commands.add(spawnedNode, owner, anyEntity);

    // @ts-expect-error parent requires Node
    commands.add(spawnedNode, parent, transformEntity);
    // @ts-expect-error parent requires Node, not untyped Entity
    commands.add(spawnedNode, parent, anyEntity);

    // Dynamic (non-tuple) spawn returns untyped Entity.
    const dynamic: (typeof transform | typeof health)[] = [transform];
    const spawnedDynamic = commands.spawn(dynamic)({ [transform]: 1 });
    check<Equal<typeof spawnedDynamic, Entity>>();
    // @ts-expect-error dynamic spawn isn't guaranteed to hold transform
    const badDynamic: Entity<[typeof transform]> = spawnedDynamic;
    void badDynamic;
};

// Query rows' row.entity is Entity<Members<D>>.
System.create({ components: { with: Node } }, (row, { commands }) => {
    const self: Entity<typeof Node> = row.entity;
    commands.add(row.entity, parent, self);
    // @ts-expect-error row only requires Node, not extra
    const bad: Entity<[typeof extra]> = row.entity;
    void bad;
});

// up: { through: parent } types up from the target's required components.
System.create({ components: { with: [transform] }, up: { through: parent } }, (row, { up }) => {
    if (up !== null) {
        check<Equal<typeof up[typeof transform], number>>();
        check<Equal<typeof up[typeof health], number>>();
        // @ts-expect-error extra isn't in parent's target Node
        void up[extra];
    }
    row[transform] = up === null ? row[transform] : up[transform];
});

// up through an untyped reference still sees every component.
System.create({ components: { with: [extra] }, up: { through: owner } }, (row, { up }) => {
    if (up !== null) check<Equal<typeof up[typeof extra], number>>();
    row[extra] = up === null ? row[extra] : up[extra];
});
