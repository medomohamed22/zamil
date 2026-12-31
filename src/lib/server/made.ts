/**
 * What Zamil made for a user, by id: pictures with their layers (and the clean picture under the words),
 * and the content of documents. This is what lets a later "change the title" touch only the title.
 * Kept in memory during a reply and in the database for 30 days; without a user (tests) only in memory.
 */
import type { MadeFile, MadeImage, MadeStore } from "@/lib/agent/types";
import { isBeta } from "@/lib/edition";
import { agentDb } from "./pi";

export function madeStore(uid?: string): MadeStore {
  const images = new Map<string, MadeImage>();
  const files = new Map<string, MadeFile>();
  const saving: Promise<unknown>[] = [];
  const put = (id: string, kind: string, url: string | null, data: unknown) => {
    if (!uid) return;
    saving.push(
      agentDb("made", { uid, do: "put", id, kind, url, data }, AbortSignal.timeout(8_000)).catch((e: unknown) =>
        console.error(JSON.stringify({ event: "made_save_failed", kind, error: e instanceof Error ? e.message.slice(0, 200) : "" })),
      ),
    );
  };
  const get = async (id: string) => (uid ? await agentDb<{ kind: string; url: string | null; data: unknown } | null>("made", { uid, do: "get", id }, AbortSignal.timeout(8_000)).catch(() => null) : null);
  return {
    async image(id) {
      const here = images.get(id);
      // The saved logo has a name instead of an id, for every tool that takes a picture.
      if (!here && uid && isBeta() && /^brand(_\w+)?$/.test(id)) {
        const logo = await (await import("@/lib/tools/kit")).brandPicture(uid, id);
        if (!logo) return null;
        const made = { url: `data:image/png;base64,${logo.toString("base64")}` };
        images.set(id, made);
        return made;
      }
      if (here || !/^img_[a-z0-9]{6,24}$/.test(id)) return here ?? null;
      const r = await get(id);
      if (!r?.url || r.kind !== "image") return null;
      const made = { url: r.url, ...(r.data ? { design: r.data } : {}) };
      images.set(id, made);
      return made;
    },
    keepImage(id, made) {
      images.set(id, made);
      // Inline pictures (storage is off) live only in this reply.
      if (made.url.startsWith("https://")) put(id, "image", made.url, made.design ?? null);
    },
    async file(id) {
      const here = files.get(id);
      if (here || !/^doc_[a-f0-9]{12}$/.test(id)) return here ?? null;
      const r = await get(id);
      if (r?.kind !== "file" || !r.data) return null;
      files.set(id, r.data as MadeFile);
      return r.data as MadeFile;
    },
    keepFile(id, made) {
      files.set(id, made);
      put(id, "file", null, made);
    },
    async settle() {
      await Promise.allSettled(saving.splice(0));
    },
  };
}
