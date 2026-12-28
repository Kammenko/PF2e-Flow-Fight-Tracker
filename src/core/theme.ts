export type AppThemeId = "nethys" | "parchment" | "dungeon" | "chartroom";

export interface AppThemeMeta {
  id: AppThemeId;
  label: string;
  swatchLeft: string;
  swatchRight: string;
  isLight: boolean;
}

export const APP_THEMES: readonly AppThemeMeta[] = [
  {
    id: "nethys",
    label: "Nethys",
    swatchLeft: "#1b1b1b",
    swatchRight: "#522e2c",
    isLight: false,
  },
  {
    id: "parchment",
    label: "Parchment",
    swatchLeft: "#f6eedb",
    swatchRight: "#7a1f14",
    isLight: true,
  },
  {
    id: "dungeon",
    label: "Dungeon",
    swatchLeft: "#1f2226",
    swatchRight: "#e39a3b",
    isLight: false,
  },
  {
    id: "chartroom",
    label: "Chart room",
    swatchLeft: "#f7f8f4",
    swatchRight: "#1f5c5a",
    isLight: true,
  },
] as const;

const THEME_LS_KEY = "pf2e_flow_ui_theme_v1";

export function isValidThemeId(val: unknown): val is AppThemeId {
  return (
    val === "nethys" ||
    val === "parchment" ||
    val === "dungeon" ||
    val === "chartroom"
  );
}

export function loadSavedTheme(): AppThemeId {
  try {
    const raw = localStorage.getItem(THEME_LS_KEY);
    if (isValidThemeId(raw)) return raw;
  } catch {
    // Ignore storage access errors
  }
  return "nethys";
}

export function applyTheme(theme: AppThemeId): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
  try {
    localStorage.setItem(THEME_LS_KEY, theme);
  } catch {
    // Ignore storage access errors
  }
}
