import React from "react";
import ReactDOM from "react-dom/client";
import App from "@/app/App";
import "@/styles.css";
import { registerAppServiceWorker } from "@/pwa/register";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

registerAppServiceWorker();
