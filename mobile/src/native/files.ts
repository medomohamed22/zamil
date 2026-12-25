import { Directory, File, Paths } from "expo-file-system";
import { getContentUriAsync } from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import { Asset, requestPermissionsAsync as requestMediaPermissions } from "expo-media-library";
import * as Sharing from "expo-sharing";
import type { ProducedFile, ProducedImage } from "@/lib/agent/types";
import { kv } from "~/lib/kv";
import { tr, useLangStore } from "~/lib/i18n";
import { cacheFile, keptUri } from "~/lib/media";
import { haptic } from "./haptics";
import { toast } from "~/ui/Toast";

const t = (k: Parameters<typeof tr>[1]) => tr(useLangStore.getState().lang, k);
const dlDir = () => {
  const d = new Directory(Paths.cache, "dl");
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
};

/** A generated file as a local file (downloaded from its stored link, or written from inline bytes). */
export async function localFileFor(f: ProducedFile): Promise<string | null> {
  try {
    if (f.base64) return cacheFile(f.name, f.base64);
    const kept = keptUri(f);
    if (kept && new File(kept).exists) {
      // Under its own name, for the app that opens it.
      const copy = new File(dlDir(), f.name.replace(/[/\\?%*:|"<>]/g, "_"));
      if (copy.exists) copy.delete();
      new File(kept).copySync(copy);
      return copy.uri;
    }
    if (f.url) {
      const dest = new File(dlDir(), f.name.replace(/[/\\?%*:|"<>]/g, "_"));
      if (dest.exists) dest.delete();
      const out = await File.downloadFileAsync(f.url, dest);
      return out.uri;
    }
  } catch {
    // fall through
  }
  return null;
}

/** Open a file in the phone's app for it (PDF viewer, Word, Sheets…). */
export async function openFile(f: ProducedFile) {
  const uri = await localFileFor(f);
  if (!uri) return toast(t("downloadFailed"));
  try {
    const contentUri = await getContentUriAsync(uri);
    await IntentLauncher.startActivityAsync("android.intent.action.VIEW", { data: contentUri, flags: 1, type: f.mime });
  } catch {
    await shareFile(f, uri);
  }
}

export async function shareFile(f: ProducedFile, known?: string) {
  const uri = known ?? (await localFileFor(f));
  if (!uri) return toast(t("downloadFailed"));
  await Sharing.shareAsync(uri, { mimeType: f.mime, dialogTitle: f.name }).catch(() => {});
}

/**
 * Save to a folder the user picks once (e.g. Download); later saves go
 * straight there. Uses Android's document picker, so no storage permission.
 */
export async function saveFile(f: ProducedFile) {
  const uri = await localFileFor(f);
  if (!uri) return toast(t("downloadFailed"));
  try {
    let dir: Directory | null = null;
    const saved = kv.get("zamil-save-dir");
    if (saved) {
      try {
        dir = new Directory(saved);
        if (!dir.exists) dir = null;
      } catch {
        dir = null;
      }
    }
    if (!dir) {
      dir = await Directory.pickDirectoryAsync();
      kv.set("zamil-save-dir", dir.uri);
    }
    const target = dir.createFile(f.name, f.mime);
    target.write(new File(uri).bytesSync());
    haptic.success();
    toast(t("savedToDownloads"), { label: t("openFile"), run: () => void openFile(f) });
  } catch {
    kv.remove("zamil-save-dir");
    toast(t("downloadFailed"));
  }
}

/** Save a generated image to the gallery (asks only for "add photos" access, never to read your photos). */
export async function saveImage(img: ProducedImage) {
  let uri: string;
  try {
    uri = await localImage(img);
  } catch {
    return toast(t("downloadFailed"));
  }
  try {
    const perm = await requestMediaPermissions(true, ["photo"]);
    if (!perm.granted) return toast(t("downloadFailed"));
    await Asset.create(uri);
    haptic.success();
    toast(t("savedToGallery"));
  } catch {
    toast(t("downloadFailed"));
  }
}

/** A file made on this phone: pictures and videos go to the gallery, the rest opens the share sheet. */
export async function saveLocal(uri: string, name: string, mime: string) {
  try {
    const dest = new File(dlDir(), name.replace(/[/\\?%*:|"<>]/g, "_"));
    if (dest.exists) dest.delete();
    await new File(uri).move(dest);
    if (/^(image|video)\//.test(mime)) {
      const perm = await requestMediaPermissions(true, ["photo", "video"]);
      if (perm.granted) {
        await Asset.create(dest.uri);
        haptic.success();
        return toast(t("savedToGallery"));
      }
    }
    await Sharing.shareAsync(dest.uri, { mimeType: mime || undefined, dialogTitle: name });
  } catch {
    toast(t("downloadFailed"));
  }
}

/** The image as a local file (written from inline data, or downloaded from its link). */
async function localImage(img: ProducedImage): Promise<string> {
  const ext = (mime: string) => (mime.split("/")[1] ?? "png").replace("jpeg", "jpg");
  if (img.url.startsWith("data:")) {
    const m = /^data:([^;,]+);base64,(.*)$/s.exec(img.url);
    if (!m) throw new Error("bad image");
    return cacheFile(`${img.id}.${ext(m[1])}`, m[2]);
  }
  if (img.url.startsWith("https://")) {
    const dest = new File(dlDir(), `${img.id}.${ext(img.mime)}`);
    if (dest.exists) dest.delete();
    return (await File.downloadFileAsync(img.url, dest)).uri;
  }
  return img.url; // already a file on the phone
}

export async function shareImage(img: ProducedImage) {
  try {
    await Sharing.shareAsync(await localImage(img), { mimeType: img.mime });
  } catch {
    toast(t("downloadFailed"));
  }
}
