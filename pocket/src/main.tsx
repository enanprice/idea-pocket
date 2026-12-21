// Starts the app and switches on offline support.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import "./fonts.css";
import "./styles.css";
import { startSync } from "./syncManager";
import { SafariGate } from "./OpenInSafari";
import { countOpen } from "./countOpen";

registerSW({ immediate: true });
startSync(); // does nothing until cloud backup is set up
countOpen();
createRoot(document.getElementById("root")!).render(<StrictMode><SafariGate><App /></SafariGate></StrictMode>);
