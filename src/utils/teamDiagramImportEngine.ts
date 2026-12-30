/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT LTD — Team Diagram Import, Validation & 4x4 Placement Engine
 *
 * Node.js 22 native strip-only TypeScript compatible (no enums, no namespaces,
 * no constructor parameter properties).
 *
 * Core guarantees:
 *   - Sponsor ID and Matrix Parent ID are ALWAYS separate fields.
 *   - Never assumes Sponsor === Matrix Parent.
 *   - Preserves supplied diagram structure EXACTLY after Admin approval (no auto-rearrange).
 *   - Detects duplicate Member IDs, missing parents, self-references, circular placement,
 *     invalid package codes, invalid slots (1..4), slot collisions, and depth > 8.
 *   - Provides sponsor-first 4x8 BFS spillover strictly for NEW members not in the diagram.
 */

export type DiagramPackageCode = 'F' | 'B' | 'C';
export type DiagramGpgStatus = 'none' | 'personal' | 'team';
export type DiagramPlacementStatus = 'pending' | 'approved' | 'placed' | 'error';

export interface TeamDiagramRowInput {
  rowNumber: number;
  memberId: string;
  memberName: string;
  phone?: string;
  sponsorId: string;
  matrixParentId: string;
  packageCode: DiagramPackageCode;
  matrixLevel: number;
  slotIndex: number;
  gpgStatus: DiagramGpgStatus;
  placementStatus: DiagramPlacementStatus;
  notes?: string;
}

export interface TeamDiagramIssue {
  rowNumber: number;
  memberId: string;
  severity: 'error' | 'warning';
  code:
    | 'MISSING_MEMBER_ID'
    | 'MISSING_NAME'
    | 'DUPLICATE_MEMBER_ID'
    | 'ALREADY_PLACED'
    | 'INVALID_PACKAGE'
    | 'MISSING_PARENT'
    | 'SELF_REFERENCE'
    | 'CYCLE_DETECTED'
    | 'INVALID_SLOT'
    | 'SLOT_COLLISION'
    | 'MAX_WIDTH_EXCEEDED'
    | 'MAX_DEPTH_EXCEEDED'
    | 'LEVEL_MISMATCH'
    | 'MISSING_SPONSOR';
  message: string;
}

export interface ValidatedDiagramRow extends TeamDiagramRowInput {
  computedLevel: number;
  errors: TeamDiagramIssue[];
  warnings: TeamDiagramIssue[];
  isValid: boolean;
}

export interface TeamDiagramValidationReport {
  totalRows: number;
  validRows: number;
  errorRows: number;
  warningRows: number;
  canCommit: boolean;
  rows: ValidatedDiagramRow[];
  issues: TeamDiagramIssue[];
  levelCounts: Record<number, number>;
}

export interface ExistingTreeNodeRef {
  memberId: string;
  parentMemberId: string | null;
  level: number;
  slotIndex: number;
}

const MAX_WIDTH = 4;
const MAX_STRUCTURAL_DEPTH = 8;

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normalizePackage(raw: string): DiagramPackageCode {
  const s = raw.trim().toUpperCase();
  if (s === 'C' || s.startsWith('COUNT')) return 'C';
  if (s === 'B' || s.startsWith('BARON')) return 'B';
  return 'F';
}

function normalizeGpg(raw: string): DiagramGpgStatus {
  const s = raw.trim().toLowerCase();
  if (s === 'team' || s.includes('4001') || s.includes('4,001') || s.includes('4500') || s.includes('4,500')) return 'team';
  if (s === 'personal' || s.includes('2001') || s.includes('2,001') || s.includes('2500') || s.includes('2,500')) return 'personal';
  return 'none';
}

function normalizePlacementStatus(raw: string): DiagramPlacementStatus {
  const s = raw.trim().toLowerCase();
  if (s === 'approved') return 'approved';
  if (s === 'placed') return 'placed';
  if (s === 'error') return 'error';
  return 'pending';
}

export function parseTeamDiagramCsv(rawText: string): TeamDiagramRowInput[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const delimiter = lines[0].includes('\t') && !lines[0].includes(',') ? '\t' : ',';
  const headers = splitCsvLine(lines[0], delimiter).map(normalizeHeader);

  const findCol = (aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headers.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const cId = findCol(['memberid', 'userid', 'serial', 'serialnumber', 'id', 'code']);
  const cName = findCol(['membername', 'name', 'fullname']);
  const cPhone = findCol(['phone', 'mobile', 'contact']);
  const cSponsor = findCol(['sponsorid', 'sponsor', 'directsponsor', 'directsponsorid']);
  const cParent = findCol(['matrixparentid', 'parentid', 'matrixparent', 'placementparent', 'parent']);
  const cPkg = findCol(['package', 'packagecode', 'pkg', 'category', 'tier']);
  const cLevel = findCol(['matrixlevel', 'level', 'depth']);
  const cSlot = findCol(['slot', 'position', 'slotindex', 'positionslot', 'pos']);
  const cGpg = findCol(['gpgstatus', 'gpg', 'activegpg']);
  const cStatus = findCol(['placementstatus', 'status']);
  const cNotes = findCol(['notes', 'note', 'remarks']);

  const startIdx = cId !== -1 || cName !== -1 ? 1 : 0;
  const rows: TeamDiagramRowInput[] = [];

  for (let i = startIdx; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    const get = (idx: number, fallbackIdx: number) =>
      idx >= 0 ? (cols[idx] ?? '').trim() : (cols[fallbackIdx] ?? '').trim();

    const memberId = get(cId, 0).toUpperCase();
    const memberName = get(cName, 1);
    const sponsorId = get(cSponsor, 2).toUpperCase();
    const matrixParentId = get(cParent, 3).toUpperCase();
    const pkgRaw = get(cPkg, 4) || 'F';
    const levelRaw = Number(get(cLevel, 5));
    const slotRaw = Number(get(cSlot, 6));
    const gpgRaw = get(cGpg, 7);
    const statusRaw = get(cStatus, 8);
    const phone = cPhone >= 0 ? (cols[cPhone] ?? '').trim() : '';
    const notes = cNotes >= 0 ? (cols[cNotes] ?? '').trim() : '';

    rows.push({
      rowNumber: i + 1,
      memberId,
      memberName,
      phone: phone || undefined,
      sponsorId,
      matrixParentId,
      packageCode: normalizePackage(pkgRaw),
      matrixLevel: Number.isFinite(levelRaw) && levelRaw > 0 ? Math.floor(levelRaw) : 1,
      slotIndex: Number.isFinite(slotRaw) && slotRaw > 0 ? Math.floor(slotRaw) : 1,
      gpgStatus: normalizeGpg(gpgRaw),
      placementStatus: normalizePlacementStatus(statusRaw),
      notes: notes || undefined,
    });
  }

  return rows;
}

export function validateTeamDiagramRows(
  rows: TeamDiagramRowInput[],
  options?: {
    existingNodes?: ExistingTreeNodeRef[];
    width?: number;
    maxDepth?: number;
  }
): TeamDiagramValidationReport {
  const width = options?.width ?? MAX_WIDTH;
  const maxDepth = options?.maxDepth ?? MAX_STRUCTURAL_DEPTH;
  const existingNodes = options?.existingNodes ?? [];

  const existingById = new Map<string, ExistingTreeNodeRef>();
  const existingSlots = new Set<string>();
  const existingChildCount = new Map<string, number>();

  for (const n of existingNodes) {
    const id = n.memberId.trim().toUpperCase();
    existingById.set(id, { ...n, memberId: id, parentMemberId: n.parentMemberId ? n.parentMemberId.trim().toUpperCase() : null });
    if (n.parentMemberId) {
      const pid = n.parentMemberId.trim().toUpperCase();
      existingSlots.add(`${pid}::${n.slotIndex}`);
      existingChildCount.set(pid, (existingChildCount.get(pid) || 0) + 1);
    }
  }

  const seenMemberIds = new Map<string, number>();
  const batchById = new Map<string, TeamDiagramRowInput>();
  for (const r of rows) {
    const id = r.memberId.trim().toUpperCase();
    if (id) {
      seenMemberIds.set(id, (seenMemberIds.get(id) || 0) + 1);
      if (!batchById.has(id)) batchById.set(id, r);
    }
  }

  const allIssues: TeamDiagramIssue[] = [];
  const validated: ValidatedDiagramRow[] = [];
  const usedSlotsInBatch = new Map<string, string>();
  const batchChildCount = new Map<string, number>();

  const computeDepth = (memberId: string): { depth: number; cyclic: boolean } => {
    const visited = new Set<string>();
    let cur = memberId;
    let depth = 1;
    while (cur) {
      if (visited.has(cur)) return { depth, cyclic: true };
      visited.add(cur);
      const batchRow = batchById.get(cur);
      if (batchRow) {
        const pid = batchRow.matrixParentId.trim().toUpperCase();
        if (!pid || pid === 'ROOT' || pid === 'HEAD') break;
        depth += 1;
        cur = pid;
        continue;
      }
      const existing = existingById.get(cur);
      if (existing) {
        if (!existing.parentMemberId) return { depth: depth + existing.level - 1, cyclic: false };
        depth += 1;
        cur = existing.parentMemberId;
        continue;
      }
      break;
    }
    return { depth, cyclic: false };
  };

  const levelCounts: Record<number, number> = {};

  for (const r of rows) {
    const errors: TeamDiagramIssue[] = [];
    const warnings: TeamDiagramIssue[] = [];
    const id = r.memberId.trim().toUpperCase();
    const sponsorId = r.sponsorId.trim().toUpperCase();
    const rawParent = r.matrixParentId.trim().toUpperCase();
    const isRoot = !rawParent || rawParent === 'ROOT' || rawParent === 'HEAD';

    const pushErr = (code: TeamDiagramIssue['code'], message: string) => {
      const issue: TeamDiagramIssue = { rowNumber: r.rowNumber, memberId: id || `(row ${r.rowNumber})`, severity: 'error', code, message };
      errors.push(issue);
      allIssues.push(issue);
    };
    const pushWarn = (code: TeamDiagramIssue['code'], message: string) => {
      const issue: TeamDiagramIssue = { rowNumber: r.rowNumber, memberId: id || `(row ${r.rowNumber})`, severity: 'warning', code, message };
      warnings.push(issue);
      allIssues.push(issue);
    };

    if (!id) pushErr('MISSING_MEMBER_ID', 'Member ID is required.');
    if (!r.memberName.trim()) pushErr('MISSING_NAME', 'Member name is required.');
    if (!['F', 'B', 'C'].includes(r.packageCode)) pushErr('INVALID_PACKAGE', `Package "${r.packageCode}" must be F, B, or C.`);

    if (id && (seenMemberIds.get(id) || 0) > 1) {
      pushErr('DUPLICATE_MEMBER_ID', `Duplicate Member ID "${id}" appears multiple times in this diagram.`);
    }
    if (id && existingById.has(id)) {
      pushErr('ALREADY_PLACED', `Member ID "${id}" is already placed in the Matrix tree.`);
    }

    if (id && sponsorId && sponsorId === id) {
      pushErr('SELF_REFERENCE', `Member "${id}" cannot be their own Direct Sponsor.`);
    }
    if (!isRoot && id && rawParent === id) {
      pushErr('SELF_REFERENCE', `Member "${id}" cannot be their own Matrix Parent.`);
    }

    if (!isRoot && !batchById.has(rawParent) && !existingById.has(rawParent)) {
      pushErr('MISSING_PARENT', `Matrix Parent ID "${rawParent}" does not exist in the diagram or current tree.`);
    }

    if (!isRoot && !sponsorId) {
      pushWarn('MISSING_SPONSOR', 'No Sponsor ID specified. Confirm if this member is a root/head placement.');
    }

    if (!isRoot) {
      if (!Number.isInteger(r.slotIndex) || r.slotIndex < 1 || r.slotIndex > width) {
        pushErr('INVALID_SLOT', `Slot #${r.slotIndex} must be between 1 and ${width}.`);
      } else {
        const slotKey = `${rawParent}::${r.slotIndex}`;
        if (existingSlots.has(slotKey)) {
          pushErr('SLOT_COLLISION', `Slot #${r.slotIndex} under "${rawParent}" is already occupied in the live tree.`);
        } else if (usedSlotsInBatch.has(slotKey)) {
          pushErr('SLOT_COLLISION', `Slot #${r.slotIndex} under "${rawParent}" is assigned to both "${usedSlotsInBatch.get(slotKey)}" and "${id}".`);
        } else {
          usedSlotsInBatch.set(slotKey, id || `row-${r.rowNumber}`);
        }
      }

      const nextCount = (existingChildCount.get(rawParent) || 0) + (batchChildCount.get(rawParent) || 0) + 1;
      batchChildCount.set(rawParent, (batchChildCount.get(rawParent) || 0) + 1);
      if (nextCount > width) {
        pushErr('MAX_WIDTH_EXCEEDED', `Parent "${rawParent}" exceeds maximum width of ${width} direct positions.`);
      }
    }

    const depthRes = id ? computeDepth(id) : { depth: r.matrixLevel || 1, cyclic: false };
    if (depthRes.cyclic) {
      pushErr('CYCLE_DETECTED', `Circular placement detected involving "${id}".`);
    }
    if (depthRes.depth > maxDepth) {
      pushErr('MAX_DEPTH_EXCEEDED', `Computed Matrix Level L${depthRes.depth} exceeds structural depth L${maxDepth}.`);
    }
    if (r.matrixLevel > 0 && !depthRes.cyclic && r.matrixLevel !== depthRes.depth) {
      pushWarn('LEVEL_MISMATCH', `Supplied level L${r.matrixLevel} differs from computed parent-chain level L${depthRes.depth}. Using L${depthRes.depth}.`);
    }

    levelCounts[depthRes.depth] = (levelCounts[depthRes.depth] || 0) + 1;

    validated.push({
      ...r,
      memberId: id,
      sponsorId,
      matrixParentId: isRoot ? '' : rawParent,
      computedLevel: depthRes.depth,
      errors,
      warnings,
      isValid: errors.length === 0,
    });
  }

  const validRows = validated.filter((r) => r.isValid).length;
  const errorRows = validated.filter((r) => r.errors.length > 0).length;
  const warningRows = validated.filter((r) => r.warnings.length > 0).length;

  return {
    totalRows: validated.length,
    validRows,
    errorRows,
    warningRows,
    canCommit: validated.length > 0 && errorRows === 0,
    rows: validated,
    issues: allIssues,
    levelCounts,
  };
}

/**
 * Resolves the next automatic placement slot strictly for NEW members NOT in an imported diagram:
 * fills the sponsor's 4 direct positions first (1..4), then spills over left-to-right, level-by-level.
 */
export function resolveAutoSpilloverSlot(params: {
  sponsorMemberId: string;
  existingNodes: ExistingTreeNodeRef[];
  width?: number;
  maxDepth?: number;
}): { found: boolean; parentMemberId: string | null; slotIndex: number; level: number; reason: string } {
  const width = params.width ?? MAX_WIDTH;
  const maxDepth = params.maxDepth ?? MAX_STRUCTURAL_DEPTH;
  const sponsorId = params.sponsorMemberId.trim().toUpperCase();

  if (params.existingNodes.length === 0) {
    return { found: true, parentMemberId: null, slotIndex: 1, level: 1, reason: 'Empty tree — placing as Tree Head (L1, Slot 1).' };
  }

  const byId = new Map<string, ExistingTreeNodeRef>();
  const childrenByParent = new Map<string, ExistingTreeNodeRef[]>();
  for (const n of params.existingNodes) {
    const id = n.memberId.trim().toUpperCase();
    const pid = n.parentMemberId ? n.parentMemberId.trim().toUpperCase() : null;
    const norm: ExistingTreeNodeRef = { ...n, memberId: id, parentMemberId: pid };
    byId.set(id, norm);
    if (pid) {
      const list = childrenByParent.get(pid) || [];
      list.push(norm);
      childrenByParent.set(pid, list);
    }
  }

  const startNode = byId.get(sponsorId) || params.existingNodes.find((n) => !n.parentMemberId) || params.existingNodes[0];
  if (!startNode) {
    return { found: false, parentMemberId: null, slotIndex: 0, level: 0, reason: 'Could not locate sponsor or root node.' };
  }

  const queue: ExistingTreeNodeRef[] = [startNode];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur.memberId)) continue;
    visited.add(cur.memberId);

    if (cur.level >= maxDepth) continue;

    const kids = (childrenByParent.get(cur.memberId) || []).sort((a, b) => a.slotIndex - b.slotIndex);
    const taken = new Set(kids.map((k) => k.slotIndex));
    for (let slot = 1; slot <= width; slot++) {
      if (!taken.has(slot)) {
        return {
          found: true,
          parentMemberId: cur.memberId,
          slotIndex: slot,
          level: cur.level + 1,
          reason:
            cur.memberId === sponsorId
              ? `Filling Sponsor ${cur.memberId} direct position #${slot}.`
              : `Spillover BFS left-to-right under ${cur.memberId} (L${cur.level + 1}, Slot #${slot}).`,
        };
      }
    }
    for (const k of kids) queue.push(k);
  }

  return {
    found: false,
    parentMemberId: null,
    slotIndex: 0,
    level: 0,
    reason: `No open position found within ${width}×${maxDepth} subtree under ${startNode.memberId}.`,
  };
}

export const SAMPLE_TEAM_DIAGRAM_CSV = [
  'Member ID,Member Name,Sponsor ID,Matrix Parent ID,Package,Matrix Level,Slot,GPG Status,Placement Status,Notes',
  'ELV-H001,Aarav Sharma,,ROOT,C,1,1,team,approved,Head root member',
  'ELV-M002,Priya Verma,ELV-H001,ELV-H001,C,2,1,team,approved,Direct under root slot 1',
  'ELV-M003,Rohan Patel,ELV-H001,ELV-H001,B,2,2,personal,approved,Direct under root slot 2',
  'ELV-M004,Neha Gupta,ELV-H001,ELV-M002,C,3,1,none,approved,Sponsor is H001 but Matrix Parent is M002',
].join('\n');
