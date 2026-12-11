function pagePropertyLines(content: string): Array<{ start: number; end: number; body: string; ending: string }> {
  const lines: Array<{ start: number; end: number; body: string; ending: string }> = [];
  let offset = 0;
  while (offset < content.length) {
    const newline = content.indexOf("\n", offset);
    const end = newline < 0 ? content.length : newline + 1;
    const raw = content.slice(offset, end);
    const ending = raw.endsWith("\r\n") ? "\r\n" : raw.endsWith("\n") ? "\n" : "";
    lines.push({ start: offset, end, body: ending ? raw.slice(0, -ending.length) : raw, ending });
    offset = end;
  }
  return lines;
}

function isPagePropertyLine(line: string): boolean {
  return /^\uFEFF?[ \t]*[\w-]+::/.test(line);
}

export function readTitleProperty(content: string): string {
  for (const line of pagePropertyLines(content)) {
    if (!line.body.trim()) break;
    const match = line.body.match(/^\uFEFF?[ \t]*title::[ \t]*(.*)$/i);
    if (match) return match[1].trim();
    if (!isPagePropertyLine(line.body)) break;
  }
  return "";
}

export function writeTitleProperty(content: string, value: string): string {
  const title = value.trim();
  if (!title) return content;

  const lines = pagePropertyLines(content);
  let titleLine: (typeof lines)[number] | undefined;
  let endOfProperties = 0;
  for (const line of lines) {
    if (!line.body.trim()) break;
    if (/^\uFEFF?[ \t]*title::/i.test(line.body)) {
      titleLine = line;
      break;
    }
    if (!isPagePropertyLine(line.body)) break;
    endOfProperties = line.end;
  }

  if (titleLine) {
    const bom = titleLine.body.startsWith("\uFEFF") ? "\uFEFF" : "";
    return content.slice(0, titleLine.start) + `${bom}title:: ${title}${titleLine.ending}` + content.slice(titleLine.end);
  }

  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const bom = content.startsWith("\uFEFF") ? "\uFEFF" : "";
  if (endOfProperties > 0) {
    return content.slice(0, endOfProperties) + `title:: ${title}${newline}` + content.slice(endOfProperties);
  }
  return bom + `title:: ${title}${newline}` + content.slice(bom.length);
}

export function pageNameFromFilename(filename: string): string {
  return filename.replace(/\.md$/i, "").replace(/___/g, "/").replace(/%2f/gi, "/");
}
