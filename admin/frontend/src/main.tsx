import { createRoot } from "react-dom/client";
import App from "./App";
import "@shared/ui/theme/tokens.css";
import "@shared/ui/theme/globals.css";
import "./index.css";

createRoot(document.getElementById("root")!).render(<App />);
