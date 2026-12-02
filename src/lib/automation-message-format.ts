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
 * A single line break stays on the next line. A blank line is the only extra gap.
 * The string n8n already sends (`message` / `messageBody`) must be this HTML,
 * otherwise the mailbox shows *bold* and _italic_ literally.
 */
export function automationMessageToEmailHtml(body: string): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let list: string[] = [];
  let text: string[] = [];
  const flushText = () => {
    if (text.length === 0) return;
    blocks.push(`<div style="margin:0;line-height:1.4;">${text.join("<br>\n")}</div>`);
    text = [];
  };
  const flushList = () => {
    if (list.length === 0) return;
    blocks.push(
      `<ul style="margin:2px 0;padding:0 0 0 1.15em;">${list.join("")}</ul>`,
    );
    list = [];
  };
  let pendingGap = false;
  const openGap = () => {
    if (blocks.length === 0 && text.length === 0 && list.length === 0) return;
    pendingGap = true;
  };
  const takeGap = () => {
    if (!pendingGap) return;
    pendingGap = false;
    blocks.push('<div style="height:8px;line-height:8px;font-size:0;">&nbsp;</div>');
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushText();
      flushList();
      openGap();
      continue;
    }
    const bullet = /^(?:•|–|-)\s+(.+)$/.exec(line);
    if (bullet) {
      flushText();
      if (list.length === 0) takeGap();
      list.push(
        `<li style="margin:0;padding:0;line-height:1.35;">${formatInline(bullet[1] ?? "")}</li>`,
      );
      continue;
    }
    flushList();
    if (text.length === 0) takeGap();
    text.push(formatInline(line));
  }
  flushList();
  flushText();
  return `<div style="font-family:Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.4;color:#1f2937;">${blocks.join("\n")}</div>`;
}

export const AUTOMATION_FORMAT_HINT =
  "Use *bold* and _italic_ in templates. WhatsApp shows them formatted; email sends HTML with the same styling.";
