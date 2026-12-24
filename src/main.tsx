import "./lib/migrateStorage"; // must stay first: other modules read localStorage
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./index.css";
import { isWindows } from "./lib/tauri";

if (isWindows()) document.documentElement.dataset.os = "windows";

// The terminal measures its letters once, so its font has to be there before the first one opens.
const terminalFont = document.fonts.load('13px "JetBrains Mono Variable"').catch(() => []);
const patience = new Promise((resolve) => setTimeout(resolve, 1000));

void Promise.race([terminalFont, patience]).then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
);
