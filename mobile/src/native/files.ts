import { Directory, File, Paths } from "expo-file-system";
import { getContentUriAsync } from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import * as MediaLibrary from "expo-media-library";
import * as Sharing from "expo-sharing";
import type { ProducedFile, ProducedImage } from "@/lib/agent/types";
import { kv } from "~/lib/kv";
import { tr, useLangStore } from "~/lib/i18n";
import { cacheFile } from "~/lib/media";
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

/** Save a generated image to the gallery (asks only for "add photos" access). */
export async function saveImage(img: ProducedImage) {
  try {
    const perm = await MediaLibrary.requestPermissionsAsync(true);
    if (!perm.granted) return toast(t("downloadFailed"));
    let uri = img.url;
    if (uri.startsWith("data:")) {
      const m = /^data:([^;,]+);base64,(.*)$/s.exec(uri);
      if (!m) throw new Error("bad");
      uri = cacheFile(`${img.id}.${m[1].split("/")[1] ?? "png"}`, m[2]);
    } else if (uri.startsWith("https://")) {
      const dest = new File(dlDir(), `${img.id}.${img.mime.split("/")[1] ?? "webp"}`);
      if (dest.exists) dest.delete();
      uri = (await File.downloadFileAsync(uri, dest)).uri;
    }
    await MediaLibrary.saveToLibraryAsync(uri);
    haptic.success();
    toast(t("savedToGallery"));
  } catch {
    toast(t("downloadFailed"));
  }
}

export async function shareImage(img: ProducedImage) {
  try {
    let uri = img.url;
    if (uri.startsWith("data:")) {
      const m = /^data:([^;,]+);base64,(.*)$/s.exec(uri);
      if (m) uri = cacheFile(`${img.id}.${m[1].split("/")[1] ?? "png"}`, m[2]);
    } else if (uri.startsWith("https://")) {
      const dest = new File(dlDir(), `${img.id}.${img.mime.split("/")[1] ?? "webp"}`);
      if (dest.exists) dest.delete();
      uri = (await File.downloadFileAsync(uri, dest)).uri;
    }
    await Sharing.shareAsync(uri, { mimeType: img.mime });
  } catch {
    toast(t("downloadFailed"));
  }
}
