/** Id of a live page Zamil built (its code is kept on the server for 30 days), or null for any other file. */
export function miniAppId(file: { mime: string; spec?: string }): string | null {
  return file.mime === "text/html" ? (/"edit_mini_app".*?"id":"(app_[0-9a-f]+)"/.exec(file.spec ?? "")?.[1] ?? null) : null;
}
