// Builds the PDF in the browser from what is on screen. Each block is captured as an image
// and placed whole, so charts and tables are never cut across pages.
export async function downloadReport() {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const root = document.querySelector('main');
  root.classList.add('exporting'); // fixed desktop width, so phones produce the same report
  try {
    await new Promise(done => setTimeout(done, 2500)); // let charts resize and finish animating
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const margin = 10, gap = 4;
    const width = pdf.internal.pageSize.getWidth() - 2 * margin;
    const bottom = pdf.internal.pageSize.getHeight() - margin;
    let y = margin;
    for (const block of root.querySelectorAll('header, .report-meta, .kpis, .findings, .panel')) {
      const canvas = await html2canvas(block, { scale: 1.5, backgroundColor: '#f3f6f4', windowWidth: 1200 });
      let w = width, h = (canvas.height * width) / canvas.width;
      const max = bottom - margin;
      if (h > max) { w *= max / h; h = max; }
      if (y + h > bottom) { pdf.addPage(); y = margin; }
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', margin, y, w, h);
      y += h + gap;
    }
    const pages = pdf.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      pdf.setPage(i).setFontSize(8).text(`Page ${i} of ${pages}`, width + margin, bottom + 6, { align: 'right' });
    }
    pdf.save(`sales-report-${new Date().toLocaleDateString('en-CA')}.pdf`);
  } finally {
    root.classList.remove('exporting');
  }
}
