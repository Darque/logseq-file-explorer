import {
  basename,
  copyFile,
  dirname,
  extname,
  getLastFsError,
  joinPath,
  readdir,
  readFileRaw,
  renamePath,
  revealInFinder,
  unlinkPath,
  writeFile,
} from "./fsOps";
import { createNewFile, createNewFolder } from "./newItem";
import { availableMoveFolders, fileRoot, moveFile } from "./moveFile";
import { pageNameFromFilename, readTitleProperty, writeTitleProperty } from "./pageTitle";

interface RowData {
  kind: "page" | "file" | "folder";
  source: "page" | "fs";
  path: string;
  page?: string;
  absPath?: string;
  canonical?: boolean;
  graphPath?: string;
}

let currentMenu: HTMLElement | null = null;
let onReload: (() => void) | null = null;

export function initContextMenu(reload: () => void) {
  onReload = reload;
  const host = (window as any).top?.document ?? document;

  host.addEventListener("contextmenu", handleContextMenu, true);
  host.addEventListener("click", handleDocClick, true);
  host.addEventListener("keydown", handleKey, true);
}

function handleContextMenu(e: MouseEvent) {
  const target = e.target as HTMLElement;
  const panel = target.closest?.("#fe-panel") as HTMLElement | null;
  if (!panel) return;

  const row = target.closest?.("#fe-panel .fe-row") as HTMLElement | null;

  let items: MenuItem[];
  if (row) {
    if (row.dataset.virtual === "1") return;
    const data = extractRowData(row);
    if (!data) return;
    items = menuItemsFor(data);
  } else {
    items = emptyAreaMenuItems();
  }

  e.preventDefault();
  e.stopPropagation();

  closeMenu();
  const menu = buildMenuFromItems(items);
  const host = (window as any).top?.document ?? document;
  host.body.appendChild(menu);
  positionMenu(menu, e);
  currentMenu = menu;
  menu.querySelector<HTMLElement>(":scope > .fe-ctx-item:not(.is-disabled)")?.focus();
}

function handleDocClick(e: MouseEvent) {
  if (!currentMenu) return;
  const target = e.target as HTMLElement | null;
  if (!target) return;
  if (target.closest?.(".fe-ctx-menu")) return;
  closeMenu();
}

function handleKey(e: KeyboardEvent) {
  if (e.key === "Escape" && currentMenu) closeMenu();
}

function closeMenu() {
  const host = (window as any).top?.document ?? document;
  host.querySelectorAll(".fe-ctx-menu").forEach((el: Element) => el.remove());
  currentMenu = null;
}

function extractRowData(row: HTMLElement): RowData | null {
  const kind = row.dataset.kind as RowData["kind"] | undefined;
  const source = row.dataset.source as RowData["source"] | undefined;
  const path = row.dataset.path;
  if (!kind || !source || !path) return null;
  const page = row.dataset.page;
  const canonical = row.dataset.canonical === "1" || path.startsWith("__page/") || path.startsWith("__journals/");

  const panel = row.closest("#fe-panel") as HTMLElement | null;
  const graphPath = panel?.dataset.graphPath || "";
  const absPath = graphPath ? joinPath(graphPath, path) : undefined;

  return { kind, source, path, page, absPath, canonical, graphPath };
}

interface MenuItem {
  label: string;
  action?: (event: MouseEvent) => Promise<void> | void;
  divider?: boolean;
  submenu?: MenuItem[];
  submenuLoader?: () => Promise<MenuItem[]>;
  disabled?: boolean;
}

function buildMenuFromItems(items: MenuItem[]): HTMLElement {
  const host = (window as any).top?.document ?? document;
  const menu = host.createElement("div");
  menu.className = "fe-ctx-menu";
  menu.setAttribute("role", "menu");
  menu.addEventListener("contextmenu", (e: Event) => e.preventDefault());
  for (const item of items) renderItem(menu, item);
  return menu;
}

function renderItem(parent: HTMLElement, item: MenuItem) {
  const host: Document = (window as any).top?.document ?? document;
  if (item.divider) {
    const d = host.createElement("div");
    d.className = "fe-ctx-divider";
    parent.appendChild(d);
    return;
  }
  const row = host.createElement("div");
  row.className = "fe-ctx-item" + (item.disabled ? " is-disabled" : "");
  row.setAttribute("role", "menuitem");
  row.tabIndex = item.disabled ? -1 : 0;
  row.textContent = item.label;
  if (!item.disabled) {
    row.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const siblings = Array.from(parent.querySelectorAll<HTMLElement>(":scope > .fe-ctx-item:not(.is-disabled)"));
        const currentIndex = siblings.indexOf(row);
        const step = event.key === "ArrowDown" ? 1 : -1;
        siblings[(currentIndex + step + siblings.length) % siblings.length]?.focus();
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        row.click();
      }
    });
  }

  if (item.submenu || item.submenuLoader) {
    row.classList.add("has-submenu");
    const arrow = host.createElement("span");
    arrow.className = "fe-ctx-arrow";
    arrow.textContent = "▸";
    row.appendChild(arrow);

    let subEl: HTMLElement | null = null;
    row.addEventListener("mouseenter", () => {
      if (subEl) return;
      const submenu = host.createElement("div");
      subEl = submenu;
      submenu.className = "fe-ctx-menu fe-ctx-submenu";
      if (item.submenu) {
        for (const s of item.submenu) renderItem(submenu, s);
      } else {
        renderItem(submenu, { label: "Loading…", disabled: true });
      }
      host.body.appendChild(submenu);
      positionSubmenu(submenu, row);
      if (item.submenuLoader) {
        void item.submenuLoader().then((items) => {
          if (subEl !== submenu || !submenu.isConnected) return;
          submenu.replaceChildren();
          const choices = items.length ? items : [{ label: "No destination folders", disabled: true }];
          for (const choice of choices) renderItem(submenu, choice);
          positionSubmenu(submenu, row);
        }).catch((error) => {
          if (subEl !== submenu || !submenu.isConnected) return;
          submenu.replaceChildren();
          const message = error instanceof Error ? error.message : String(error);
          const failed = host.createElement("div");
          failed.className = "fe-ctx-item is-disabled";
          failed.textContent = "Could not load folders";
          failed.title = message;
          submenu.appendChild(failed);
          positionSubmenu(submenu, row);
        });
      }
    });
    row.addEventListener("mouseleave", () => {
      setTimeout(() => {
        if (subEl && !subEl.matches(":hover")) {
          subEl.remove();
          subEl = null;
        }
      }, 120);
    });
  } else if (item.action && !item.disabled) {
    row.addEventListener("click", async (e) => {
      e.stopPropagation();
      closeMenu();
      try {
        await item.action!(e);
      } catch (err) {
        console.error("[file-explorer] action failed:", err);
      }
    });
  }

  parent.appendChild(row);
}

function positionMenu(menu: HTMLElement, e: Pick<MouseEvent, "pageX" | "pageY">) {
  const hostWin = (window as any).top ?? window;
  const x = e.pageX;
  const y = e.pageY;
  menu.style.left = x + "px";
  menu.style.top = y + "px";
  const place = () => {
    const rect = menu.getBoundingClientRect();
    const vw = hostWin.innerWidth;
    const vh = hostWin.innerHeight;
    if (rect.right > vw) {
      menu.style.left = Math.max(0, x - rect.width - 4) + "px";
    }
    if (rect.bottom > vh) {
      menu.style.top = Math.max(0, y - rect.height - 4) + "px";
    }
  };
  hostWin.requestAnimationFrame(place);
}

function positionSubmenu(menu: HTMLElement, row: HTMLElement) {
  const hostWin = (window as any).top ?? window;
  const rect = row.getBoundingClientRect();
  menu.style.left = rect.right + hostWin.scrollX + "px";
  menu.style.top = rect.top + hostWin.scrollY + "px";
  hostWin.requestAnimationFrame(() => {
    const menuRect = menu.getBoundingClientRect();
    const vw = hostWin.innerWidth;
    const vh = hostWin.innerHeight;
    if (menuRect.right > vw) {
      menu.style.left = Math.max(0, rect.left + hostWin.scrollX - menuRect.width) + "px";
    }
    if (menuRect.bottom > vh) {
      menu.style.top = Math.max(4, vh - menuRect.height - 4 + hostWin.scrollY) + "px";
    }
  });
}

function emptyAreaMenuItems(): MenuItem[] {
  return [
    { label: "New file", action: async () => { await createNewFile(); onReload?.(); } },
    { label: "New folder", action: async () => { await createNewFolder(); onReload?.(); } },
  ];
}

function menuItemsFor(data: RowData): MenuItem[] {
  const isPage = data.kind === "page" || !!data.page;
  const isFile = data.kind === "file";
  const isFolder = data.kind === "folder";
  const abs = data.absPath || "";

  const items: MenuItem[] = [];

  if (isFolder) {
    items.push({
      label: "New file",
      action: async () => { await createNewFile(data.path); onReload?.(); },
    });
    items.push({
      label: "New folder",
      action: async () => { await createNewFolder(data.path); onReload?.(); },
    });
    items.push({ divider: true } as MenuItem);
  }

  if (isPage && data.page) {
    items.push({
      label: "Open in new tab",
      action: () => {
        (logseq as any).App.pushState("page", { name: data.page });
      },
    });
    items.push({
      label: "Open to the right",
      action: async () => {
        try {
          const page = await (logseq as any).Editor.getPage?.(data.page);
          const id = page?.uuid ?? page?.name ?? data.page;
          await (logseq as any).Editor.openInRightSidebar?.(id);
        } catch (err) {
          console.error("[file-explorer] openInRightSidebar failed:", err);
          toast("Open to the right failed", "warning");
        }
      },
    });
    items.push({
      label: "Open in new window",
      action: async () => {
        const apis = (window as any).top?.apis ?? (window as any).apis;
        const graph = await (logseq as any).App.getCurrentGraph();
        try {
          await apis?.doAction?.(["openNewWindow", (graph as any)?.path]);
        } catch (err) {
          console.error("[file-explorer] openNewWindow failed:", err);
          toast("Open in new window failed", "warning");
        }
      },
    });
    items.push({ divider: true } as MenuItem);
  }

  if (isFile || isPage) {
    items.push({
      label: "Duplicate",
      action: async () => {
        if (!abs) return;
        const dir = dirname(abs);
        const name = basename(abs);
        const ext = extname(name);
        const base = ext ? name.slice(0, -ext.length - 1) : name;
        const dest = joinPath(dir, `${base} (copy)${ext ? "." + ext : ""}`);
        const graph = await (logseq as any).App.getCurrentGraph();
        const ok = await copyFile((graph as any)?.path || "", abs, dest);
        if (ok) toast("Duplicated");
        else toast("Duplicate failed", "warning");
        onReload?.();
      },
    });
    items.push({
      label: "Move file to…",
      disabled: !data.graphPath || !fileRoot(data.path),
      submenuLoader: async () => {
        const folders = await availableMoveFolders(data.graphPath!, data.path);
        return folders.map((folder) => ({
          label: folder,
          action: () => moveToFolder(data, folder),
        }));
      },
    });
  }

  items.push({
    label: "Copy path",
    submenu: [
      {
        label: "Absolute path",
        action: () => copyToClipboard(abs),
      },
      {
        label: "Relative path",
        action: () => copyToClipboard(data.path),
      },
    ],
  });

  if (isFile) {
    items.push({
      label: "Open in default app",
      action: async () => {
        if (!abs) return;
        const apis = (window as any).top?.apis ?? (window as any).apis;
        try {
          if (typeof apis?.openPath === "function") {
            await apis.openPath(abs);
            return;
          }
          const r = await apis?.doAction?.(["openPath", abs]);
          if (r === undefined || r === null) return;
        } catch {
          /* fall through */
        }
        try {
          await (logseq as any).Assets?.builtInOpen?.(abs);
        } catch (err) {
          console.error("[file-explorer] open in default app failed:", err);
          toast("Open failed", "warning");
        }
      },
    });
  }

  items.push({
    label: "Reveal in Finder",
    action: () => {
      if (abs) revealInFinder(abs);
    },
  });

  if (isPage && data.page) {
    items.push({
      label: "Insert link in Journal",
      action: async () => {
        try {
          const Editor = (logseq as any).Editor;
          let todayName: string | undefined;
          try {
            const today = await Editor.getTodayPage?.();
            todayName = today?.name ?? today?.originalName;
          } catch { /* noop */ }
          if (!todayName) {
            const d = new Date();
            const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
            todayName = iso;
          }
          await Editor.appendBlockInPage?.(todayName, `[[${data.page}]]`);
          toast("Inserted into today's journal");
        } catch (err) {
          console.error("[file-explorer] insert-link failed:", err);
          toast("Insert failed", "warning");
        }
      },
    });
  }

  items.push({ divider: true } as MenuItem);

  if ((isPage && data.page) || isFile || isFolder) {
    items.push({
      label: "Rename…",
      action: (event) => showRenameDialog(data, event),
    });
  }

  items.push({
    label: "Delete",
    action: async () => {
      if (!abs) return;
      if (!confirm(`Delete ${basename(abs)}?`)) return;
      if (isPage && data.page && data.canonical) {
        try {
          await (logseq as any).Editor.deletePage(data.page);
          toast("Deleted");
        } catch {
          toast("Delete failed", "warning");
        }
      } else {
        const graph = await (logseq as any).App.getCurrentGraph();
        const ok = await unlinkPath((graph as any)?.path || "", abs);
        if (ok) toast("Deleted");
        else toast(`Delete failed: ${getLastFsError() || "unknown error"}`, "warning");
      }
      onReload?.();
    },
  });

  return items;
}

function normalizeRelativePath(path: string, graphPath: string): string {
  const normalized = path.replace(/\\/g, "/");
  const graph = graphPath.replace(/\\/g, "/").replace(/\/+$/, "");
  return (normalized.startsWith(graph + "/") ? normalized.slice(graph.length + 1) : normalized)
    .replace(/^\.\//, "").replace(/^\/+/, "");
}

function readFileText(absPath: string, timeoutMs = 2000): Promise<string | null> {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), timeoutMs);
    void readFileRaw(absPath).then((content) => {
      clearTimeout(timeout);
      resolve(typeof content === "string" ? content : null);
    }, () => {
      clearTimeout(timeout);
      resolve(null);
    });
  });
}

async function destinationExists(graphPath: string, targetAbs: string): Promise<boolean> {
  const entries = await readdir(graphPath);
  if (!Array.isArray(entries)) throw new Error("Could not verify the new file name.");
  const target = normalizeRelativePath(targetAbs, graphPath);
  return entries.some((entry) => {
    const info = entry as { path?: string; filePath?: string } | null;
    const raw = typeof entry === "string" ? entry : info?.path ?? info?.filePath;
    return typeof raw === "string" && normalizeRelativePath(raw, graphPath) === target;
  });
}

async function graphUsesTripleLowbar(graphPath: string): Promise<boolean> {
  const config = await readFileText(joinPath(graphPath, "logseq/config.edn"));
  if (!config) return false;
  return config.split(/\r?\n/).some((line) => {
    const active = line.split(";;", 1)[0];
    return /:file\/name-format\s+:triple-lowbar(?:\s|}|$)/.test(active);
  });
}

async function showRenameDialog(data: RowData, pointer: Pick<MouseEvent, "clientX" | "clientY">): Promise<void> {
  const host: Document = (window as any).top?.document ?? document;
  const isFolder = data.kind === "folder";
  const syntheticPage = data.path.startsWith("__page/") || data.path.startsWith("__journals/");
  // The path is authoritative for file graphs. Keep the dataset flag for
  // synthetic API-only pages, but don't let a missing render attribute route a
  // real pages/ or journals/ file through raw filesystem rename.
  const canonicalPath = /^(?:pages|journals)\//i.test(data.path.replace(/\\/g, "/"));
  const isCanonicalPage = data.kind === "page" && !!data.page && (data.canonical === true || canonicalPath);
  const abs = data.absPath || (data.graphPath && !syntheticPage ? joinPath(data.graphPath, data.path) : "");
  if (!abs && !isCanonicalPage) {
    toast("Could not locate this file", "warning");
    return;
  }

  const currentName = abs ? basename(abs) : data.page!;
  const markdown = !isFolder && (isCanonicalPage || currentName.toLowerCase().endsWith(".md"));
  const titleEditable = markdown;
  const overlay = host.createElement("div");
  overlay.className = "fe-rename-backdrop";
  const dialog = host.createElement("form");
  dialog.className = "fe-rename-dialog";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "fe-rename-heading");

  const heading = host.createElement("h2");
  heading.id = "fe-rename-heading";
  heading.textContent = "Rename";
  const nameLabel = host.createElement("label");
  nameLabel.className = "fe-rename-label";
  nameLabel.textContent = "File name";
  const nameInput = host.createElement("input");
  nameInput.className = "fe-rename-input";
  nameInput.type = "text";
  nameInput.value = currentName;
  nameInput.autocomplete = "off";
  nameLabel.appendChild(nameInput);

  let titleInput: HTMLInputElement | null = null;
  if (titleEditable) {
    const titleLabel = host.createElement("label");
    titleLabel.className = "fe-rename-label";
    titleLabel.textContent = "Title (title::)";
    titleInput = host.createElement("input");
    titleInput.className = "fe-rename-input";
    titleInput.type = "text";
    titleInput.autocomplete = "off";
    titleInput.setAttribute("aria-label", "Title property value");
    titleLabel.appendChild(titleInput);
    dialog.appendChild(titleLabel);
  }

  const status = host.createElement("div");
  status.className = "fe-rename-status";
  status.setAttribute("role", "status");
  const buttons = host.createElement("div");
  buttons.className = "fe-rename-buttons";
  const cancel = host.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  const save = host.createElement("button");
  save.type = "submit";
  save.className = "primary";
  save.textContent = "Save";
  buttons.append(cancel, save);
  dialog.prepend(heading, nameLabel);
  dialog.append(status, buttons);
  overlay.appendChild(dialog);
  host.body.appendChild(overlay);
  positionRenameDialog(dialog, host, pointer.clientX, pointer.clientY);

  let originalContent: string | null = null;
  let canonicalPageUuid: string | undefined;
  let canonicalPageName: string | undefined;
  let titleWasEdited = false;
  let closed = false;
  let titleLoad: Promise<void> = Promise.resolve();
  let dialogKeyHandler: ((event: KeyboardEvent) => void) | undefined;
  const close = () => {
    if (closed) return;
    closed = true;
    if (dialogKeyHandler) host.removeEventListener("keydown", dialogKeyHandler, true);
    overlay.remove();
  };
  const setError = (message: string) => {
    status.textContent = message;
    status.classList.add("is-error");
    positionRenameDialog(dialog, host, pointer.clientX, pointer.clientY);
  };
  cancel.addEventListener("click", close);
  titleInput?.addEventListener("input", () => {
    titleWasEdited = true;
  });
  dialogKeyHandler = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === "Enter" && !event.isComposing &&
      (event.target === nameInput || event.target === titleInput)) {
      event.preventDefault();
      event.stopPropagation();
      if (!save.disabled) dialog.requestSubmit(save);
    }
  };
  host.addEventListener("keydown", dialogKeyHandler, true);
  nameInput.focus();
  nameInput.select();

  if (titleInput) {
    titleLoad = (async () => {
      let title = "";
      if (isCanonicalPage) {
        try {
          const page = await (logseq as any).Editor.getPage?.(data.page);
          if (typeof page?.uuid === "string") canonicalPageUuid = page.uuid;
          // renamePage resolves the indexed page key, which is `name`.
          // originalName is display casing and can be rejected as the source
          // identifier by file-graph builds.
          if (typeof page?.name === "string") canonicalPageName = page.name;
          else if (typeof page?.originalName === "string") canonicalPageName = page.originalName;
          title = typeof page?.properties?.title === "string" ? page.properties.title : "";
        } catch (error) {
          console.warn("[file-explorer] could not read page title:", error);
        }
      }
      if (!title && abs) {
        const content = await readFileText(abs);
        if (content !== null) {
          originalContent = content;
          title = readTitleProperty(content);
        }
      }
      if (!closed && !titleWasEdited) titleInput!.value = title;
    })().catch((error) => {
      console.warn("[file-explorer] could not load title field:", error);
    });
  }

  dialog.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    await titleLoad;
    if (closed) return;
    status.textContent = "";
    status.classList.remove("is-error");
    const enteredName = nameInput.value.trim();
    const invalidSeparators = syntheticPage && isCanonicalPage
      ? /[\\\0]/.test(enteredName) || enteredName.split("/").some((part) => part === "." || part === "..")
      : /[\\/\0]/.test(enteredName);
    if (!enteredName || enteredName === "." || enteredName === ".." || invalidSeparators) {
      setError("Enter a file name without folder separators.");
      nameInput.focus();
      return;
    }

    let targetName = enteredName;
    const currentExtension = extname(currentName);
    const enteredExtension = extname(enteredName);
    if (abs && currentExtension && !enteredExtension) targetName += `.${currentExtension}`;
    if (markdown && currentExtension === "md" && !targetName.toLowerCase().endsWith(".md")) {
      setError("Logseq page files must keep the .md extension.");
      nameInput.focus();
      return;
    }

    const titleValue = titleInput?.value.trim() || "";
    const nameChanged = targetName !== currentName;
    const targetPageName = pageNameFromFilename(targetName);
    const graphPath = data.graphPath || (await (logseq as any).App.getCurrentGraph())?.path || "";
    if (!graphPath) {
      setError("No graph is open.");
      return;
    }
    if (isCanonicalPage && nameChanged && targetPageName.includes("/") &&
      !await graphUsesTripleLowbar(graphPath)) {
      setError("This graph uses Logseq's legacy %2F namespace filenames. Set its Filename format to Triple underscores, then retry.");
      return;
    }

    save.disabled = true;
    cancel.disabled = true;
    status.textContent = "Saving…";
    positionRenameDialog(dialog, host, pointer.clientX, pointer.clientY);
    try {
      if (isCanonicalPage) {
        const Editor = (logseq as any).Editor;
        if (nameChanged && typeof Editor.renamePage !== "function") {
          throw new Error("This Logseq version cannot rename pages.");
        }
        if (!canonicalPageName || (titleValue && !canonicalPageUuid)) {
          const page = await Editor.getPage?.(data.page);
          // Prefer the indexed key; fall back to display casing for older SDKs.
          if (typeof page?.name === "string") canonicalPageName = page.name;
          else if (typeof page?.originalName === "string") canonicalPageName = page.originalName;
          if (typeof page?.uuid === "string") canonicalPageUuid = page.uuid;
        }
        const oldPageName = canonicalPageName || data.page!;
        if (titleValue && typeof Editor.upsertBlockProperty !== "function") {
          throw new Error("This Logseq version cannot update page properties.");
        }
        if (titleValue && !canonicalPageUuid) throw new Error("Could not find the page to update its title.");

        if (nameChanged) {
          // renamePage resolves the indexed page key (`name`). Keep the UUID
          // for page-property updates only.
          await Editor.renamePage(oldPageName, targetPageName);
          const renamedPage = await Editor.getPage?.(targetPageName);
          if (!renamedPage || (canonicalPageUuid && renamedPage.uuid !== canonicalPageUuid)) {
            throw new Error("Logseq did not complete the page rename. Check whether that page name already exists.");
          }
        }
        if (titleValue) {
          try {
            await Editor.upsertBlockProperty(canonicalPageUuid, "title", titleValue);
          } catch (error) {
            if (nameChanged) {
              try {
                await Editor.renamePage(targetPageName, oldPageName);
              } catch (rollbackError) {
                console.error("[file-explorer] page rename rollback failed:", rollbackError);
                onReload?.();
              }
            }
            throw error;
          }
        }
      } else {
        const targetAbs = joinPath(dirname(abs), targetName);
        if (nameChanged && await destinationExists(graphPath, targetAbs)) {
          throw new Error("A file with that name already exists in the destination.");
        }
        if (titleValue) {
          let content = originalContent;
          if (content === null) {
            const current = await readFileText(abs);
            if (current === null) throw new Error("Could not read the file to update its title.");
            content = current;
            originalContent = current;
          }
          const updated = writeTitleProperty(content, titleValue);
          if (!await writeFile(graphPath, abs, updated)) {
            throw new Error(getLastFsError() || "Could not save the title property.");
          }
        }
        if (nameChanged && !await renamePath(abs, targetAbs)) {
          const renameError = getLastFsError() || "Could not rename the file.";
          if (titleValue && originalContent !== null) await writeFile(graphPath, abs, originalContent);
          throw new Error(renameError);
        }
      }
      close();
      toast(titleValue ? "Saved" : "Renamed");
      onReload?.();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setError(message);
      save.disabled = false;
      cancel.disabled = false;
    }
  });
}

function positionRenameDialog(dialog: HTMLElement, host: Document, pointerX: number, pointerY: number): void {
  const viewport = host.defaultView ?? window;
  const margin = 16;
  const gap = 12;
  const width = viewport.innerWidth || host.documentElement.clientWidth;
  const height = viewport.innerHeight || host.documentElement.clientHeight;
  const rect = dialog.getBoundingClientRect();

  let left = pointerX + gap;
  if (left + rect.width > width - margin) left = pointerX - rect.width - gap;
  left = Math.max(margin, Math.min(left, width - rect.width - margin));

  let top = pointerY + gap;
  if (top + rect.height > height - margin) top = pointerY - rect.height - gap;
  top = Math.max(margin, Math.min(top, height - rect.height - margin));

  dialog.style.left = `${left}px`;
  dialog.style.top = `${top}px`;
}

async function moveToFolder(data: RowData, folder: string): Promise<void> {
  if (!data.graphPath) return;
  try {
    await moveFile(data.graphPath, data.path, folder);
    toast("Moved");
    onReload?.();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    toast(`Move failed: ${message}`, "warning");
  }
}

async function copyToClipboard(text: string) {
  if (!text) {
    toast("Nothing to copy", "warning");
    return;
  }
  try {
    const apis = (window as any).top?.apis ?? (window as any).apis;
    if (typeof apis?.copyToClipboard === "function") {
      apis.copyToClipboard(text);
      toast("Copied");
      return;
    }
  } catch {
    /* fall through to navigator */
  }
  try {
    const nav = (window as any).top?.navigator ?? navigator;
    await nav.clipboard.writeText(text);
    toast("Copied");
    return;
  } catch {
    /* fall through to textarea */
  }
  try {
    const doc = (window as any).top?.document ?? document;
    const ta = doc.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    doc.body.appendChild(ta);
    ta.select();
    doc.execCommand("copy");
    doc.body.removeChild(ta);
    toast("Copied");
  } catch {
    toast("Copy failed", "warning");
  }
}

function toast(msg: string, kind: "success" | "warning" = "success") {
  try {
    (logseq as any).UI?.showMsg?.(msg, kind);
  } catch {
    /* noop */
  }
}
