/** Versions of a picture or a document within one chat. */
import type { ChatFile, ChatMessage } from "@/lib/agents";
import type { ProducedImage } from "@/lib/agent/types";

export interface Version {
  img: ProducedImage;
  /** The user's own photo, before anything was done. */
  original?: boolean;
}

/** All pictures that go back to the same one, oldest first. */
export function versionsOf(messages: ChatMessage[], img: ProducedImage): Version[] {
  const all: Version[] = [];
  for (const m of messages) {
    for (const a of m.attachments ?? []) if (a.dataUrl && a.mime.startsWith("image/")) all.push({ original: true, img: { id: `upload_${a.id}`, url: a.dataUrl, mime: a.mime, prompt: a.name } });
    for (const i of m.images ?? []) if (i.url && !all.some((v) => v.img.id === i.id)) all.push({ img: i });
  }
  const byId = new Map(all.map((v) => [v.img.id, v]));
  const root = (id: string): string => {
    const seen = new Set<string>();
    let at = id;
    for (let from = byId.get(at)?.img.from; from && byId.has(from) && !seen.has(from); from = byId.get(at)?.img.from) {
      seen.add(from);
      at = from;
    }
    return at;
  };
  const mine = root(img.id);
  return all.filter((v) => root(v.img.id) === mine);
}

const docId = (f: ChatFile): string | undefined => /"id":"(doc_[0-9a-f]+)"/.exec(f.spec ?? "")?.[1];

/** The versions of a document before this one, newest first. */
export function earlierFiles(messages: ChatMessage[], file: ChatFile): ChatFile[] {
  const all = messages.flatMap((m) => m.files ?? []);
  const out: ChatFile[] = [];
  for (let from = file.from; from && out.length < 12; ) {
    const f = all.find((x) => docId(x) === from);
    if (!f || out.includes(f)) break;
    out.push(f);
    from = f.from;
  }
  return out;
}
