import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // 本機開發使用根路徑；Pages workflow 會在 build 指令覆寫成 repo 子路徑。
  base: "/",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
  },
});
