import type { TreeNode } from "./types";

// Query the file relation, not a guessed page name: title:: and physical folders
// can make Logseq's identity differ from the filename used to draw the tree.
const PAGE_FILES = `[:find ?path ?name
  :where [?page :block/name ?name]
         [?page :block/file ?file]
         [?file :file/path ?path]]`;

export function relativeFilePath(path: string, graphPath: string): string {
  const normalized = path.replace(/\\/g, "/");
  const root = graphPath.replace(/\\/g, "/").replace(/\/+$/, "");
  return (normalized.startsWith(root + "/") ? normalized.slice(root.length + 1) : normalized)
    .replace(/^\.\//, "").replace(/^\/+/, "");
}

export async function resolvePageIdentities(nodes: TreeNode[], graphPath: string): Promise<void> {
  let rows: unknown;
  try {
    rows = await logseq.DB.datascriptQuery(PAGE_FILES);
  } catch (error) {
    console.warn("[file-explorer] page identity lookup unavailable:", error);
    return; // Retain filename fallback when the file database is unavailable.
  }
  if (!Array.isArray(rows)) return;
  const names = new Map<string, string>();
  for (const row of rows) {
    if (Array.isArray(row) && typeof row[0] === "string" && typeof row[1] === "string") {
      names.set(relativeFilePath(row[0], graphPath), row[1]);
    }
  }
  const visit = (items: TreeNode[]) => {
    for (const node of items) {
      const pagePath = node.pagePath ?? (node.isLeaf ? node.path : undefined);
      if (pagePath) {
        const name = names.get(relativeFilePath(pagePath, graphPath));
        if (name) node.pageName = name;
      }
      if (node.children) visit(node.children);
    }
  };
  visit(nodes);
}
