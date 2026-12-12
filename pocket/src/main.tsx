// Starts the app and switches on offline support.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import "@fontsource-variable/eb-garamond";
import "@fontsource-variable/eb-garamond/wght-italic.css";
import "./styles.css";
import { startSync } from "./syncManager";

registerSW({ immediate: true });
startSync(); // does nothing until cloud backup is set up
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
