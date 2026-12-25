// For local testing, keep the installed player, dist/ and private configuration out of the build.
import { cpSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
if (!process.argv[2]) throw new Error("Usage: node scripts/prepare-windows-release.mjs NEW_FOLDER");
const target = resolve(process.argv[2]);
mkdirSync(target);
for (const file of ["assets", "build", "resources", "src", "scripts", "server/api/test/vectors.json", "LICENSE", "electron.vite.config.ts",
  "package.json", "package-lock.json", "eslint.config.mjs", "tsconfig.json", "tsconfig.node.json", "tsconfig.web.json"]) {
  cpSync(join(root, file), join(target, file), { recursive: true, errorOnExist: true, force: false });
}
console.log("Prepared", target);
