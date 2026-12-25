/**
 * Split a reply into pieces that can be drawn on their own: at blank lines, never inside a code or
 * maths block. While a reply is written only its last piece changes; the ones before stay as they are.
 */
export function chunks(text: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let inside: "" | "code" | "math" = "";
  const push = () => {
    if (cur.length) out.push(cur.join("\n"));
    cur = [];
  };
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (inside === "code") {
      cur.push(line);
      if (/^\s*```\s*$/.test(line)) inside = "";
      continue;
    }
    if (inside === "math") {
      cur.push(line);
      if (/\$\$\s*$/.test(line)) inside = "";
      continue;
    }
    if (line.trim() === "") {
      push();
      continue;
    }
    cur.push(line);
    if (/^\s*```\w*\s*$/.test(line)) inside = "code";
    else if (/^\s*\$\$/.test(line) && !/\$\$\s*$/.test(line.replace(/^\s*\$\$/, ""))) inside = "math";
  }
  push();
  return out;
}
