import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./theme/theme.css";
import "@shared/ui/tokens.css";
import "@shared/ui/globals.css";

createRoot(document.getElementById("root")!).render(<App />);
