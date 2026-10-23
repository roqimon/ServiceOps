import { normalizePartNumber } from '../utils/stockNormalizer'
import type { InTransitDelivery, InTransitPart, InTransitSnapshot } from '../types'

const normalizeHeader = (value: unknown) => String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')

const HEADER_ALIASES: Record<string, string[]> = {
  supplierPlant: ['SUPPLANTS', 'SUPPLIERPLANT', 'FROMPLANT'],
  recipientPlant: ['RECPLANTS', 'RECIPIENTPLANT', 'TOPLANT'],
  deliveryNo: ['DELIVERYNO', 'DELIVERYNUMBER', 'DELIVERY'],
  material: ['MATERIALORDER', 'MATERIAL', 'PARTNUMBER', 'PARTNO'],
  description: ['MATERIALDESC', 'MATERIALDESCRIPTION', 'DESCRIPTION'],
  qtyGi: ['QUANTITYGI', 'QTYGI', 'GIQTY'],
  uom: ['UOM', 'UNITOFMEASURE'],
  eta: ['ETA', 'ESTIMATEDTIMEOFARRIVAL'],
  poNo: ['PONO', 'PONUMBER'],
  poItem: ['POITEM', 'POITEMNO'],
  shipmentNo: ['SHIPMENTNO', 'SHIPMENTNUMBER'],
}

function parseSapQuantity(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0
  const text = String(value ?? '').trim().replace(/\s/g, '')
  if (!text) return 0
  // SAP export ini memakai koma sebagai pemisah ribuan (contoh 8,550).
  const normalized = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text) ? text.replace(/,/g, '') : text
  const qty = Number(normalized)
  return Number.isFinite(qty) && qty > 0 ? qty : 0
}

function cellText(value: unknown): string {
  return String(value ?? '').trim()
}

/** Parses the SAP in-transit grid without depending on browser File APIs. */
export function parseInTransitRows(rows: unknown[][], sourceFile: string, uploadedAt = new Date().toISOString()): InTransitSnapshot {
  let headerRow = -1
  let columns: Record<string, number> = {}

  for (let rowIndex = 0; rowIndex < Math.min(rows.length, 25); rowIndex++) {
    const row = rows[rowIndex] || []
    const found: Record<string, number> = {}
    row.forEach((cell, index) => {
      const header = normalizeHeader(cell)
      for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
        if (aliases.includes(header)) found[field] = index
      }
    })
    if (['deliveryNo', 'material', 'qtyGi', 'uom', 'recipientPlant'].every((field) => found[field] !== undefined)) {
      headerRow = rowIndex
      columns = found
      break
    }
  }
  if (headerRow < 0) {
    throw new Error('Format file In Transit tidak dikenali. Pastikan ada kolom Delivery No, Material Order, Quantity GI, UoM, dan Rec.Plants.')
  }

  // Some SAP exports repeat a GI quantity across repeated lines. Deduplicate by
  // delivery/material/PO/GI quantity, while preserving distinct PO items and GI quantities.
  const seenLines = new Set<string>()
  const grouped = new Map<string, { material: string; description: string; uom: string; deliveries: Map<string, InTransitDelivery> }>()

  for (let rowIndex = headerRow + 1; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex] || []
    const deliveryNo = cellText(row[columns.deliveryNo])
    const material = cellText(row[columns.material])
    const materialKey = normalizePartNumber(material)
    const recipientPlant = cellText(row[columns.recipientPlant]).toUpperCase()
    const qty = parseSapQuantity(row[columns.qtyGi])
    if (!deliveryNo || !materialKey || recipientPlant !== 'PLB' || qty <= 0) continue

    const uom = cellText(row[columns.uom]).toUpperCase() || 'PC'
    const poNo = columns.poNo === undefined ? '' : cellText(row[columns.poNo])
    const poItem = columns.poItem === undefined ? '' : cellText(row[columns.poItem])
    const eta = columns.eta === undefined ? '' : cellText(row[columns.eta])
    const shipmentNo = columns.shipmentNo === undefined ? '' : cellText(row[columns.shipmentNo])
    const lineKey = [deliveryNo, materialKey, poNo, poItem, qty, uom, eta, shipmentNo].join('|')
    if (seenLines.has(lineKey)) continue
    seenLines.add(lineKey)

    const description = columns.description === undefined ? '' : cellText(row[columns.description])
    const delivery: InTransitDelivery = {
      deliveryNo,
      qty,
      uom,
      eta,
      shipmentNo,
    }
    const existing = grouped.get(materialKey) || {
      material,
      description,
      uom,
      deliveries: new Map<string, InTransitDelivery>(),
    }
    if (!existing.description && description) existing.description = description
    const deliveryKey = `${deliveryNo}|${uom}`
    const previous = existing.deliveries.get(deliveryKey)
    if (previous) previous.qty += qty
    else existing.deliveries.set(deliveryKey, delivery)
    grouped.set(materialKey, existing)
  }

  const records: InTransitPart[] = Array.from(grouped, ([materialKey, item]) => {
    const deliveries = Array.from(item.deliveries.values()).sort((a, b) => a.deliveryNo.localeCompare(b.deliveryNo))
    return {
      material: item.material,
      normalizedMaterial: materialKey,
      description: item.description,
      totalQty: deliveries.reduce((sum, delivery) => sum + delivery.qty, 0),
      uom: item.uom,
      deliveries,
    }
  })

  return { sourceFile, uploadedAt, records }
}

export async function parseInTransitFile(file: File): Promise<InTransitSnapshot> {
  const XLSX = await import('xlsx')
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })
  if (!workbook.SheetNames.length) throw new Error(`File ${file.name} tidak memiliki sheet.`)

  let bestRows: unknown[][] = []
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) continue
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false })
    if (rows.length > bestRows.length) bestRows = rows
  }
  if (!bestRows.length) throw new Error(`File ${file.name} tidak memiliki baris data.`)
  return parseInTransitRows(bestRows, file.name)
}
