/** The visible text of a PDF, one line per visual line, with runs of spaces collapsed. */
export async function pdfText(buf: Buffer): Promise<string> {
  return (await pdfPages(buf)).join("\n") + "\n";
}

/** The same, one entry per page. */
export async function pdfPages(buf: Buffer): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    let out = "";
    for (const item of content.items) {
      if (!("str" in item)) continue;
      out += item.str + (item.hasEOL ? "\n" : "");
    }
    pages.push(out.replace(/[ \t]+/g, " "));
  }
  await task.destroy();
  return pages;
}
