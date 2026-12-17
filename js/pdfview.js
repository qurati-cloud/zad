// Shows a PDF's pages inside the app (works on phones too, and offline once cached)
let lib;
async function pdfjs() {
  if (!lib) {
    lib = await import('../vendor/pdfjs/pdf.mjs?v=202612171218');
    lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.mjs', import.meta.url).href;
  }
  return lib;
}

export async function renderPdf(blob, container) {
  const pdf = await (await pdfjs()).getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    cMapUrl: new URL('../vendor/pdfjs/cmaps/', import.meta.url).href, cMapPacked: true,
    standardFontDataUrl: new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href,
    disableFontFace: true, useSystemFonts: false,
  }).promise;
  container.innerHTML = '';
  const width = Math.min(container.clientWidth || 800, 900);
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const v1 = page.getViewport({ scale: 1 });
    const scale = (width / v1.width) * (window.devicePixelRatio || 1);
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = vp.width; c.height = vp.height; c.className = 'pdf-page';
    c.style.width = width + 'px';
    container.appendChild(c);
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  }
  return pdf.numPages;
}
