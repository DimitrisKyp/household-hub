// Reads JSON that is still arriving: a structured model answer streams in as text, and halfway
// through it isn't valid JSON yet ({"summary":"Spending was hi). This closes whatever is open at
// the last point where the text so far makes sense ({"summary":"Spending was hi"}), so the page
// can show the answer as it's written. Pure; safe on the server and in the browser.

type Frame = { close: "}" | "]"; expectKey: boolean };

const PRIMITIVE = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/;

/**
 * The value `text` holds so far, with unfinished parts left out: a half-written string value is
 * kept as far as it goes; a half-written key, number or literal is dropped. undefined if there is
 * nothing usable yet (or it isn't JSON at all).
 */
export function parsePartialJson(text: string): unknown {
  const stack: Frame[] = [];
  // The longest prefix known to be valid once closed: where it ends, a suffix to add (a closing
  // quote when it stops inside a string), and the brackets that were open there.
  let safe: { end: number; suffix: string; closers: string } | null = null;
  const mark = (end: number, suffix = "") => {
    safe = {
      end,
      suffix,
      closers: stack
        .map(frame => frame.close)
        .reverse()
        .join(""),
    };
  };

  let inString = false;
  let stringIsKey = false;
  let escaped = false;
  let unicodeLeft = 0; // hex digits still to come in a \uXXXX escape

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (unicodeLeft > 0) unicodeLeft -= 1;
      else if (escaped) {
        escaped = false;
        if (ch === "u") unicodeLeft = 4;
      } else if (ch === "\\") escaped = true;
      else if (ch === '"') {
        inString = false;
        if (!stringIsKey) mark(i + 1);
        continue;
      }
      // Inside a value, any point that isn't mid-escape can be cut and closed with a quote.
      if (!stringIsKey && !escaped && unicodeLeft === 0) mark(i + 1, '"');
      continue;
    }

    const top = stack.at(-1);
    switch (ch) {
      case "{":
        stack.push({ close: "}", expectKey: true });
        mark(i + 1);
        break;
      case "[":
        stack.push({ close: "]", expectKey: false });
        mark(i + 1);
        break;
      case "}":
      case "]":
        stack.pop();
        mark(i + 1);
        break;
      case '"':
        inString = true;
        stringIsKey = top?.close === "}" && top.expectKey;
        break;
      case ":":
        if (top) top.expectKey = false;
        break;
      case ",":
        if (top?.close === "}") top.expectKey = true;
        break;
      case " ":
      case "\n":
      case "\r":
      case "\t":
        break;
      default: {
        // A number or literal: only usable once something follows it (12 might become 123).
        const token = PRIMITIVE.exec(text.slice(i))?.[0];
        if (!token || i + token.length >= text.length) return finish();
        i += token.length - 1;
        mark(i + 1);
      }
    }
  }
  return finish();

  function finish() {
    const point = safe as { end: number; suffix: string; closers: string } | null;
    if (!point) return undefined;
    try {
      return JSON.parse(text.slice(0, point.end) + point.suffix + point.closers);
    } catch {
      return undefined;
    }
  }
}
