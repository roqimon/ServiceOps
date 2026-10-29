import { safeStorage } from '../utils/storage'
import type { ParsedRplResult } from './rplParser'
import { searchStockBatch } from './stockDb'
import { SERVICEOPS_BRANCHES } from '../data/branches'
import type { SearchResultItem } from '../types/stock'
import { isUnitMetadataRow } from '../utils/stockNormalizer'
import { buildStockAliasMap, stockQtyFor } from '../utils/stockAlias'
import { getSourcingProjects, saveSourcingProjects, markDeletedIds, markMutatedIds } from '../db'

export interface SourcingProjectItem {
  id: string
  partNumber: string
  description: string
  neededQty: number
  uom: string
  section?: string
  remarks?: string
  localQty?: number
  nationalTotalQty?: number
  status?: 'ready-local' | 'sourcing' | 'empty'
  recommendedBranch?: string
  recommendedBranchQty?: number
  branchStocks?: Record<string, number>
}

export interface SourcingProjectSummary {
  totalSku: number
  totalPieces: number
  readyLocalSku: number
  readyLocalPieces: number
  readyLocalPercent: number
  sourcingSku: number
  sourcingPieces: number
  sourcingPercent: number
  emptySku: number
  emptyPieces: number
  emptyPercent: number
}

export interface SourcingProject {
  id: string
  name: string
  customerName?: string
  model?: string
  serialNo?: string
  jobType?: string
  originBranch: string
  createdAt: string
  updatedAt: string
  status: 'draft' | 'sourcing' | 'ready' | 'completed'
  items: SourcingProjectItem[]
  notes?: string
  fileName?: string
  summary?: SourcingProjectSummary
}

const STORAGE_KEY = 'serviceops:sourcing_projects'

function sanitizeProject(project: SourcingProject): SourcingProject {
  if (!project || !Array.isArray(project.items)) return project
  const cleanedItems = project.items.filter((it) => !isUnitMetadataRow(it.partNumber, it.description))
  if (cleanedItems.length === project.items.length) return project
  return {
    ...project,
    items: cleanedItems,
  }
}

export function getAllProjects(): SourcingProject[] {
  const dbProjects = getSourcingProjects()
  if (Array.isArray(dbProjects) && dbProjects.length > 0) {
    return dbProjects.map(sanitizeProject)
  }
  try {
    const raw = safeStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    const localList = Array.isArray(parsed) ? parsed.map(sanitizeProject) : []
    if (localList.length > 0) {
      saveSourcingProjects(localList)
    }
    return localList
  } catch (err) {
    console.warn('[projectStorage] Gagal memuat proyek:', err)
    return []
  }
}

export function getProjectById(id: string): SourcingProject | null {
  const list = getAllProjects()
  return list.find((p) => p.id === id) || null
}

export function saveProject(project: SourcingProject): SourcingProject {
  const list = getAllProjects()
  const idx = list.findIndex((p) => p.id === project.id)

  const updatedProject = {
    ...project,
    updatedAt: new Date().toISOString(),
  }

  if (idx >= 0) {
    list[idx] = updatedProject
  } else {
    list.unshift(updatedProject)
  }

  try {
    safeStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch (err) {
    console.error('[projectStorage] Gagal menyimpan proyek:', err)
  }
  markMutatedIds([project.id])
  saveSourcingProjects(list)

  return updatedProject
}

export function deleteProject(id: string): boolean {
  const list = getAllProjects()
  const filtered = list.filter((p) => p.id !== id)
  if (filtered.length === list.length) return false

  try {
    safeStorage.setItem(STORAGE_KEY, JSON.stringify(filtered))
  } catch (err) {
    console.error('[projectStorage] Gagal menghapus proyek:', err)
  }
  markDeletedIds([id])
  saveSourcingProjects(filtered)
  return true
}

/**
 * Buat instance project baru dari hasil parsing RPL
 */
export function createProjectFromRpl(
  rpl: ParsedRplResult,
  originBranch: string = 'PLB',
  customName?: string
): SourcingProject {
  const now = new Date().toISOString()
  const defaultName = customName || [
    rpl.jobType || 'Project',
    rpl.model ? `Unit ${rpl.model}` : '',
    rpl.customerName || ''
  ].filter(Boolean).join(' - ') || `Project RPL ${rpl.fileName || ''}`.trim()

  const project: SourcingProject = {
    id: `proj_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name: defaultName,
    customerName: rpl.customerName || undefined,
    model: rpl.model || undefined,
    serialNo: rpl.serialNo || undefined,
    jobType: rpl.jobType || undefined,
    originBranch,
    createdAt: now,
    updatedAt: now,
    status: 'draft',
    fileName: rpl.fileName || undefined,
    items: rpl.items
      .filter((it) => !isUnitMetadataRow(it.partNumber, it.description))
      .map((it) => ({
        id: it.id,
        partNumber: it.partNumber,
        description: it.description,
        neededQty: it.neededQty,
        uom: it.uom,
        section: it.section,
        remarks: it.remarks,
      })),
  }

  return project
}

/**
 * Evaluasi status kesiapan part tiap item terhadap stok lokal dan stok nasional se-IW
 */
export async function evaluateProjectReadiness(
  project: SourcingProject,
  originBranch: string,
  localStockPplb: Record<string, { qty: number }> = {}
): Promise<SourcingProject> {
  const queries = project.items.map((it) => ({
    partNumber: it.partNumber,
    requestedQty: it.neededQty,
    uom: it.uom,
  }))

  const branchCodes = SERVICEOPS_BRANCHES.map((b) => b.code)
  let searchResults: SearchResultItem[] = []
  try {
    searchResults = await searchStockBatch(queries, branchCodes, originBranch)
  } catch (err) {
    console.warn('[projectStorage] Gagal mencari stok nasional:', err)
  }

  const resultMap = new Map<string, any>()
  for (const r of searchResults) {
    const key = (r.material || r.queryInput || '').toUpperCase()
    if (key) resultMap.set(key, r)
    if (r.normalized) resultMap.set(r.normalized.toUpperCase(), r)
  }

  // Stok PPLB lokal dicocokkan alias-aware (PN pengganti OLD/ITC/SUB), konsisten
  // dengan /parts & Cek Stok; key stok asli selalu menang (anti double-count).
  const localStockAliasMap = buildStockAliasMap(localStockPplb)

  let totalSku = 0
  let totalPieces = 0
  let readyLocalSku = 0
  let readyLocalPieces = 0
  let sourcingSku = 0
  let sourcingPieces = 0
  let emptySku = 0
  let emptyPieces = 0

  const evaluatedItems: SourcingProjectItem[] = project.items.map((it) => {
    totalSku++
    totalPieces += it.neededQty

    const matKey = it.partNumber.trim().toUpperCase()
    const match = resultMap.get(matKey)
    let localDirectQty = stockQtyFor(localStockPplb, localStockAliasMap, matKey)

    const branchStocks: Record<string, number> = {}
    let nationalTotal = 0
    let localQty = localDirectQty
    let recommendedBranch = ''
    let recommendedBranchQty = 0

    if (match) {
      const bMap = match.branchQuantities || (match as any).branchStocks || {}
      for (const [code, val] of Object.entries(bMap)) {
        const q = Number(val) || 0
        branchStocks[code] = q
        nationalTotal += q
        if (code === originBranch && q > localQty) {
          localQty = q
        }
      }

      if (match.totalNationalQty !== undefined && match.totalNationalQty > nationalTotal) {
        nationalTotal = match.totalNationalQty
      }

      if (match.recommendation) {
        recommendedBranch = match.recommendation.branchCode
        recommendedBranchQty = match.recommendation.availableQty
      }
    }

    let status: 'ready-local' | 'sourcing' | 'empty' = 'empty'

    if (localQty >= it.neededQty) {
      status = 'ready-local'
      readyLocalSku++
      readyLocalPieces += it.neededQty
    } else if (nationalTotal >= it.neededQty || (nationalTotal > 0 && nationalTotal >= localQty)) {
      status = 'sourcing'
      sourcingSku++
      sourcingPieces += it.neededQty
    } else {
      status = 'empty'
      emptySku++
      emptyPieces += it.neededQty
    }

    return {
      ...it,
      localQty,
      nationalTotalQty: nationalTotal,
      status,
      recommendedBranch: recommendedBranch || undefined,
      recommendedBranchQty: recommendedBranchQty || undefined,
      branchStocks,
    }
  })

  const readyLocalPercent = totalPieces > 0 ? Math.round((readyLocalPieces / totalPieces) * 100) : 0
  const sourcingPercent = totalPieces > 0 ? Math.round((sourcingPieces / totalPieces) * 100) : 0
  const emptyPercent = totalPieces > 0 ? Math.max(0, 100 - readyLocalPercent - sourcingPercent) : 0

  const summary: SourcingProjectSummary = {
    totalSku,
    totalPieces,
    readyLocalSku,
    readyLocalPieces,
    readyLocalPercent,
    sourcingSku,
    sourcingPieces,
    sourcingPercent,
    emptySku,
    emptyPieces,
    emptyPercent,
  }

  // Auto update status project jika sudah 100% lokal ready
  let projectStatus = project.status
  if (projectStatus === 'draft' || projectStatus === 'sourcing') {
    if (readyLocalPercent === 100) {
      projectStatus = 'ready'
    } else {
      projectStatus = 'sourcing'
    }
  }

  const updated: SourcingProject = {
    ...project,
    status: projectStatus,
    items: evaluatedItems,
    summary,
    updatedAt: new Date().toISOString(),
  }

  return saveProject(updated)
}
