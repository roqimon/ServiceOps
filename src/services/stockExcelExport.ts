import type { SearchResultItem } from '../types/stock'
import { getBranchesSortedByDistance, getBranchInfo } from '../data/branches'

/**
 * Ekspor hasil pengecekan stok ke Excel (.xlsx) dengan styling rapi & terminologi IW
 */
export async function exportSearchResultsToExcel(
  results: SearchResultItem[],
  activeBranches: string[],
  originBranch = 'PLB',
  exportFileName = 'Hasil_Cek_Stok_IW.xlsx',
  stoStrategy: 'single' | 'split' = 'single'
) {
  const xlsxModule = await import('xlsx-js-style')
  const XLSX = (xlsxModule as any).default || xlsxModule
  const wb = XLSX.utils.book_new()
  const hasAnyRequestedQty = results.some((r) => r.requestedQty !== undefined)

  // 1. SHEET 1: RINGKASAN MATRIKS SE-IW (PIVOT)
  const otherBranches = activeBranches.filter((b) => b !== originBranch)
  const headerPivot = [
    'No',
    'Part Number',
    'Material Description',
    'Satuan',
    ...(hasAnyRequestedQty ? ['Qty Kebutuhan'] : []),
    'Keterangan',
    originBranch,
    ...(hasAnyRequestedQty ? ['Defisit (Kurang)'] : []),
    ...otherBranches,
    'Status Pemenuhan Se-IW',
  ]

  const rowsPivot: any[][] = []
  rowsPivot.push(headerPivot)

  results.forEach((item, idx) => {
    const status = item.statusLabel || 'KOSONG SE-IW'

    // Hitung keterangan: "Full" jika ada di lokal, atau TKG(5) jika butuh STO
    let stoRec = ''
    const originStock = item.branchQuantities[originBranch] || 0
    const needed = item.requestedQty || 1

    if (originStock >= needed) {
      stoRec = 'Full'
    } else if (item.totalNationalQty === 0 || !item.found) {
      stoRec = 'Kosong Se-IW'
    } else {
      const sorted = getBranchesSortedByDistance(originBranch, otherBranches)
      const suppliers = sorted.filter((s) => (item.branchQuantities[s.code] || 0) > 0)

      if (suppliers.length === 0) {
        stoRec = 'Kosong Se-IW'
      } else {
        const deficit = Math.max(1, needed - originStock)
        const singleAdequate = suppliers.find((s) => (item.branchQuantities[s.code] || 0) >= deficit)
        
        let accumulated = 0
        const parts: string[] = []
        for (const sup of suppliers) {
          const q = item.branchQuantities[sup.code] || 0
          parts.push(`${sup.code}(${q})`)
          accumulated += q
          if (accumulated >= deficit) break
        }

        if (stoStrategy === 'single' && singleAdequate) {
          stoRec = `${singleAdequate.code}(${item.branchQuantities[singleAdequate.code] || 0})`
        } else {
          stoRec = parts.join(' ')
        }
      }
    }

    const row = [
      idx + 1,
      item.material,
      item.description,
      item.uom,
      ...(hasAnyRequestedQty ? [item.requestedQty ?? '—'] : []),
      stoRec,
      originStock,
      ...(hasAnyRequestedQty ? [item.deficitQty && item.deficitQty > 0 ? `-${item.deficitQty}` : '0'] : []),
      ...otherBranches.map((b) => item.branchQuantities[b] || 0),
      status,
    ]
    rowsPivot.push(row)
  })

  const wsPivot = XLSX.utils.aoa_to_sheet(rowsPivot)

  // Styling header Sheet 1
  const rangePivot = XLSX.utils.decode_range(wsPivot['!ref'] || 'A1:A1')
  for (let C = rangePivot.s.c; C <= rangePivot.e.c; ++C) {
    const address = XLSX.utils.encode_cell({ r: 0, c: C })
    if (!wsPivot[address]) continue
    wsPivot[address].s = {
      fill: { fgColor: { rgb: '2563EB' } },
      font: { color: { rgb: 'FFFFFF' }, bold: true, sz: 11 },
      alignment: { vertical: 'center', horizontal: 'center' },
    }
  }

  // Styling data row Sheet 1 (Warna Rekomendasi STO: Ready=Hijau, STO=Orange, Kosong=Merah)
  const stoColIndex = hasAnyRequestedQty ? 5 : 4
  for (let R = 1; R <= rangePivot.e.r; ++R) {
    const address = XLSX.utils.encode_cell({ r: R, c: stoColIndex })
    const cell = wsPivot[address]
    if (!cell) continue
    if (cell.v === 'Ready') {
      cell.s = {
        fill: { fgColor: { rgb: 'ECFDF5' } },
        font: { color: { rgb: '047857' }, bold: true },
        alignment: { vertical: 'center', horizontal: 'center' },
      }
    } else if (cell.v === 'Kosong Se-IW') {
      cell.s = {
        fill: { fgColor: { rgb: 'FEF2F2' } },
        font: { color: { rgb: 'DC2626' }, bold: true },
        alignment: { vertical: 'center', horizontal: 'center' },
      }
    } else if (cell.v) {
      cell.s = {
        fill: { fgColor: { rgb: 'FFF7ED' } },
        font: { color: { rgb: 'C2410C' }, bold: true },
        alignment: { vertical: 'center', horizontal: 'center' },
      }
    }
  }

  // Set lebar kolom Sheet 1
  wsPivot['!cols'] = [
    { wch: 6 }, // No
    { wch: 22 }, // Part Number
    { wch: 38 }, // Desc
    { wch: 8 }, // UoM
    ...(hasAnyRequestedQty ? [{ wch: 14 }] : []), // Qty Kebutuhan
    { wch: 30 }, // Rekomendasi STO
    { wch: 12 }, // originBranch (PLB)
    ...(hasAnyRequestedQty ? [{ wch: 16 }] : []), // Defisit
    ...otherBranches.map(() => ({ wch: 10 })),
    { wch: 25 }, // Status
  ]

  XLSX.utils.book_append_sheet(wb, wsPivot, 'Matriks Stok Se-IW')

  // 2. SHEET 2: DETAIL LOKASI RAK (STORAGE BIN)
  const headerDetail = [
    'No',
    'Part Number',
    'Material Description',
    'Cabang / Plant',
    'Storage Location',
    'Storage Bin (Nomor Rak)',
    'Available Qty',
    'Satuan',
    'Aging',
  ]

  const rowsDetail: any[][] = []
  rowsDetail.push(headerDetail)

  let detailIdx = 1
  for (const item of results) {
    if (item.locations.length === 0) continue
    for (const loc of item.locations) {
      rowsDetail.push([
        detailIdx++,
        item.material,
        item.description,
        loc.plant,
        loc.storageLocation || '—',
        loc.storageBin || '—',
        loc.qty,
        loc.uom,
        loc.aging ?? '—',
      ])
    }
  }

  const wsDetail = XLSX.utils.aoa_to_sheet(rowsDetail)

  // Styling header Sheet 2
  const rangeDetail = XLSX.utils.decode_range(wsDetail['!ref'] || 'A1:A1')
  for (let C = rangeDetail.s.c; C <= rangeDetail.e.c; ++C) {
    const address = XLSX.utils.encode_cell({ r: 0, c: C })
    if (!wsDetail[address]) continue
    wsDetail[address].s = {
      fill: { fgColor: { rgb: '0F172A' } },
      font: { color: { rgb: 'FFFFFF' }, bold: true, sz: 11 },
      alignment: { vertical: 'center', horizontal: 'center' },
    }
  }

  wsDetail['!cols'] = [
    { wch: 6 },
    { wch: 22 },
    { wch: 38 },
    { wch: 15 },
    { wch: 18 },
    { wch: 22 },
    { wch: 14 },
    { wch: 8 },
    { wch: 12 },
  ]

  XLSX.utils.book_append_sheet(wb, wsDetail, 'Detail Lokasi Rak')

  // Trigger Download
  XLSX.writeFile(wb, exportFileName)
}
