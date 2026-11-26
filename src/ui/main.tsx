import "@fontsource-variable/instrument-sans";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./styles.css";

import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { Layout } from "./components";
import { startSmoothScroll } from "./motion";
import Landing from "./pages/Landing";

const Workspace = lazy(() => import("./pages/Workspace"));
const Ledger = lazy(() => import("./pages/Ledger"));
const Docs = lazy(() => import("./pages/Docs"));
const wait = (el: React.ReactNode) => <Suspense fallback={<div className="wrap" style={{ minHeight: "70vh" }} />}>{el}</Suspense>;

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Landing /> },
      { path: "/app", element: wait(<Workspace />) },
      { path: "/ledger", element: wait(<Ledger />) },
      { path: "/docs", element: wait(<Docs />) },
      { path: "*", element: <Landing /> },
    ],
  },
]);

startSmoothScroll();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
