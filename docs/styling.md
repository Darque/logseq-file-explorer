# Styling

`src/styles.css` is imported as raw text and injected into Logseq's host page with `logseq.provideStyle`. The plugin uses Logseq's `--ls-*` CSS variables for panel backgrounds, borders, text, hover, selection, and drag feedback. CSS variables have fallbacks for themes that omit them.

The panel reuses Logseq's `monaco-list` and `monaco-tl-*` class names for tree rows. Chevron rotation shows expanded folders. The left sidebar container is made a positioning ancestor by `ensurePanelContainerRelative()` so `.fe-panel { position: absolute; inset: 0 }` stays in the sidebar.

The tab bar holds **Name**, **Date**, New file, New folder, Refresh, and Settings. Leaf labels use ellipsis; the timestamp occupies a right-aligned column. Noncanonical filesystem leaves can display a dim extension suffix. A tooltip appears only when the label overflows.

`src/contextMenu.ts` appends menus to the host body. `.fe-ctx-menu` uses absolute positioning and a high stacking level so submenus avoid sidebar clipping. Drag state uses `.is-dragging` and `.drop-target` styles. The list scrollbar is narrow and translucent.

After changing CSS, rebuild and reload the plugin in Logseq.

## Sidebar width

Logseq 0.10.15's `sidebar-resizer` in `frontend/components/container.cljs` clamps drag width to 240–460 pixels before setting `--ls-left-sidebar-width`. A CSS maximum cannot remove that JavaScript clamp. `src/sidebarWidth.ts` mounts a separate pointer/keyboard resize handle at the same sidebar edge and disables pointer events on the native handle while the plugin is loaded. It writes the shared CSS variable, so Logseq's page offset follows the width, and persists the chosen value in plugin settings. The range is 240–1600 pixels, constrained by the window width to leave 320 pixels for content. The observer reattaches the handle if Logseq replaces the sidebar; unload removes the handle, observer, and width override.
