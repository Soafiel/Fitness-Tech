import { allowed, offline, preferences } from "./device";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import "@fontsource-variable/source-serif-4";
import "./style.css";
import App from "./App";
import { DocumentPage, NotFound } from "./Policies";
import { currentDocument } from "./i18n";
import { initializeTheme } from "./Theme";

try {
    if (!allowed("settings")) preferences(false);
} catch {
    document.documentElement.dataset.storage = "disabled";
}
initializeTheme();
const page = currentDocument();
const application = ["/", "/index.html", "/auth/google/callback", "/thanks", "/thanks/"].includes(location.pathname);
createRoot(document.getElementById("root")!).render(page ? <DocumentPage page={page} /> : application ? <App /> : <NotFound />);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
    void offline(allowed("offline")).catch(() => undefined);
}
