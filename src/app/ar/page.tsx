import type { Metadata } from "next";
import { Landing } from "@/components/Landing";

export const metadata: Metadata = {
  title: "زميل — مساعدك الذكي على Pi",
  description: "زميل مساعد ذكي لرواد Pi: يكتب ويبحث في الويب ويرسم الصور ويصنع ملفات PDF وWord وExcel وPowerPoint ويعرضها، ويشتغل على Gmail وتقويمك، ويتذكر ما يهمك — بالعربي والإنجليزي. سجّل بحساب Pi.",
  alternates: { languages: { en: "/" } },
};

export default function ArabicLandingPage() {
  return <Landing lang="ar" />;
}
