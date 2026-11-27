import "@fontsource-variable/inter/opsz.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./styles.css";

import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { Layout } from "./components";
import { ErrorPage, reloadOnce } from "./ErrorPage";
import { startSmoothScroll } from "./motion";
import Landing from "./pages/Landing";

const Workspace = lazy(() => import("./pages/Workspace"));
const Ledger = lazy(() => import("./pages/Ledger"));
const Docs = lazy(() => import("./pages/Docs"));
const wait = (el: React.ReactNode) => <Suspense fallback={<div className="wrap" style={{ minHeight: "70vh" }} />}>{el}</Suspense>;

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <ErrorPage />,
    children: [
      { path: "/", element: <Landing /> },
      { path: "/app", element: wait(<Workspace />) },
      { path: "/ledger", element: wait(<Ledger />) },
      { path: "/docs", element: wait(<Docs />) },
      { path: "*", element: <Landing /> },
    ],
  },
]);

// Vite fires this when a lazily loaded page chunk is missing, typically a tab opened before a deploy.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadOnce()) event.preventDefault();
});

startSmoothScroll();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
