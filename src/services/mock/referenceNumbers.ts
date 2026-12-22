export type DocPrefix =
  | 'PR'
  | 'SQ'
  | 'PO'
  | 'GRN'
  | 'BILL'
  | 'QUO'
  | 'SO'
  | 'INV'
  | 'PCK'
  | 'PKG'
  | 'DSP'
  | 'SHP'
  | 'CHL'
  | 'PAY'
  | 'SR'
  | 'PRN'
  | 'REP'
  | 'CN'
  | 'DN'
  | 'MOV'
  | 'JE'
  | 'EXP'
  | 'DLV'
  | 'RTE'
  | 'EVT'
  | 'MSG'
  | 'RUL'
  | 'EXE'
  | 'TSK'
  | 'SCH'
  | 'EXA';

export function nextDocumentNumber(
  sequences: Record<string, number>,
  tenantId: string,
  prefix: DocPrefix,
  year = 2026,
): string {
  const key = `${tenantId}:${prefix}:${year}`;
  const current = sequences[key] ?? 100;
  const next = current + 1;
  sequences[key] = next;
  return `${prefix}-${year}-${String(next).padStart(4, '0')}`;
}
