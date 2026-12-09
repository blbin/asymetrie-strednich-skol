import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

function fileHash(relPath: string): string {
  const fullPath = fileURLToPath(new URL(relPath, import.meta.url));
  if (!existsSync(fullPath)) return "dev";
  return createHash("sha256").update(readFileSync(fullPath)).digest("hex").slice(0, 8);
}

interface SplitPayloads {
  mtimeMs: number;
  coreBuf: Buffer;
  extraBuf: Buffer;
  coreHash: string;
  extraHash: string;
}

const APP_DATA_PATH = fileURLToPath(new URL("./public/data/app_data.json", import.meta.url));

function buildSplitPayloads(): SplitPayloads {
  if (!existsSync(APP_DATA_PATH)) {
    const empty = Buffer.from("{}");
    return { mtimeMs: 0, coreBuf: empty, extraBuf: empty, coreHash: "dev", extraHash: "dev" };
  }
  const mtimeMs = statSync(APP_DATA_PATH).mtimeMs;
  const raw = JSON.parse(readFileSync(APP_DATA_PATH, "utf-8")) as {
    edges?: Record<string, Record<string, unknown>>;
    [key: string]: unknown;
  };
  const { edges = {}, ...rest } = raw;
  const coreObj = {
    ...rest,
    edges: {
      "2026": {
        PRELIV_REALIZOVANY: edges["2026"]?.PRELIV_REALIZOVANY ?? [],
      },
    },
  };
  const extraObj = {
    "2024": edges["2024"] ?? {},
    "2025": edges["2025"] ?? {},
    "2026": {
      PRELIV_PREFERENCE: edges["2026"]?.PRELIV_PREFERENCE ?? [],
      PRELIV_VYSAVANI: edges["2026"]?.PRELIV_VYSAVANI ?? [],
    },
  };
  const coreBuf = Buffer.from(JSON.stringify(coreObj), "utf-8");
  const extraBuf = Buffer.from(JSON.stringify(extraObj), "utf-8");
  const coreHash = createHash("sha256").update(coreBuf).digest("hex").slice(0, 8);
  const extraHash = createHash("sha256").update(extraBuf).digest("hex").slice(0, 8);
  return { mtimeMs, coreBuf, extraBuf, coreHash, extraHash };
}

let cachedPayloads: SplitPayloads = buildSplitPayloads();

function getSplitPayloads(): SplitPayloads {
  if (existsSync(APP_DATA_PATH)) {
    const mtimeMs = statSync(APP_DATA_PATH).mtimeMs;
    if (mtimeMs !== cachedPayloads.mtimeMs) {
      cachedPayloads = buildSplitPayloads();
    }
  }
  return cachedPayloads;
}

function splitAppDataPlugin(): Plugin {
  return {
    name: "split-app-data",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url ?? "").split("?")[0];
        if (cleanUrl === "/data/app_data_core.json") {
          const { coreBuf } = getSplitPayloads();
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-cache");
          res.end(coreBuf);
          return;
        }
        if (cleanUrl === "/data/edges_r1_extra.json") {
          const { extraBuf } = getSplitPayloads();
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-cache");
          res.end(extraBuf);
          return;
        }
        next();
      });
    },
    writeBundle(options) {
      const { coreBuf, extraBuf } = getSplitPayloads();
      const outDir = options.dir ?? "dist";
      const dataDir = path.join(outDir, "data");
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(path.join(dataDir, "app_data_core.json"), coreBuf);
      writeFileSync(path.join(dataDir, "edges_r1_extra.json"), extraBuf);
    },
    transformIndexHtml() {
      const { coreHash } = getSplitPayloads();
      return [
        {
          tag: "link",
          attrs: {
            rel: "preload",
            href: `./data/app_data_core.json?v=${coreHash}`,
            as: "fetch",
            crossorigin: "anonymous",
          },
          injectTo: "head",
        },
      ];
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [splitAppDataPlugin()],
  define: {
    __APP_DATA_HASH__: JSON.stringify(fileHash("./public/data/app_data.json")),
    __APP_DATA_CORE_HASH__: JSON.stringify(cachedPayloads.coreHash),
    __R1_EXTRA_EDGES_HASH__: JSON.stringify(cachedPayloads.extraHash),
    __EXT_EDGES_HASH__: JSON.stringify(fileHash("./public/data/edges_extended.json")),
    __FIELD_EDGES_V1_HASH__: JSON.stringify(fileHash("./public/data/edges_by_field_v1.json")),
    __FIELD_EDGES_V2_HASH__: JSON.stringify(fileHash("./public/data/edges_by_field_v2.json")),
    __FIELD_EDGES_V3_HASH__: JSON.stringify(fileHash("./public/data/edges_by_field_v3.json")),
    __CITY_FLOWS_HASH__: JSON.stringify(fileHash("./public/data/city_flows.json")),
    __CZ_GEOJSON_HASH__: JSON.stringify(fileHash("./public/data/cz_kraje.geojson")),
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
