/** How to write a Studio scene; sent only when the studio group is loaded. Matches public/studio/kit.js. */
export const STUDIO_GUIDE = `A scene is plain JavaScript (no imports, no network, no DOM):
const config = { size: "9:16", duration: 12, fps: 30, music: "upbeat", sounds: [{ at: 0.3, kind: "whoosh" }] };
function draw(k) { … } // called for every frame; draws the whole picture for time k.t
- size: "9:16" (1080×1920 Reels, default), "16:9", "1:1", "4:5" or "1200x630". duration 0 = a still design (poster, logo, post). music: calm|upbeat|corporate|epic|lofi|tech|none. sounds: whoosh|pop|ding|hit|click|rise|success.
- Same t, same picture: no Math.random (use const r = k.rand(5); r()), no state kept between frames.
Kit: k.w k.h k.cx k.cy k.min (shorter side) k.t (seconds since the start of the current shot) k.dur k.ctx (canvas 2D, for anything else)
- k.shot(from, to, () => {…}, { in, out, d }): a part of the film; inside it k.t starts at 0. in/out: fade|up|down|left|right|zoom|wipe|circle|none.
- k.p(a, b, ease) 0→1 while t goes a→b; k.mix(x1, x2, a, b, ease). ease: linear|in|out|inOut|back|elastic|bounce.
- k.bg("#0b1020" | ["#a","#b",angle] | { kind: "mesh"|"grid"|"dots"|"stars"|"rays", colors, base, color })
- k.text(str, { x, y, size, weight: 400|700|800, font: cairo|tajawal|amiri|inter|serif, color, align, maxWidth, maxLines, maxHeight, anim: none|fade|up|words|pop|type|wipe, at, d, out, bg, r, stroke, shadow, rotate, scale, alpha }) — x,y is the CENTRE of the text block; it wraps and shrinks by itself; returns { x, y, w, h }. color and bg can be a gradient array.
- k.rect(x,y,w,h,{ r, fill, stroke, lw, shadow, center, rotate, scale, alpha }) · k.circle(x,y,r,{ fill, stroke, lw, progress }) · k.line([[x,y],…],{ stroke, lw, smooth, progress }) · k.path(svgPathData, cx, cy, size, { vb: 24, stroke, fill, lw, progress })
- k.emoji("🚀", x, y, size, { rotate, scale, alpha }) · k.with({ x, y, scale, rotate, alpha, ox, oy }, () => {…}) moves a group · k.device("phone"|"browser", cx, cy, width, (x,y,w,h) => {…})
- k.image("img_…", x, y, w, h, { fit: cover|contain, r, center, zoom, shadow, alpha }): pictures of this chat by image id.
- k.count(12500, a, b, { prefix, suffix, decimals }) counting number as text · k.bars([{label,value,color}], x, y, w, h, { at }) · k.donut([{value,color}], cx, cy, r, { at }) · k.confetti(at)
- The user's clip: config.media = { clip: { file: "exact name.mp4", from: 0, to: 6, at: 2, volume: 1, loop: false } }, then k.video("clip", x, y, w, h, { r }).
- 3D: config.three = true, then k.three("name", (THREE, scene, camera) => { add meshes and lights; return (t) => { move them } }).
Changing a scene: read_scene, then edit_scene with the few lines that change; a montage: change_media with only the change. Never write it again for a change.
Craft: plan 3–6 shots of 2–4 s with one idea each; every shot has something to look at besides words (big emoji, icon path, shape, chart, device, picture) and a slow movement (k.with scale 1→1.05); use a living background (mesh, dots, rays, stars) that suits the brand; one strong palette (2–3 colours) and big text (size ≥ k.min*0.05, titles 0.09–0.15); keep words 6% from the edges and in the middle 80% on 9:16; stagger entrances with at; leave each sentence on screen long enough to read; end on the call to action or logo and set no out on the last shot so it stays on screen. Write the real words, in the user's language and dialect. Never put text over text: use the returned box or clearly different y. Position with fractions of k.w and k.h.`;
