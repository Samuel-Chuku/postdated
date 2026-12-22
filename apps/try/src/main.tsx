import "./ui/tokens.css";
import "./polyfills.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { DevCheque } from "./dev/DevCheque.tsx";

// /dev/cheque is a design check: unlinked and noindex.
const page = location.pathname.replace(/\/+$/, "") === "/dev/cheque" ? <DevCheque /> : <App />;

createRoot(document.getElementById("root")!).render(<StrictMode>{page}</StrictMode>);
