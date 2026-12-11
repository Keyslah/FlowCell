import { invoke } from "@tauri-apps/api/core";
import { packButtonDocumentTransport, unpackButtonDocumentTransport } from "../button/state/buttonDocumentTransport.js";
import { showOpenFileDialog, showSaveFileDialog } from "../lib/tauri.js";
import {
  isFlowCellThemeFile,
  normalizeFlowCellThemeFile,
  type FlowCellThemeFile,
  type ThemeTarget
} from "./themeModel.js";
import { isPortableTheme, themeTargetsMatch, type PortableTheme, type ThemeToolDescriptor } from "./portableTheme.js";

const THEME_FILE_FILTER =
  "Themes (*.json)|*.json";

export function themeProgramName(target: ThemeTarget): string | null {
  return target.kind === "program" ? target.programName : null;
}

export function flowCellThemeDirectory(target: ThemeTarget): Promise<string> {
  return invoke<string>("get_flowcell_theme_directory", { programName: themeProgramName(target) });
}

function suggestedThemeName(name: string): string {
  const stem = name.trim().replace(/[<>:\"/\\|?*]+/g, "-").replace(/\s+/g, " ") || "Theme";
  return stem.toLowerCase().endsWith(".json")
    ? stem
    : `${stem}.json`;
}

export async function saveFlowCellThemeFile(
  theme: FlowCellThemeFile,
  suggestedName: string
): Promise<string | null> {
  if (!isFlowCellThemeFile(theme)) {
    throw new Error("The Theme Editor produced an invalid FlowCell Theme file.");
  }
  const path = await showSaveFileDialog({
    title: "Save FlowCell Theme",
    filter: THEME_FILE_FILTER,
    defaultFileName: suggestedThemeName(suggestedName),
    initialDirectory: await flowCellThemeDirectory(theme.target)
  });
  if (!path) return null;
  return invoke<string>("save_flowcell_theme_file", { path, theme, programName: themeProgramName(theme.target) });
}

export async function loadFlowCellThemeFile(target: ThemeTarget): Promise<{
  path: string;
  theme: FlowCellThemeFile;
} | null> {
  const path = (await showOpenFileDialog({
    title: "Open FlowCell Theme",
    filter: THEME_FILE_FILTER,
    initialDirectory: await flowCellThemeDirectory(target),
    multiselect: false
  }))[0]?.trim();
  if (!path) return null;
  const loaded = await invoke<unknown>("load_flowcell_theme_file", { path, programName: themeProgramName(target) });
  const theme = normalizeFlowCellThemeFile(loaded);
  if (!theme) {
    throw new Error("The selected file is not a supported FlowCell Theme file.");
  }
  if (!themeTargetsMatch(theme.target, target)) throw new Error("This theme belongs to a different target. Select that target before opening it.");
  return { path, theme };
}

export interface ThemeLibraryEntry {
  name: string;
  path: string;
  supplied: boolean;
  format?: string;
  preview?: string | null;
}

export interface ReadThemeResult {
  path: string;
  portable: PortableTheme | null;
  theme: FlowCellThemeFile | null;
  legacy: unknown;
}

export function listThemeLibrary(target: ThemeTarget): Promise<ThemeLibraryEntry[]> {
  return invoke("list_flowcell_themes", { programName: themeProgramName(target) });
}

/** A local theme goes to the Recycle Bin; a supplied theme of the same name stays hidden from then on. */
export function deleteThemeFromLibrary(path: string, target: ThemeTarget): Promise<void> {
  return invoke("delete_flowcell_theme", { path, programName: themeProgramName(target) });
}

export async function readTheme(path: string, target: ThemeTarget): Promise<ReadThemeResult> {
  const value = unpackButtonDocumentTransport(await invoke<unknown>("read_flowcell_theme_archive", { path, programName: themeProgramName(target) }));
  if (isPortableTheme(value)) {
    if (!themeTargetsMatch(value.target, target)) throw new Error("This theme belongs to a different target.");
    return { path, portable: value, theme: value.theme, legacy: null };
  }
  const theme = normalizeFlowCellThemeFile(value);
  if (theme && !themeTargetsMatch(theme.target, target)) throw new Error("This theme belongs to a different target.");
  return { path, portable: null, theme, legacy: theme ? null : value };
}

export async function chooseThemeFile(target: ThemeTarget): Promise<ReadThemeResult | null> {
  const path = (await showOpenFileDialog({ title: "Open Theme", filter: THEME_FILE_FILTER,
    initialDirectory: await flowCellThemeDirectory(target), multiselect: false }))[0]?.trim();
  return path ? readTheme(path, target) : null;
}

export async function packageTheme(theme: PortableTheme): Promise<PortableTheme> {
  return unpackButtonDocumentTransport(await invoke("package_flowcell_theme_archive", { theme: packButtonDocumentTransport(theme), programName: themeProgramName(theme.target) })) as PortableTheme;
}

export async function materializeTheme(theme: PortableTheme): Promise<PortableTheme> {
  return unpackButtonDocumentTransport(await invoke("materialize_flowcell_theme_archive", { theme: packButtonDocumentTransport(theme), programName: themeProgramName(theme.target) })) as PortableTheme;
}

/** Read-only descriptors for verified embedded sources; extraction waits for Apply Theme. */
export function archiveSourceDescriptors(theme: PortableTheme): ThemeToolDescriptor[] {
  const sources = (theme as PortableTheme & { sources?: { dependencyId: string }[] }).sources ?? [];
  return sources.flatMap((source) => {
    const dependency = theme.dependencies.find((entry) => entry.id === source.dependencyId);
    if (!dependency) return [];
    const { id, ...identity } = dependency;
    return [{ ...identity, ownerButtonId: "", sourcePath: `theme-source:${id}`, catalogPath: null }];
  });
}

export async function legacyThemeIdentity(value: unknown): Promise<string> {
  const stable = (item: unknown): unknown => Array.isArray(item) ? item.map(stable)
    : item && typeof item === "object" ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, stable(child)])) : item;
  const bytes = new TextEncoder().encode(JSON.stringify(stable(value)));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return `legacy-${[...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function importedThemeFileName(theme: Pick<PortableTheme, "name" | "id">): string {
  return suggestedThemeName(theme.name);
}

export async function choosePortableThemeSavePath(
  theme: Pick<PortableTheme, "target" | "name">, existingPath?: string, suggestedPath?: string
): Promise<{ path: string; replaceExisting: boolean } | null> {
  const root = await flowCellThemeDirectory(theme.target);
  const canonical = (value: string) => value.replaceAll("\\", "/").toLowerCase();
  const remembered = existingPath && canonical(existingPath).startsWith(`${canonical(root)}/`) ? existingPath : null;
  const suggestion = remembered ?? (suggestedPath && canonical(suggestedPath).startsWith(`${canonical(root)}/`) ? suggestedPath : null);
  const separator = suggestion ? Math.max(suggestion.lastIndexOf("/"), suggestion.lastIndexOf("\\")) : -1;
  const path = await showSaveFileDialog({ title: "Save Theme", filter: THEME_FILE_FILTER,
    defaultFileName: suggestion ? suggestion.slice(separator + 1) : suggestedThemeName(theme.name),
    initialDirectory: suggestion ? suggestion.slice(0, separator) : root });
  // Only the native dialog can confirm replacing a different theme. Require an
  // explicit extension so backend normalization cannot change the confirmed path.
  return path ? { path, replaceExisting: path.toLowerCase().endsWith(".json") } : null;
}

export function savePortableThemeAtPath(theme: PortableTheme, path: string, replaceExisting = false): Promise<string> {
  // Package and write in one native worker; large encoded archives never return to the WebView.
  return invoke("save_portable_theme", { path, theme: packButtonDocumentTransport(theme), programName: themeProgramName(theme.target), replaceExisting });
}

export async function savePortableTheme(theme: PortableTheme, existingPath?: string): Promise<string | null> {
  const selection = await choosePortableThemeSavePath(theme, existingPath);
  if (!selection) return null;
  return savePortableThemeAtPath(theme, selection.path, selection.replaceExisting);
}

export async function exportPortableTheme(theme: PortableTheme): Promise<string | null> {
  const path = await showSaveFileDialog({ title: "Export Theme", filter: THEME_FILE_FILTER,
    defaultFileName: suggestedThemeName(theme.name),
    initialDirectory: await flowCellThemeDirectory(theme.target) });
  if (!path) return null;
  return invoke("export_flowcell_theme_archive", { path, theme: packButtonDocumentTransport(theme), programName: themeProgramName(theme.target) });
}
