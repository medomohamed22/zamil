import { requireOptionalNativeModule } from "expo";

interface PdfPages {
  render(uri: string, first: number, count: number, longSide: number): Promise<{ pages: number; images: string[] }>;
}
const native = requireOptionalNativeModule<PdfPages>("PdfPages");

/** Some pages of a PDF on the phone, as JPEG data URLs. */
export async function pdfPages(uri: string, first: number, count: number): Promise<{ pages: number; images: string[] }> {
  if (!native) throw new Error("not available");
  const r = await native.render(uri, first, count, 1500);
  return { pages: r.pages, images: r.images.map((x) => `data:image/jpeg;base64,${x}`) };
}
