import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "../app/globals.css";
import XCommand from "../app/x-command";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("X Command could not find its application root.");
}

createRoot(rootElement).render(
  <StrictMode>
    <XCommand />
  </StrictMode>,
);
