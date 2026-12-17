/**
 * Parses a JSON document that is still streaming in, returning the most
 * complete value it can (or undefined). An unterminated string value is kept
 * so text appears as it streams; anything else incomplete (a half-written key,
 * a dangling comma) is dropped back to the last complete value.
 */
export function parsePartialJson(text: string): unknown {
  type Frame = { close: "}" | "]"; expectKey: boolean };
  const stack: Frame[] = [];
  let inString = false;
  let stringIsKey = false;
  let escaped = false;
  let safe: { pos: number; closers: string } | null = null;

  const closers = () =>
    stack
      .map((f) => f.close)
      .reverse()
      .join("");

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') {
        inString = false;
        if (!stringIsKey) safe = { pos: i + 1, closers: closers() };
      }
      continue;
    }
    const top = stack[stack.length - 1];
    switch (ch) {
      case '"':
        inString = true;
        stringIsKey = top?.close === "}" && top.expectKey;
        break;
      case "{":
      case "[":
        stack.push({ close: ch === "{" ? "}" : "]", expectKey: ch === "{" });
        safe = { pos: i + 1, closers: closers() };
        break;
      case "}":
      case "]":
        stack.pop();
        safe = { pos: i + 1, closers: closers() };
        break;
      case ":":
        if (top) top.expectKey = false;
        break;
      case ",":
        if (top?.close === "}") top.expectKey = true;
        break;
    }
  }

  const attempt = (candidate: string) => {
    try {
      return { value: JSON.parse(candidate) as unknown };
    } catch {
      return null;
    }
  };

  if (stack.length === 0 && !inString) {
    const whole = attempt(text);
    if (whole) return whole.value;
  }

  if (inString && !stringIsKey) {
    // Drop a dangling escape (or a partial \u sequence) before closing the string.
    const body = text.replace(/\\u[0-9a-fA-F]{0,3}$|\\$/, "");
    const closed = attempt(`${body}"${closers()}`);
    if (closed) return closed.value;
  }

  if (safe) {
    const trimmed = text.slice(0, safe.pos).replace(/,\s*$/, "");
    const fallback = attempt(trimmed + safe.closers);
    if (fallback) return fallback.value;
  }
  return undefined;
}
