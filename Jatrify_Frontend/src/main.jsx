import React from "react";
import ReactDOM from "react-dom/client";
import "./styles.css";
import App from "./App";
import { registerServiceWorker } from "./lib/push";

registerServiceWorker();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
