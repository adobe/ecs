// © 2026 Adobe. MIT License. See /LICENSE for details.
import { packageRoot } from "./constant.package-root.js";

/** The modules compiled code imports hooks from, in the ECS's build. */
export const hookModules: readonly string[] = ["attach-kernel", "prepared-spawn", "prepared-lookup"].map(name => `${packageRoot}/dist/implementation/world/${name}.js`);
