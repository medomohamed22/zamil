import type { Metadata } from "next";
import { BetaSignIn } from "@/components/BetaSignIn";
import { Landing } from "@/components/Landing";
import { isBeta } from "@/lib/edition";

export const metadata: Metadata = isBeta() ? { title: "زميل — تسجيل الدخول" } : {
  title: "زميل — مساعدك الذكي على Pi",
  description: "زميل مساعد ذكي لرواد Pi: يكتب ويبحث في الويب ويرسم الصور ويصنع ملفات PDF وWord وExcel وPowerPoint ويعرضها، ويشتغل على Gmail وتقويمك، ويتذكر ما يهمك — بالعربي والإنجليزي. سجّل بحساب Pi.",
  alternates: { languages: { en: "/" } },
};

export default function ArabicLandingPage() {
  if (isBeta()) return <div className="h-dvh"><BetaSignIn lang="ar" /></div>;
  return <Landing lang="ar" />;
}
