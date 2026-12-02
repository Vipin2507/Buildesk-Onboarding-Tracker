/**
 * Automation templates use WhatsApp-style markers:
 *   *bold*   _italic_
 * WhatsApp (WAHA) sends them as-is; email converts to HTML for n8n.
 */

export function wrapAutomationTemplateMarker(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  marker: "*" | "_",
): { value: string; selectionStart: number; selectionEnd: number } {
  const start = Math.max(0, Math.min(selectionStart, text.length));
  const end = Math.max(start, Math.min(selectionEnd, text.length));
  const selected = text.slice(start, end) || "text";
  const wrapped = `${marker}${selected}${marker}`;
  const value = text.slice(0, start) + wrapped + text.slice(end);
  const innerStart = start + marker.length;
  return {
    value,
    selectionStart: innerStart,
    selectionEnd: innerStart + selected.length,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** *bold* and _italic_ on one already-escaped line. */
function formatInline(line: string): string {
  return escapeHtml(line)
    .replace(/\*([^*\n]+)\*/g, "<strong>$1</strong>")
    .replace(/_([^_\n]+)_/g, "<em>$1</em>");
}

/**
 * Email body for n8n. WhatsApp markers become HTML, and bullet lines become a list.
 * The string n8n already sends (`message` / `messageBody`) must be this HTML,
 * otherwise the mailbox shows *bold* and _italic_ literally.
 */
export function automationMessageToEmailHtml(body: string): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let list: string[] = [];
  const flushList = () => {
    if (list.length === 0) return;
    blocks.push(
      `<ul style="margin:0 0 14px;padding-left:1.25em;">${list.join("")}</ul>`,
    );
    list = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushList();
      continue;
    }
    const bullet = /^(?:•|–|-)\s+(.+)$/.exec(line);
    if (bullet) {
      list.push(`<li style="margin:0 0 4px;">${formatInline(bullet[1] ?? "")}</li>`);
      continue;
    }
    flushList();
    blocks.push(`<p style="margin:0 0 12px;">${formatInline(line)}</p>`);
  }
  flushList();
  return `<div style="font-family:Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1f2937;">${blocks.join("\n")}</div>`;
}

export const AUTOMATION_FORMAT_HINT =
  "Use *bold* and _italic_ in templates. WhatsApp shows them formatted; email sends HTML with the same styling.";
