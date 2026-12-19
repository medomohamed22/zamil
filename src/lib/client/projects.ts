export interface Project {
  id: string;
  name: string;
  instructions: string;
  files: { id: string; name: string; size: number; text: string }[];
  createdAt: number;
}

export const PROJECTS_STORAGE = "zamil-projects";

export function readProjects(): Project[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(PROJECTS_STORAGE) ?? "[]") as Project[];
    return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.id === "string") : [];
  } catch {
    return [];
  }
}

export function saveProjects(projects: Project[]) {
  try {
    localStorage.setItem(PROJECTS_STORAGE, JSON.stringify(projects));
  } catch {
    // Storage full: projects still work for this session.
  }
}

/** What the server needs for a chat in this project. */
export function projectForApi(p: Project | undefined) {
  if (!p) return undefined;
  return { name: p.name, instructions: p.instructions, files: p.files.map((f) => ({ name: f.name, text: f.text })) };
}
