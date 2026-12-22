import type { ElectrobunConfig } from "electrobun";

export default {
  app: { name: "Platypus", identifier: "com.lesliesrussell.platypus", version: "0.1.0" },
  build: {
    mainProcess: "bun",
    mac: { icons: "assets/Platypus.iconset", bundleMode: "expanded", createDmg: false },
    bun: { entrypoint: "src/main/index.ts" },
    views: { workspace: { entrypoint: "src/ui/index.ts" } },
    copy: {
      "src/ui/index.html": "views/workspace/index.html",
      "src/ui/style.css": "views/workspace/style.css",
    },
  },
} satisfies ElectrobunConfig;
