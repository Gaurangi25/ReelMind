import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import React from "react";
import { renderToString } from "react-dom/server";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "reelmind-prerender",
      apply: "build",

      async transformIndexHtml(html) {
        const server = await createServer({
          configFile: false,
          plugins: [react()],
          server: {
            middlewareMode: true,
            watch: null,
          },
          appType: "custom",
        });

        try {
          const { default: LandingPage } =
            await server.ssrLoadModule("/src/LandingPage.jsx");

          const markup = renderToString(
            React.createElement(LandingPage)
          );

          return html.replace(
            '<div id="root"></div>',
            `<div id="root">${markup}</div>`
          );
        } finally {
          await server.close();
        }
      },
    },
  ],
});