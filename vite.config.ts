import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

function fileHash(relPath: string): string {
  const fullPath = fileURLToPath(new URL(relPath, import.meta.url));
  if (!existsSync(fullPath)) return "dev";
  return createHash("sha256").update(readFileSync(fullPath)).digest("hex").slice(0, 8);
}

export default defineConfig({
  base: "./",
  define: {
    __APP_DATA_HASH__: JSON.stringify(fileHash("./public/data/app_data.json")),
    __EXT_EDGES_HASH__: JSON.stringify(fileHash("./public/data/edges_extended.json")),
    __FIELD_EDGES_V1_HASH__: JSON.stringify(fileHash("./public/data/edges_by_field_v1.json")),
    __FIELD_EDGES_V2_HASH__: JSON.stringify(fileHash("./public/data/edges_by_field_v2.json")),
    __FIELD_EDGES_V3_HASH__: JSON.stringify(fileHash("./public/data/edges_by_field_v3.json")),
    __CITY_FLOWS_HASH__: JSON.stringify(fileHash("./public/data/city_flows.json")),
    __CZ_GEOJSON_HASH__: JSON.stringify(fileHash("./public/data/cz_kraje.geojson")),
    __FULLGRAPH_LAYOUT_HASH__: JSON.stringify(fileHash("./public/data/fullgraph_layout.json")),
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-echarts": ["echarts"],
          "vendor-sigma": ["sigma", "graphology"],
        },
      },
    },
  },
});
