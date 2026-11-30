// Register the https loader for a set of {origin: folder} pairs. Call before the runtime imports modules.
import { register } from "node:module";
export function serveModules(hosts) {
  register("./https_loader.mjs", import.meta.url, { data: { hosts } });
}
