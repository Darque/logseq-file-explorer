import type { TreeNode } from "./types";
import { buildFsTree, type FsTreeResult } from "./fsTree";
import { parseModifiedTime } from "../modifiedTime";
import { namespaceParts } from "./namespaceParts";
import { pageNameFromFilename } from "../pageTitle";

/** Pages are organised by their real graph folders, then by filename namespaces. */
export async function buildPagesTree(namespaceDepth = 99): Promise<TreeNode[]> {
  const files = await buildFsTree();
  if (files.graphPath && !files.error) return pagesFromFiles(files.tree, namespaceDepth);

  // DB graphs and Logseq builds without filesystem IPC still have a Name view.
  return pagesFromApi((await logseq.Editor.getAllPages()) || [], namespaceDepth);
}

export async function getMaxNamespaceDepth(files: FsTreeResult): Promise<number> {
  if (files.graphPath && !files.error) {
    let max = 0;
    const visit = (nodes: TreeNode[]) => {
      for (const node of nodes) {
        if (!node.isLeaf) visit(node.children || []);
        else if (/\.md$/i.test(node.name)) {
          const parts = pageNameFromFilename(node.name).split("/").filter(Boolean);
          max = Math.max(max, parts.length - 1);
        }
      }
    };
    visit(files.tree);
    return max;
  }
  const pages = (await logseq.Editor.getAllPages()) || [];
  return pages.reduce((max: number, page: any) => {
    if (page["journal?"] || page.journal) return max;
    const name: string = page.originalName ?? page.name ?? "";
    return Math.max(max, name.split("/").filter(Boolean).length - 1);
  }, 0);
}

export function pagesFromFiles(files: TreeNode[], namespaceDepth = 99): TreeNode[] {
  const convert = (nodes: TreeNode[]): TreeNode[] => {
    const result: TreeNode[] = [];
    for (const node of nodes) {
      if (!node.isLeaf) {
        const children = convert(node.children || []);
        if (children.length) result.push({ ...node, children });
        continue;
      }
      if (!/\.md$/i.test(node.name)) continue;

      const fullParts = pageNameFromFilename(node.name).split("/").filter(Boolean);
      if (!fullParts.length) continue;
      const parts = namespaceParts(fullParts, namespaceDepth);
      insertPage(result, parts, node.pageName, node.path, node.modifiedAt, node.canonicalPage);
    }
    sort(result);
    return result;
  };
  return convert(files);
}

function pagesFromApi(pages: any[], namespaceDepth = 99): TreeNode[] {
  const root: TreeNode[] = [];
  const journals: TreeNode = {
    name: "journals", path: "__journals", isLeaf: false,
    virtual: true, children: [],
  };
  for (const page of pages) {
    const name: string = page.originalName ?? page.name ?? "";
    if (!name || name.startsWith("$")) continue;
    if (page["journal?"] || page.journal) {
      journals.children!.push({ name, path: `__journals/${name}`, isLeaf: true, pageName: name,
        modifiedAt: parseModifiedTime(page) });
    } else {
      const parts = name.split("/").filter(Boolean);
      const visibleParts = namespaceParts(parts, namespaceDepth);
      insertPage(root, visibleParts, name, `__page/${name}`, parseModifiedTime(page));
    }
  }
  sort(root);
  journals.children!.sort((a, b) => b.name.localeCompare(a.name));
  if (journals.children!.length) root.unshift(journals);
  return root;
}

function insertPage(nodes: TreeNode[], parts: string[], pageName: string | undefined,
  filePath: string, modifiedAt?: number, canonicalPage?: boolean) {
  let siblings = nodes;
  const folderPrefix = filePath.startsWith("__page/") ? "" : filePath.slice(0, filePath.lastIndexOf("/") + 1);
  for (let i = 0; i < parts.length; i++) {
    const prefix = parts.slice(0, i + 1).join("/");
    const namespaceKey = `__namespace/${folderPrefix}${prefix}`;
    const isPagePart = i === parts.length - 1;
    let node = siblings.find((item) => item.namespaceKey === namespaceKey);

    if (isPagePart) {
      if (!node) {
        siblings.push({
          name: parts[i], path: filePath, isLeaf: true, pageName, pagePath: filePath,
          namespaceKey, modifiedAt, canonicalPage,
        });
      } else {
        node.pageName = pageName;
        node.pagePath = filePath;
        node.modifiedAt = modifiedAt;
        node.canonicalPage = canonicalPage;
        node.virtual = false;
        node.isLeaf = !node.children?.length;
        node.path = node.isLeaf ? filePath : namespaceKey;
      }
      continue;
    }

    if (!node) {
      node = { name: parts[i], path: namespaceKey, isLeaf: false, virtual: true, namespaceKey, children: [] };
      siblings.push(node);
    } else {
      node.path = namespaceKey;
      node.isLeaf = false;
      node.virtual = !node.pagePath;
      node.children = node.children || [];
    }
    siblings = node.children!;
  }
}

function sort(nodes: TreeNode[]) {
  nodes.sort((a, b) => {
    const priority = (n: TreeNode) => n.name.toLowerCase() === "contents" ? 0 : n.name.startsWith("_") ? 1 : 2;
    const p = priority(a) - priority(b);
    if (p) return p;
    if (a.isLeaf !== b.isLeaf) return a.isLeaf ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
  for (const node of nodes) if (node.children) sort(node.children);
}
