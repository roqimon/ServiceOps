// Logistik output: TSV copy (Excel/WhatsApp) + XLSX download dengan styling profesional & freeze panes.
// NOTA: Library XLSX dan JSZip di-load secara dinamis (lazy) agar bundle awal aplikasi ringan (<200KB)
export { copyText, copyTsv, notify, getToasts, subscribeToasts, type Toast } from './notify'
import { notify, copyText } from './notify'

let _xlsxModule: any = null
let _jszipModule: any = null

export async function getXlsx(): Promise<any> {
  if (!_xlsxModule) {
    const mod = await import('xlsx-js-style')
    _xlsxModule = mod.default || mod
  }
  return _xlsxModule
}

export async function getJsZip(): Promise<any> {
  if (!_jszipModule) {
    const mod = await import('jszip')
    _jszipModule = mod.default || mod
  }
  return _jszipModule
}

function encodeCell(r: number, c: number): string {
  let colStr = ''
  let col = c
  while (col >= 0) {
    colStr = String.fromCharCode((col % 26) + 65) + colStr
    col = Math.floor(col / 26) - 1
  }
  return `${colStr}${r + 1}`
}

/**
 * Menyimpan workbook XLSX ke browser:
 * 1. Mengaktifkan kompresi ZIP (Deflate) agar file berukuran sangat ringkas (~15-25 KB).
 * 2. Menginjeksi tag OpenXML <pane state="frozen" ySplit="1"/> sehingga Microsoft Excel secara native membekukan Baris 1.
 * 3. Menghindari File Explorer hang dengan MIME type standar Excel.
 */
export async function saveWorkbook(
  xlsxLib: any,
  wb: any,
  filename: string,
  freezeRow1 = true,
): Promise<void> {
  const safeFilename = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`
  const lib = xlsxLib || (await getXlsx())
  const wbout = lib.write(wb, {
    bookType: 'xlsx',
    type: 'array',
    compression: true,
  })

  let finalBuffer: ArrayBuffer | Uint8Array = wbout

  if (freezeRow1) {
    try {
      const JSZip = await getJsZip()
      const zip = await JSZip.loadAsync(wbout)
      const sheetFiles = Object.keys(zip.files).filter((f) => f.startsWith('xl/worksheets/sheet'))
      const freezeXml =
        '<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>'

      for (const sName of sheetFiles) {
        const file = zip.file(sName)
        if (file) {
          let xml = await file.async('string')
          if (xml.includes('<sheetViews>')) {
            xml = xml.replace(/<sheetViews>.*?<\/sheetViews>/, freezeXml)
          } else {
            xml = xml.replace(/<worksheet.*?>/, (m) => `${m}${freezeXml}`)
          }
          zip.file(sName, xml)
        }
      }
      finalBuffer = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
    } catch (e) {
      console.warn('Gagal menyisipkan freeze pane ke file XLSX:', e)
    }
  }

  const blob = new Blob([finalBuffer as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })

  if (typeof window !== 'undefined') {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = safeFilename
    document.body.appendChild(a)
    a.click()
    setTimeout(() => {
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    }, 500)
  }
}

/**
 * Format worksheet dengan:
 * 1. Autofit lebar kolom berdasarkan panjang karakter teks
 * 2. Header: background biru muda (#D9E1F2), teks navy bold, middle & center align, all borders
 * 3. Content: middle align vertikal untuk seluruh sel, all borders di seluruh sel
 * 4. Ketinggian baris header proporsional (26pt)
 */
export function formatWorksheet(ws: any, headers: string[], rows: (string | number)[][]): void {
  // 1. Autofit lebar kolom
  const colWidths = headers.map((h, colIdx) => {
    let maxLen = String(h || '').length
    for (let r = 0; r < rows.length; r++) {
      const cellVal = rows[r]?.[colIdx]
      const len = cellVal !== null && cellVal !== undefined ? String(cellVal).length : 0
      if (len > maxLen) maxLen = len
    }
    // Tambahkan padding 3 karakter agar teks tidak menempel border cell, min 10 dan max 50
    const wch = Math.min(Math.max(maxLen + 3, 10), 50)
    return { wch }
  })
  ws['!cols'] = colWidths

  // 2. Tinggi baris header
  ws['!rows'] = [{ hpt: 26 }]

  // 3. Style Header: Biru muda (#D9E1F2), teks navy bold, middle & center align, all borders
  const headerBorders = {
    top: { style: 'thin', color: { rgb: '8EA9DB' } },
    bottom: { style: 'medium', color: { rgb: '41719C' } },
    left: { style: 'thin', color: { rgb: '8EA9DB' } },
    right: { style: 'thin', color: { rgb: '8EA9DB' } },
  }

  const headerStyle = {
    fill: {
      fgColor: { rgb: 'D9E1F2' }, // Biru muda lembut
    },
    font: {
      name: 'Calibri',
      sz: 11,
      bold: true,
      color: { rgb: '1F4E79' },
    },
    alignment: {
      vertical: 'center',
      horizontal: 'center',
      wrapText: false,
    },
    border: headerBorders,
  }

  for (let c = 0; c < headers.length; c++) {
    const cellRef = encodeCell(0, c)
    if (ws[cellRef]) {
      ws[cellRef].s = headerStyle
    }
  }

  // 4. Style Content: All borders tipis (#BFBFBF) & Middle align vertikal
  const allBorders = {
    top: { style: 'thin', color: { rgb: 'BFBFBF' } },
    bottom: { style: 'thin', color: { rgb: 'BFBFBF' } },
    left: { style: 'thin', color: { rgb: 'BFBFBF' } },
    right: { style: 'thin', color: { rgb: 'BFBFBF' } },
  }

  const contentStyleCenter = {
    font: { name: 'Calibri', sz: 10 },
    alignment: {
      vertical: 'center',
      horizontal: 'center',
    },
    border: allBorders,
  }

  const contentStyleLeft = {
    font: { name: 'Calibri', sz: 10 },
    alignment: {
      vertical: 'center',
      horizontal: 'left',
    },
    border: allBorders,
  }

  // Iterasi seluruh sel agar semua sel (termasuk merged cells) memiliki border lengkap
  for (let r = 1; r <= rows.length; r++) {
    for (let c = 0; c < headers.length; c++) {
      const cellRef = encodeCell(r, c)
      if (!ws[cellRef]) {
        ws[cellRef] = { t: 's', v: '' }
      }
      const headerText = String(headers[c] || '').toLowerCase()
      const isLeft =
        headerText.includes('customer') ||
        headerText.includes('desc') ||
        headerText.includes('support') ||
        headerText.includes('remark') ||
        headerText.includes('alokasi') ||
        headerText.includes('daftar')
      if (isLeft) {
        ws[cellRef].s = contentStyleLeft
      } else {
        ws[cellRef].s = contentStyleCenter
      }
    }
  }
}

export async function downloadXlsx(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number)[][],
): Promise<void> {
  const XLSX = await getXlsx()
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
  formatWorksheet(ws, headers, rows)

  const wb = XLSX.utils.book_new()
  wb.Props = {
    Title: sheetName || 'ServiceOps Export',
    Subject: 'Maintenance & Parts Data',
    Author: 'ServiceOps',
    CreatedDate: new Date(),
  }

  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31) || 'Sheet1')
  await saveWorkbook(XLSX, wb, filename, true)
  notify(`Downloaded ${filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`}`)
}

/**
 * Download XLSX dengan merge cell vertikal, all borders, autofit, header biru muda, freeze baris 1, dan content middle-align.
 * `mergesOrCols` dapat berupa array merge range langsung atau array index kolom yang di-merge per grup.
 */
export async function downloadXlsxMerged(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number)[][],
  mergesOrCols: number[] | Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [],
): Promise<void> {
  const XLSX = await getXlsx()
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
  formatWorksheet(ws, headers, rows)

  let merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = []

  if (mergesOrCols.length > 0) {
    if (typeof mergesOrCols[0] === 'object') {
      // Explicit merge ranges
      merges = mergesOrCols as Array<{ s: { r: number; c: number }; e: { r: number; c: number } }>
    } else {
      // Column indices to merge sequentially per unit plan
      const cols = mergesOrCols as number[]
      const serialCol = headers.findIndex((h) => h.toLowerCase().includes('serial'))
      for (const col of cols) {
        let startRow = 1
        for (let r = 2; r <= rows.length; r++) {
          const cur = rows[r - 1]?.[col]
          const prev = rows[r - 2]?.[col]
          // Jangan merge lintas unit (cek perubahan Serial Number jika ada)
          const serialChanged = serialCol >= 0 && rows[r - 1]?.[serialCol] !== rows[r - 2]?.[serialCol]
          if (cur !== prev || serialChanged) {
            if (r - 1 > startRow) {
              merges.push({ s: { r: startRow, c: col }, e: { r: r - 1, c: col } })
            }
            startRow = r
          }
        }
        if (rows.length > startRow) {
          merges.push({ s: { r: startRow, c: col }, e: { r: rows.length, c: col } })
        }
      }
    }
  }

  if (merges.length > 0) {
    ws['!merges'] = merges
  }

  const wb = XLSX.utils.book_new()
  wb.Props = {
    Title: sheetName || 'ServiceOps Export',
    Subject: 'Maintenance & Parts Data',
    Author: 'ServiceOps',
    CreatedDate: new Date(),
  }

  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31) || 'Sheet1')
  await saveWorkbook(XLSX, wb, filename, true)
  notify(`Downloaded ${filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`}`)
}
