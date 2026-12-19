/**
 * Turns Composio action slugs into short words for the step list:
 * "GOOGLECALENDAR_CREATE_EVENT" → "Google Calendar · Add event" /
 * "تقويم جوجل · إضافة حدث". Unknown slugs fall back to the app name.
 */
import type { UILang } from "@/lib/i18n";

const APPS: Record<string, { en: string; ar: string }> = {
  GMAIL: { en: "Gmail", ar: "Gmail" },
  GOOGLECALENDAR: { en: "Google Calendar", ar: "تقويم جوجل" },
  GOOGLEDRIVE: { en: "Google Drive", ar: "جوجل درايف" },
  GOOGLESHEETS: { en: "Google Sheets", ar: "جوجل شيتس" },
  GOOGLEDOCS: { en: "Google Docs", ar: "مستندات جوجل" },
  NOTION: { en: "Notion", ar: "Notion" },
  GITHUB: { en: "GitHub", ar: "GitHub" },
  SLACK: { en: "Slack", ar: "Slack" },
  OUTLOOK: { en: "Outlook", ar: "Outlook" },
  GOOGLETASKS: { en: "Google Tasks", ar: "مهام جوجل" },
  TODOIST: { en: "Todoist", ar: "Todoist" },
  YOUTUBE: { en: "YouTube", ar: "يوتيوب" },
  LINKEDIN: { en: "LinkedIn", ar: "LinkedIn" },
  ZOOM: { en: "Zoom", ar: "Zoom" },
};

const VERBS: Record<string, { en: string; ar: string }> = {
  SEND: { en: "Send", ar: "إرسال" },
  REPLY: { en: "Reply to", ar: "الرد على" },
  FETCH: { en: "Read", ar: "قراءة" },
  GET: { en: "Read", ar: "قراءة" },
  LIST: { en: "List", ar: "عرض" },
  FIND: { en: "Find", ar: "بحث عن" },
  SEARCH: { en: "Search", ar: "بحث في" },
  CREATE: { en: "Add", ar: "إضافة" },
  ADD: { en: "Add", ar: "إضافة" },
  INSERT: { en: "Add", ar: "إضافة" },
  UPDATE: { en: "Update", ar: "تعديل" },
  PATCH: { en: "Update", ar: "تعديل" },
  EDIT: { en: "Edit", ar: "تعديل" },
  DELETE: { en: "Delete", ar: "حذف" },
  REMOVE: { en: "Remove", ar: "حذف" },
  MOVE: { en: "Move", ar: "نقل" },
  UPLOAD: { en: "Upload", ar: "رفع" },
  DOWNLOAD: { en: "Download", ar: "تنزيل" },
  CLOSE: { en: "Complete", ar: "إنهاء" },
  COMPLETE: { en: "Complete", ar: "إنهاء" },
  SCHEDULE: { en: "Schedule", ar: "جدولة" },
  SHARE: { en: "Share", ar: "مشاركة" },
};

const OBJECTS: Record<string, { en: string; ar: string }> = {
  EMAIL: { en: "email", ar: "إيميل" },
  EMAILS: { en: "emails", ar: "الإيميلات" },
  MESSAGE: { en: "message", ar: "رسالة" },
  MESSAGES: { en: "messages", ar: "الرسائل" },
  DRAFT: { en: "draft", ar: "مسودة" },
  THREAD: { en: "conversation", ar: "محادثة" },
  EVENT: { en: "event", ar: "حدث" },
  EVENTS: { en: "events", ar: "الأحداث" },
  CALENDAR: { en: "calendar", ar: "التقويم" },
  FILE: { en: "file", ar: "ملف" },
  FILES: { en: "files", ar: "الملفات" },
  FOLDER: { en: "folder", ar: "مجلد" },
  PAGE: { en: "page", ar: "صفحة" },
  DOCUMENT: { en: "document", ar: "مستند" },
  SPREADSHEET: { en: "sheet", ar: "جدول" },
  ROW: { en: "row", ar: "صف" },
  ISSUE: { en: "issue", ar: "مشكلة" },
  CHANNEL: { en: "channel", ar: "قناة" },
  LABEL: { en: "label", ar: "تصنيف" },
  CONTACTS: { en: "contacts", ar: "جهات الاتصال" },
  TASK: { en: "task", ar: "مهمة" },
  TASKS: { en: "tasks", ar: "المهام" },
  TASKLIST: { en: "task list", ar: "قائمة مهام" },
  PROJECT: { en: "project", ar: "مشروع" },
  VIDEO: { en: "video", ar: "فيديو" },
  VIDEOS: { en: "videos", ar: "فيديوهات" },
  CAPTION: { en: "captions", ar: "الترجمة" },
  CAPTIONS: { en: "captions", ar: "الترجمة" },
  PLAYLIST: { en: "playlist", ar: "قائمة تشغيل" },
  POST: { en: "post", ar: "منشور" },
  POSTS: { en: "posts", ar: "المنشورات" },
  COMMENT: { en: "comment", ar: "تعليق" },
  MEETING: { en: "meeting", ar: "اجتماع" },
  MEETINGS: { en: "meetings", ar: "الاجتماعات" },
  PROFILE: { en: "profile", ar: "الملف الشخصي" },
};

export function appActionLabel(slug: string, lang: UILang): string {
  const parts = slug.toUpperCase().split("_").filter(Boolean);
  const app = APPS[parts[0]];
  const appName = app ? app[lang] : parts[0] ? parts[0].charAt(0) + parts[0].slice(1).toLowerCase() : "";
  const verb = parts.slice(1).map((p) => VERBS[p]).find(Boolean);
  const obj = [...parts.slice(1)].reverse().map((p) => OBJECTS[p]).find(Boolean);
  if (!verb && !obj) return appName;
  const action = [verb?.[lang], obj?.[lang]].filter(Boolean).join(" ");
  return appName ? `${appName} · ${action}` : action;
}
