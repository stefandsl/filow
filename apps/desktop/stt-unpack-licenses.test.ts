import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import config from "./package.json";

it("ships notices for the decoder and all packages in the prebundled tar reader", () => {
  const noticesRoot = "licenses/stt-unpack";
  const resources = config.build.extraResources.filter(r => r.to === noticesRoot || r.to?.startsWith(noticesRoot + "/"));
  const root = path.resolve(__dirname, "../../node_modules");
  const packages = ["unbzip2-stream", "through", "tar", "minipass", "minizlib",
    "chownr", "@isaacs/fs-minipass", "tar/node_modules/yallist"];
  for (const pkg of packages) {
    const notices = fs.readdirSync(path.join(root, pkg)).filter(f => f.startsWith("LICENSE"));
    expect(notices.length).toBeGreaterThan(0);
    for (const name of notices) {
      const file = path.join(root, pkg, name);
      const included = resources.some(resource => {
        const relative = path.relative(path.resolve(__dirname, resource.from), file).split(path.sep).join("/");
        // electron-builder excludes nested node_modules while copying an extraResources directory.
        return !relative.startsWith("../") && !relative.split("/").includes("node_modules")
          && resource.filter?.some(pattern => path.matchesGlob(relative, pattern));
      });
      expect(included, pkg + "/" + name).toBe(true);
    }
  }
});
