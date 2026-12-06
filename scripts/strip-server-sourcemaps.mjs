import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { stripServerSourceMaps } = require("./lib/strip-server-sourcemaps.cjs");

const serverDir = path.resolve(process.cwd(), "dist/server");
const { files, bytes } = stripServerSourceMaps(serverDir);
console.log(`Removed ${files} server source maps (${(bytes / 1024 / 1024).toFixed(1)} MB) from dist/server`);
