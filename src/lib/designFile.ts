import { isBeta } from "@/lib/edition";

/** Files of design programs (test edition): they go up as they are and are opened in the workshop, never read as text. */
// Phones know few of these endings, so their types are listed too; otherwise the picker greys the files out.
export const DESIGN_ACCEPT = ".psd,.ai,.eps,.svg,.zip,image/vnd.adobe.photoshop,application/postscript,application/illustrator,application/zip,application/octet-stream";
export const isDesignFile = (name: string): boolean => isBeta() && /\.(psd|ai|eps|svg|zip)$/i.test(name);
export const designNote = (name: string, id: string): string => `[Design file "${name.replace(/["\[\]\n]/g, " ")}" = ${id}: open it with change_design (tool group workshop) and this id. Don't say what is in it before opening it.]`;
