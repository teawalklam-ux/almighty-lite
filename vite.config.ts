import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { handleApi } from "./api/http.mjs";
import { serveModel } from "./api/models.mjs";

function localApi(): Plugin {
  return {
    name: "allmighty-local-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!(await handleApi(req, res)) && !(await serveModel(req, res))) next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApi()],
  server: { port: 4174, strictPort: true },
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"] },
});
