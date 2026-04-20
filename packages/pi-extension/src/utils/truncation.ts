/**
 * Output truncation utility.
 *
 * Prevents LLM context overflow by capping tool output at:
 *   - MAX_OUTPUT_BYTES bytes (default: 50 KB)
 *   - MAX_OUTPUT_LINES lines (default: 2 000)
 *
 * Both limits are configurable via environment variables.
 * "Head" truncation preserves the beginning of the output and appends a
 * notice so the LLM knows content was trimmed.
 */

const MAX_BYTES = parseInt(process.env["MAX_OUTPUT_BYTES"] ?? "51200", 10);
const MAX_LINES = parseInt(process.env["MAX_OUTPUT_LINES"] ?? "2000", 10);

const TRUNCATION_NOTICE = (removedLines: number, removedBytes: number) =>
  `\n\n--- [TRUNCATED: ${removedLines} lines / ${removedBytes} bytes removed] ---`;

/**
 * Truncates `text` so that it does not exceed the configured byte and line
 * limits. Keeps the first bytes/lines and appends a truncation notice.
 *
 * @param text - Raw tool output string.
 * @returns Possibly truncated string.
 */
export function truncateHead(text: string): string {
  const lines = text.split("\n");
  let byteCount = 0;
  let lineIndex = 0;

  for (; lineIndex < lines.length; lineIndex++) {
    if (lineIndex >= MAX_LINES) break;
    // +1 for the newline character
    const lineBytes = Buffer.byteLength(lines[lineIndex]!) + 1;
    if (byteCount + lineBytes > MAX_BYTES) break;
    byteCount += lineBytes;
  }

  if (lineIndex < lines.length) {
    const removedLines = lines.length - lineIndex;
    const removedBytes = Buffer.byteLength(text) - byteCount;
    const head = lines.slice(0, lineIndex).join("\n");
    return head + TRUNCATION_NOTICE(removedLines, removedBytes);
  }

  return text;
}
