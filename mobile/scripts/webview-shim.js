// Test builds only (see metro.config.js). Android's web view crashes in an emulator without hardware
// acceleration, even on an empty page, so here each web view is a tab of a real Chromium on the
// computer (scripts/webview-host.mjs): the same page, the same messages, shown as pictures.
import { createElement, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Image, View } from "react-native";

export const WebView = forwardRef(function WebView(props, ref) {
  const ws = useRef(null);
  const latest = useRef(props);
  const [shot, setShot] = useState(null);
  useEffect(() => {
    latest.current = props;
  });
  useEffect(() => {
    const s = (ws.current = new WebSocket("ws://localhost:3998"));
    s.onopen = () => s.send(JSON.stringify({ open: latest.current.source.uri }));
    s.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.post) latest.current.onMessage({ nativeEvent: { data: m.post } });
      if (m.shot) setShot(m.shot);
      if (m.gone) latest.current.onRenderProcessGone?.({});
    };
    return () => s.close();
  }, []);
  useImperativeHandle(ref, () => ({ injectJavaScript: (js) => ws.current?.send(JSON.stringify({ js })) }), []);
  return createElement(
    View,
    {
      style: props.style,
      onLayout: (e) => {
        const { width, height } = e.nativeEvent.layout;
        const go = () => (ws.current?.readyState === 1 ? ws.current.send(JSON.stringify({ size: [width, height] })) : setTimeout(go, 300));
        go();
      },
      onTouchEnd: (e) => ws.current?.send(JSON.stringify({ tap: [e.nativeEvent.locationX, e.nativeEvent.locationY] })),
    },
    shot ? createElement(Image, { source: { uri: shot }, style: { flex: 1 }, resizeMode: "stretch", fadeDuration: 0 }) : null,
  );
});
export default WebView;
