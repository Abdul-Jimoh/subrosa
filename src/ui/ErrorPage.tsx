import { useRouteError } from "react-router";

/**
 * After a deploy, a tab opened earlier still asks for the old page chunks, which no longer exist. Reload once to
 * get the new version; the timestamp stops a reload loop if something else is wrong.
 */
export function reloadOnce(): boolean {
  const key = "subrosa:reloaded-at";
  const last = Number(sessionStorage.getItem(key) ?? 0);
  if (Date.now() - last < 15_000) return false;
  sessionStorage.setItem(key, String(Date.now()));
  window.location.reload();
  return true;
}

const isChunkError = (e: unknown) =>
  e instanceof Error && /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(e.message);

export function ErrorPage() {
  const error = useRouteError();
  if (isChunkError(error) && reloadOnce()) return null;
  return (
    <main className="wrap" style={{ minHeight: "70vh", display: "grid", alignContent: "center", gap: 16 }}>
      <h1 className="h2">This page didn't load.</h1>
      <p className="lede">The site may have just been updated. Reloading usually fixes it.</p>
      <div>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    </main>
  );
}
