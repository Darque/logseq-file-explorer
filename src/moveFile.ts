import { basename, dirname, getLastFsError, joinPath, readdir, renamePath, stat } from "./fsOps";

function relativePath(path: string): boolean {
  return !!path && !path.startsWith("/") && !path.includes("\\") &&
    !path.split("/").some(part => !part || part === "." || part === "..");
}

export function fileRoot(path: string): string | null {
  if (!relativePath(path) || path.startsWith("__") || !path.includes("/")) return null;
  return path.split("/")[0];
}

/** Physical directory paths only; a filename namespace is never a destination. */
export function moveFolders(entries: unknown[], graphPath: string, source: string): string[] {
  const root = fileRoot(source);
  if (!root) return [];
  const folders = new Set<string>();
  const graph = graphPath.replace(/\/+$/, "") + "/";
  for (const entry of entries) {
    const info = entry as { path?: string; filePath?: string; isDirectory?: boolean } | null;
    const raw = typeof entry === "string" ? entry : info?.path ?? info?.filePath;
    if (typeof raw !== "string") continue;
    const path = raw.startsWith(graph) ? raw.slice(graph.length) : raw;
    if (!relativePath(path) || !path.startsWith(root + "/")) continue;
    const parts = path.split("/");
    const count = info?.isDirectory === true ? parts.length : parts.length - 1;
    for (let length = 2; length <= count; length++) folders.add(parts.slice(0, length).join("/"));
  }
  folders.delete(dirname(source));
  return [...folders].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export async function availableMoveFolders(graphPath: string, source: string): Promise<string[]> {
  const root = fileRoot(source);
  if (!root) return [];
  const entries = await readdir(joinPath(graphPath, root));
  if (!Array.isArray(entries)) throw new Error("Could not read destination folders.");
  return moveFolders(entries, graphPath, source);
}

export async function moveFile(graphPath: string, source: string, folder: string): Promise<void> {
  const current = await logseq.App.getCurrentGraph();
  if ((current as any)?.path !== graphPath) throw new Error("Graph changed; reopen the move menu.");
  // Refresh the options at submission, including root and current-directory checks.
  const folders = await availableMoveFolders(graphPath, source);
  if (!folders.includes(folder)) throw new Error("Choose another subfolder in the same root folder.");
  const from = joinPath(graphPath, source);
  const to = joinPath(graphPath, folder, basename(source));
  if (await stat(to)) throw new Error("A file with that name already exists in the destination.");
  if (!await renamePath(from, to)) throw new Error(getLastFsError() || "Could not move file.");
}
