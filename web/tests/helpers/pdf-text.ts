/** The visible text of a PDF, one line per visual line, with runs of spaces collapsed. */
export async function pdfText(buf: Buffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  let out = "";
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    for (const item of content.items) {
      if (!("str" in item)) continue;
      out += item.str + (item.hasEOL ? "\n" : "");
    }
    out += "\n";
  }
  await task.destroy();
  return out.replace(/[ \t]+/g, " ");
}
