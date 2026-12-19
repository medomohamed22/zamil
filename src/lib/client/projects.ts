import { relevantExcerpt } from "./docSearch";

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

/** Room for project files in each request (the server allows 60k with the instructions). */
const PROJECT_FILES_BUDGET = 52_000;

/**
 * What the server needs for a chat in this project. Files that fit are sent
 * whole (same text every turn, so it stays in the prompt cache); when they
 * don't, each file sends the parts most relevant to the question.
 */
export function projectForApi(p: Project | undefined, question = "") {
  if (!p) return undefined;
  const total = p.files.reduce((n, f) => n + f.text.length, 0);
  const files =
    total <= PROJECT_FILES_BUDGET
      ? p.files.map((f) => ({ name: f.name, text: f.text }))
      : p.files.map((f) => ({
          name: f.name,
          text: relevantExcerpt(f.text, question, Math.max(2_000, Math.floor((PROJECT_FILES_BUDGET * f.text.length) / total))).text,
        }));
  return { id: p.id, name: p.name, instructions: p.instructions, files };
}
