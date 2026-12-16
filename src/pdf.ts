import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export async function extractFileText(file: File): Promise<string> {
  if (file.size > 30 * 1024 * 1024) throw new Error('文件过大（超过 30 MB），请上传精简后的论文或直接粘贴相关正文。')

  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  if (!isPdf) {
    const text = await file.text()
    return text.trim()
  }

  const document = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
  try {
    const pages: string[] = []
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber)
      const content = await page.getTextContent()
      let text = ''
      for (const item of content.items) {
        if (!('str' in item)) continue
        text += item.str
        if (item.hasEOL) text += '\n'
      }
      pages.push(`--- Page ${pageNumber} ---\n${text.trim()}`)
    }
    const extracted = pages.join('\n\n').trim()
    if (!extracted.replace(/--- Page \d+ ---/g, '').trim()) {
      throw new Error('没有从 PDF 提取到文字，可能是扫描版；请改用可复制文字的 PDF，或直接粘贴论文正文。')
    }
    return extracted
  } finally {
    await document.destroy()
  }
}
