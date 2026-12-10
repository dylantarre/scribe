// Only a complete JSON item can be recovered after the provider hits its
// output ceiling. Every recovered item still passes the normal source checks.
export function readTranscriptPatchResponse(raw: string, truncated: boolean): unknown {
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  try {
    return JSON.parse(text);
  } catch (error) {
    if (!truncated || !text.startsWith("{")) throw error;
    const stack: string[] = [];
    let string = false,
      escaped = false,
      lastItem = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (string) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') string = false;
        continue;
      }
      if (c === '"') {
        string = true;
        continue;
      }
      if (c === "[" || c === "{") {
        stack.push(c);
        continue;
      }
      if (c !== "]" && c !== "}") continue;
      if (stack.pop() !== (c === "]" ? "[" : "{")) throw error;
      if (c === "}" && stack.length === 2 && stack[0] === "{" && stack[1] === "[") lastItem = i + 1;
    }
    if (!lastItem) throw error;
    return JSON.parse(text.slice(0, lastItem) + "]}");
  }
}
