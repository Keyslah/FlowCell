import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function listFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

/**
 * Tauri packs every file in dist into the app, so files an earlier build wrote and this build no longer writes
 * go to the Recycle Bin (one folder per build). Emptying dist instead would delete them for good.
 */
function recycleStaleBuildFiles(): Plugin {
  let publicDir = "";
  return {
    name: "flowcell-recycle-stale-build-files",
    apply: "build",
    configResolved(config) {
      publicDir = config.publicDir;
    },
    writeBundle(options, bundle) {
      const outDir = resolve(options.dir ?? "dist");
      const keep = new Set(Object.keys(bundle).map((name) => resolve(outDir, name)));
      if (publicDir && existsSync(publicDir)) {
        for (const file of listFiles(publicDir)) keep.add(resolve(outDir, relative(publicDir, file)));
      }
      const stale = listFiles(outDir).filter((file) => !keep.has(resolve(file)));
      if (stale.length === 0) return;
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
      const holding = `${outDir}-old-files-${stamp}`;
      for (const file of stale) {
        const target = join(holding, relative(outDir, file));
        mkdirSync(dirname(target), { recursive: true });
        renameSync(file, target);
      }
      const recycled = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory(" +
        "$env:FLOWCELL_RECYCLE_PATH, 'OnlyErrorDialogs', 'SendToRecycleBin')"],
      { env: { ...process.env, FLOWCELL_RECYCLE_PATH: holding }, stdio: "inherit" });
      if (recycled.status === 0 && !existsSync(holding)) {
        console.log(`Sent ${stale.length} old build file(s) to the Recycle Bin.`);
      } else {
        this.warn(`${stale.length} old build file(s) are in ${holding}: they could not go to the Recycle Bin.`);
      }
    }
  };
}

export default defineConfig({
  plugins: [react(), recycleStaleBuildFiles()],
  clearScreen: false,
  build: {
    // Never empty dist: that would delete for good. recycleStaleBuildFiles sends old files to the Recycle Bin.
    emptyOutDir: false,
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html")
      }
    }
  },
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true
  }
});
