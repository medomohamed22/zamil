/** Id of an uploaded file (see server/uploads). */
export const isUploadId = (v: unknown): v is string => typeof v === "string" && /^up_[a-f0-9]{24}$/.test(v);
