import React, { useState, useRef, useMemo, useEffect } from 'react'
import * as XLSX from 'xlsx'
import { parseSmartInput, isUnitMetadataRow } from '../../utils/stockNormalizer'
import { parseRplWorkbook } from '../../services/rplParser'
import type { SearchQueryItem } from '../../types/stock'
import { useIsMobile } from '../../utils/useIsMobile'

interface BatchSearchProps {
  onExecuteSearch: (items: SearchQueryItem[]) => void
  isSearching: boolean
  branchCount: number
  initialText?: string
}

const SAMPLE_DATA = `Part Number\tMaterial Description\tTotal Qty
15521-43160\tASSY.CARTRIDGE (FUEL)\t8
HH164-32430\tCARTRIDGE,OIL FILTER\t8
HHTA0-37710\tASSY FILTER (HYDRAULIC)\t8
W52SP-30016\tKUBOTA OIL UDT13 (18 L)\t8
W52SP-30037\tKUBOTA ENGINE OIL (5 L)\t16`

export const BatchSearch: React.FC<BatchSearchProps> = ({
  onExecuteSearch,
  isSearching,
  initialText = '',
}) => {
  const isMobile = useIsMobile(768)
  const [pasteText, setPasteText] = useState<string>(initialText)
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState<boolean>(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const lastInitialTextRef = useRef<string>('')
  useEffect(() => {
    if (initialText && initialText !== lastInitialTextRef.current) {
      lastInitialTextRef.current = initialText
      setPasteText(initialText)
    }
  }, [initialText])

  const smartParsed = useMemo(() => {
    return parseSmartInput(pasteText)
  }, [pasteText])

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (smartParsed.items.length === 0) return
    onExecuteSearch(smartParsed.items)
  }

  const processUploadedFile = async (file: File) => {
    try {
      if (file.name.endsWith('.txt') || file.name.endsWith('.csv')) {
        const text = await file.text()
        const clean = text.replace(/\uFEFF/g, '').replace(/\0/g, '').trim()
        setPasteText(clean)
        setSelectedFileName(file.name)
      } else if (file.name.match(/\.(xlsx|xls)$/i)) {
        const buffer = await file.arrayBuffer()
        const wb = XLSX.read(buffer, { type: 'array' })

        // 1. Coba parse menggunakan adaptive RPL parser
        const rplResult = parseRplWorkbook(wb, file.name)
        if (rplResult && rplResult.items.length > 0) {
          const validItems = rplResult.items.filter((it) => !isUnitMetadataRow(it.partNumber, it.description))
          const tsv = validItems
            .map((it) => `${it.partNumber}\t${it.description || ''}\t${it.neededQty || 1}`)
            .join('\n')
          setPasteText(tsv)
          const meta = [rplResult.customerName, rplResult.model, `${validItems.length} part`].filter(Boolean).join(' · ')
          setSelectedFileName(`${file.name} (${meta})`)
          return
        }

        // 2. Fallback: Baca baris data JSON jika format tabel umum
        const rows: string[] = []
        for (const sName of wb.SheetNames) {
          const sheet = wb.Sheets[sName]
          if (!sheet) continue
          const data = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 })
          for (const r of data) {
            if (Array.isArray(r) && r.some((c) => c !== null && c !== undefined && String(c).trim() !== '')) {
              rows.push(r.map((c) => String(c ?? '').trim()).join('\t'))
            }
          }
          if (rows.length > 0) break
        }

        if (rows.length > 0) {
          setPasteText(rows.join('\n'))
          setSelectedFileName(file.name)
        } else {
          alert('File Excel tidak memiliki baris data yang dapat dibaca.')
        }
      }
    } catch (err) {
      console.error('Failed to read file:', err)
      alert('Gagal membaca file: ' + err)
    }
  }

  const handleTargetFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    await processUploadedFile(file)
  }

  return (
    <div
      className="card"
      onDragOver={(e) => {
        e.preventDefault()
        setIsDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragging(false)
        }
      }}
      onDrop={async (e) => {
        e.preventDefault()
        setIsDragging(false)
        const file = e.dataTransfer.files?.[0]
        if (file) {
          await processUploadedFile(file)
        }
      }}
      style={{
        padding: '10px 14px',
        marginBottom: '8px',
        border: isDragging ? '2px dashed var(--accent, #3b82f6)' : undefined,
        background: isDragging ? 'var(--accent-soft, rgba(59, 130, 246, 0.08))' : undefined,
        transition: 'all 0.2s ease',
      }}
    >
      {/* Top Toolbar: Clean Title on Left, Upload Excel & Quick Actions on Right */}
      <div
        style={{
          display: 'flex',
          flexDirection: isMobile ? 'column' : 'row',
          justifyContent: 'space-between',
          alignItems: isMobile ? 'stretch' : 'center',
          gap: isMobile ? '8px' : '0',
          marginBottom: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text)' }}>
            📋 Input Part Number
          </span>
          {selectedFileName && (
            <span
              className="badge badge-blue"
              style={{
                fontSize: '11px',
                padding: '2px 8px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                maxWidth: isMobile ? '180px' : '300px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={selectedFileName}
            >
              📊 {selectedFileName}
            </span>
          )}
          {isDragging && (
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--accent)' }}>
              ⬇️ Lepaskan file Excel / RPL di sini
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', width: isMobile ? '100%' : 'auto' }}>
          {/* Hidden File Input for Excel/CSV/TXT */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleTargetFileUpload}
            accept=".xlsx,.xls,.txt,.csv"
            style={{ display: 'none' }}
          />

          {/* Tombol Upload Excel / File */}
          <button
            type="button"
            className="btn btn-secondary"
            style={{
              flex: isMobile ? 1 : 'none',
              padding: '6px 12px',
              fontSize: '12px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              fontWeight: 600,
              minHeight: isMobile ? '34px' : 'auto',
            }}
            onClick={() => fileInputRef.current?.click()}
            title="Upload file Excel (.xlsx, .xls) atau teks (.txt, .csv) berisi daftar part (Mendukung format RPL)"
          >
            <span>📁</span>
            <span>Upload Excel</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ padding: '6px 10px', fontSize: '11.5px', minHeight: isMobile ? '34px' : 'auto' }}
            onClick={() => {
              setSelectedFileName(null)
              setPasteText(SAMPLE_DATA)
            }}
          >
            Sampel
          </button>

          {pasteText && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ padding: '6px 10px', fontSize: '11.5px', minHeight: isMobile ? '34px' : 'auto' }}
              onClick={() => {
                setSelectedFileName(null)
                setPasteText('')
                if (fileInputRef.current) fileInputRef.current.value = ''
              }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* TEXTAREA INPUT */}
      <form onSubmit={handlePasteSubmit}>
        <textarea
          className="textarea-input"
          rows={isMobile ? 4 : 3}
          style={{
            minHeight: isMobile ? '80px' : '68px',
            maxHeight: '180px',
            fontSize: isMobile ? '13px' : '12.5px',
            padding: '8px 12px',
            lineHeight: 1.4,
            fontFamily: 'var(--font-mono)',
          }}
          placeholder={isMobile ? "Ketik / tempel part di sini (contoh: 15521-43160 2)..." : "Paste nomor part di sini (contoh: 15521-43160 1, atau drag & drop file Excel RPL ke area ini)... atau gunakan tombol Upload Excel di atas"}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
        />

        <div
          style={{
            display: 'flex',
            flexDirection: isMobile ? 'column' : 'row',
            justifyContent: 'space-between',
            alignItems: isMobile ? 'stretch' : 'center',
            gap: isMobile ? '8px' : '6px',
            marginTop: '8px',
          }}
        >
          <span style={{ fontSize: '11px', color: 'var(--muted)', textAlign: isMobile ? 'center' : 'left' }}>
            Format: PN saja, PN + Qty, atau PN + Deskripsi + Qty
          </span>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={isSearching || smartParsed.items.length === 0}
            style={{
              width: isMobile ? '100%' : 'auto',
              padding: isMobile ? '9px 18px' : '6px 18px',
              fontSize: isMobile ? '13.5px' : '13px',
              fontWeight: 800,
              minHeight: isMobile ? '40px' : 'auto',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            {isSearching ? '⏳ Memeriksa...' : `🔎 Cek Stok (${smartParsed.items.length || 0})`}
          </button>
        </div>
      </form>
    </div>
  )
}
