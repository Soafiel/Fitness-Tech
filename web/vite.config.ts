import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { publicPages } from "./public-pages.mjs";

export default defineConfig({
    plugins: [react(), publicPages()],
    server: {
        proxy: {
            "/api": "http://127.0.0.1:8081",
            "/engine": "http://127.0.0.1:8000"
        }
    }
});
