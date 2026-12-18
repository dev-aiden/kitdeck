import type { PresetLaunchSpec } from "../components/NewSessionModal";

export interface CustomPreset {
  id: string;
  projectId: string;
  name: string;
  primary: PresetLaunchSpec["primary"];
  secondary?: PresetLaunchSpec["secondary"];
}

const STORAGE_KEY = "kitdeck.customPresets.v1";

export function loadCustomPresets(): CustomPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is CustomPreset =>
        Boolean(p && typeof p.id === "string" && typeof p.projectId === "string" && typeof p.name === "string" && p.primary)
    );
  } catch {
    return [];
  }
}

export function saveCustomPresets(presets: CustomPreset[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors
  }
}
