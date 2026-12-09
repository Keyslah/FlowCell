/** Text controls retain their own native editing history. */
export function buttonEditorHistoryShortcut(event: KeyboardEvent): "undo" | "redo" | null {
  if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return null;
  const target = event.target;
  if (target instanceof Element && target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox']")) return null;
  const key = event.key.toLowerCase();
  if (key === "y" || (key === "z" && event.shiftKey)) return "redo";
  return key === "z" && !event.shiftKey ? "undo" : null;
}
