import { createRoot } from "react-dom/client";
import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { DruidUIHost, browserComponents } from "@druid-ui/host";
import { z } from "zod";
import "./style.css";
const library = createLibrary({
  components: [
    ...browserComponents,
    defineComponent({
      name: "TextContent",
      description: "Static overlay text",
      props: z.object({ text: z.string() }),
      component: ({ props }) => <p>{props.text}</p>,
    }),
  ],
});
createRoot(document.getElementById("root")!).render(
  <DruidUIHost
    library={library}
    wasmUrl={`${import.meta.env.BASE_URL}client/app.wasm`}
  />,
);
