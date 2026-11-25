import { createRoot } from "react-dom/client";
import { defineAction } from "@openuidev/react-lang";
import { openuiLibrary, ThemeProvider } from "@openuidev/react-ui";
import { OpenUIHost } from "@druid-ui/host";
import { z } from "zod";
import "@openuidev/react-ui/index.css";

const library = openuiLibrary.extend({
  actions: {
    add: [
      defineAction({
        name: "LoadMessage",
        description: "Await a native guest host call",
        params: z.object({ fail: z.boolean().optional() }),
      }),
    ],
  },
});
export function mountNativeExample(language: string) {
  createRoot(document.getElementById("root")!).render(
    <ThemeProvider>
      <OpenUIHost
        library={library}
        wasmUrl={`${import.meta.env.BASE_URL}client/index.wasm`}
        additionalImports={{
          "example:native/extension": {
            decorate: (json: string) =>
              JSON.stringify({ copied: JSON.parse(json) }),
          },
        }}
        toolProvider={{
          echo: async (params, { signal }) => {
            await new Promise((done) => setTimeout(done, 150));
            signal.throwIfAborted();
            if (params.fail) throw new Error("Request rejected by the host");
            return `Hello from a ${language} WASM guest!`;
          },
        }}
      />
    </ThemeProvider>,
  );
}
