// Same drawings as the website's icons (src/components/icons.tsx), for react-native-svg.
import type React from "react";
import Svg, { Circle, Path, Rect } from "react-native-svg";

export type IconName =
  | "agents"
  | "chat"
  | "tasks"
  | "settings"
  | "plus"
  | "minus"
  | "wave"
  | "compose"
  | "moon"
  | "send"
  | "check"
  | "edit"
  | "close"
  | "clock"
  | "chevron-right"
  | "chevron-left"
  | "info"
  | "trash"
  | "eye"
  | "eye-off"
  | "refresh"
  | "file"
  | "menu"
  | "stop"
  | "paperclip"
  | "copy"
  | "thumb-up"
  | "thumb-down"
  | "arrow-down"
  | "globe"
  | "image"
  | "mail"
  | "alert"
  | "chevron-down"
  | "download"
  | "sparkle"
  | "video"
  | "mic"
  | "code"
  | "brain"
  | "list"
  | "link"
  | "book"
  | "search"
  | "folder"
  | "pin"
  | "more"
  | "sidebar"
  | "share"
  | "volume"
  | "camera"
  | "graduation"
  | "heart"
  | "sun"
  | "pen"
  | "key"
  | "wifi-off"
  | "branch"
  | "brush"
  | "expand";

const PATHS: Record<IconName, (c: string) => React.ReactNode> = {
  agents: (c) => (
    <>
      <Circle cx="9" cy="8" r="3.2" />
      <Path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" />
      <Circle cx="17" cy="9" r="2.6" />
      <Path d="M15.5 14.6c2.3.3 4.1 1.9 4.7 4.4" />
    </>
  ),
  chat: (c) => (
    <>
      <Path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z" />
      <Circle cx="8.5" cy="11.5" r="0.4" fill={c} />
      <Circle cx="12.5" cy="11.5" r="0.4" fill={c} />
      <Circle cx="16.5" cy="11.5" r="0.4" fill={c} />
    </>
  ),
  tasks: (c) => (
    <>
      <Path d="M10 6h10M10 12h10M10 18h10" />
      <Path d="M3.5 6l1.2 1.2L7 4.9" />
      <Path d="M3.5 12l1.2 1.2L7 10.9" />
      <Path d="M3.5 18l1.2 1.2L7 16.9" />
    </>
  ),
  settings: (c) => (
    <>
      <Circle cx="12" cy="12" r="3.2" />
      <Path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.24.6.86 1 1.55 1H21a2 2 0 1 1 0 4h-.09c-.69 0-1.31.4-1.51 1Z" />
    </>
  ),
  plus: (c) => <Path d="M12 5v14M5 12h14" />,
  minus: (c) => <Path d="M5 12h14" />,
  wave: (c) => <Path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />,
  compose: (c) => (
    <>
      <Path d="M11 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V13" />
      <Path d="M17.6 3.4a2 2 0 0 1 2.9 2.9L12.3 14.5 8.5 15.5l1-3.8z" />
    </>
  ),
  moon: (c) => <Path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  send: (c) => <Path d="M21 3 10.5 13.5M21 3l-7 18-3.5-7.5L3 10l18-7Z" />,
  check: (c) => <Path d="M4.5 12.5l5 5 10-11" />,
  edit: (c) => (
    <>
      <Path d="M17 3.5a2.1 2.1 0 0 1 3 3L8.5 18l-4 1 1-4L17 3.5Z" />
    </>
  ),
  close: (c) => <Path d="M6 6l12 12M18 6L6 18" />,
  clock: (c) => (
    <>
      <Circle cx="12" cy="12" r="8.5" />
      <Path d="M12 7.5V12l3 2" />
    </>
  ),
  "chevron-right": (c) => <Path d="M9 5.5l7 6.5-7 6.5" />,
  "chevron-left": (c) => <Path d="M15 5.5l-7 6.5 7 6.5" />,
  info: (c) => (
    <>
      <Circle cx="12" cy="12" r="8.5" />
      <Path d="M12 11v5" />
      <Circle cx="12" cy="7.8" r="0.4" fill={c} />
    </>
  ),
  trash: (c) => (
    <>
      <Path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" />
      <Path d="M10 11v6M14 11v6" />
    </>
  ),
  eye: (c) => (
    <>
      <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <Circle cx="12" cy="12" r="3" />
    </>
  ),
  "eye-off": (c) => (
    <>
      <Path d="M4 4l16 16" />
      <Path d="M9.9 5.7A9.4 9.4 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17.6 17.6 0 0 1-2.7 3.6" />
      <Path d="M6.2 6.9A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5c1.1 0 2.2-.2 3.2-.6" />
      <Path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </>
  ),
  refresh: (c) => (
    <>
      <Path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <Path d="M21 3v6h-6" />
    </>
  ),
  file: (c) => (
    <>
      <Path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5L13.5 3Z" />
      <Path d="M13.5 3v5.5H19" />
      <Path d="M9 13.5h6M9 17h4" />
    </>
  ),
  menu: (c) => (
    <>
      <Path d="M4 7h16" />
      <Path d="M4 12h16" />
      <Path d="M4 17h9" />
    </>
  ),
  stop: (c) => <Rect x="6" y="6" width="12" height="12" rx="1.5" fill={c} stroke="none" />,
  paperclip: (c) => (
    <>
      <Path d="M20.5 11.5 12.7 19.3a5 5 0 0 1-7.1-7.1l8.5-8.4a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.4a1.7 1.7 0 0 1-2.4-2.4l7.8-7.7" />
    </>
  ),
  copy: (c) => (
    <>
      <Rect x="8.5" y="8.5" width="12" height="12" rx="2" />
      <Path d="M15.5 5.5v-1a2 2 0 0 0-2-2h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1" />
    </>
  ),
  "thumb-up": (c) => (
    <>
      <Path d="M7 21v-8a2 2 0 0 1 2-2h1.5l1.2-4.2a1.5 1.5 0 0 1 2.9.8L14 11h5.5a2 2 0 0 1 2 2.4l-1.3 6.1a2 2 0 0 1-2 1.5H9a2 2 0 0 1-2-2Z" />
      <Path d="M7 11v10" />
    </>
  ),
  "thumb-down": (c) => (
    <>
      <Path d="M17 3v8a2 2 0 0 1-2 2h-1.5l-1.2 4.2a1.5 1.5 0 0 1-2.9-.8L10 13H4.5a2 2 0 0 1-2-2.4l1.3-6.1a2 2 0 0 1 2-1.5H15a2 2 0 0 1 2 2Z" />
      <Path d="M17 13V3" />
    </>
  ),
  "arrow-down": (c) => (
    <>
      <Path d="M12 4v16" />
      <Path d="M6 14.5l6 6 6-6" />
    </>
  ),
  globe: (c) => (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3Z" />
    </>
  ),
  image: (c) => (
    <>
      <Rect x="3" y="4" width="18" height="16" rx="2.5" />
      <Circle cx="9" cy="10" r="1.8" />
      <Path d="m3.5 17.5 5-5 4 4 3-3 5 5" />
    </>
  ),
  mail: (c) => (
    <>
      <Rect x="3" y="5" width="18" height="14" rx="2.5" />
      <Path d="m4 7 8 6 8-6" />
    </>
  ),
  alert: (c) => (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 7.5v5.5M12 16.5v.01" />
    </>
  ),
  "chevron-down": (c) => <Path d="m6 9 6 6 6-6" />,
  download: (c) => (
    <>
      <Path d="M12 4v11M7 10.5l5 5 5-5" />
      <Path d="M5 19.5h14" />
    </>
  ),
  sparkle: (c) => <Path d="M12 3.5 13.9 9.1 19.5 11 13.9 12.9 12 18.5 10.1 12.9 4.5 11l5.6-1.9L12 3.5ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" />,
  video: (c) => (
    <>
      <Rect x="3" y="6" width="13" height="12" rx="2.5" />
      <Path d="m16 10.5 5-3v9l-5-3" />
    </>
  ),
  mic: (c) => (
    <>
      <Rect x="9" y="3" width="6" height="11" rx="3" />
      <Path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </>
  ),
  code: (c) => <Path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5" />,
  brain: (c) => (
    <>
      <Path d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-2 5.2A3 3 0 0 0 6 18a3 3 0 0 0 6 .5v-14a3 3 0 0 0-3 0Z" />
      <Path d="M15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 2 5.2A3 3 0 0 1 18 18a3 3 0 0 1-6 .5" />
    </>
  ),
  list: (c) => <Path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  link: (c) => (
    <>
      <Path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <Path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  book: (c) => (
    <>
      <Path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z" />
      <Path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5" />
    </>
  ),
  search: (c) => (
    <>
      <Circle cx="11" cy="11" r="6.5" />
      <Path d="m20 20-4.2-4.2" />
    </>
  ),
  folder: (c) => <Path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-10Z" />,
  pin: (c) => <Path d="M9 4h6l-1 6 3 3H7l3-3-1-6ZM12 13v7" />,
  more: (c) => (
    <>
      <Circle cx="6" cy="12" r="1.3" />
      <Circle cx="12" cy="12" r="1.3" />
      <Circle cx="18" cy="12" r="1.3" />
    </>
  ),
  sidebar: (c) => (
    <>
      <Rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <Path d="M9.5 4.5v15" />
    </>
  ),
  share: (c) => (
    <>
      <Path d="M12 15V4M8 8l4-4 4 4" />
      <Path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12" />
    </>
  ),
  volume: (c) => (
    <>
      <Path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <Path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </>
  ),
  camera: (c) => (
    <>
      <Path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" />
      <Circle cx="12" cy="12.5" r="3.5" />
    </>
  ),
  graduation: (c) => (
    <>
      <Path d="m2.5 9.5 9.5-5 9.5 5-9.5 5z" />
      <Path d="M6.5 11.5V16c1.5 1.5 3.5 2.5 5.5 2.5s4-1 5.5-2.5v-4.5M21.5 9.5v5" />
    </>
  ),
  heart: (c) => <Path d="M12 20s-7.5-4.5-7.5-10A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7.5 3c0 5.5-7.5 10-7.5 10Z" />,
  sun: (c) => (
    <>
      <Circle cx="12" cy="12" r="4" />
      <Path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  pen: (c) => <Path d="M4 20l1-4.5L15.5 5a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.5 19 4 20ZM13.5 7l3.5 3.5" />,
  key: (c) => (
    <>
      <Circle cx="8" cy="15" r="4" />
      <Path d="m11 12 8.5-8.5M16 7l2.5 2.5M14 9l2 2" />
    </>
  ),
  "wifi-off": (c) => <Path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.8M19 13a10 10 0 0 0-3-2M2 9.5a15 15 0 0 1 5.5-3.3M22 9.5A15 15 0 0 0 11 5.6M12 20h.01" />,
  branch: (c) => (
    <>
      <Circle cx="6" cy="6" r="2" />
      <Circle cx="6" cy="18" r="2" />
      <Circle cx="18" cy="8" r="2" />
      <Path d="M6 8v8M18 10c0 4-6 3-11 7" />
    </>
  ),
  brush: (c) => <Path d="M18.5 3.5 10 12M9 13c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-2 3 3 1 7 .5 7.5-3 .2-1.5-.5-3-2-3.5Z" />,
  expand: (c) => <Path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
};


export function Icon({ name, size = 20, color, strokeWidth = 1.8 }: { name: IconName; size?: number; color: string; strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name](color)}
    </Svg>
  );
}
