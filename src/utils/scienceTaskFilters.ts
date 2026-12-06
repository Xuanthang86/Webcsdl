import type { BaseEntity } from '../types';

export type ScienceTaskLevel = 'national' | 'provincial' | 'local' | 'rural_mountain' | 'unknown';

export const normalizeScienceTaskText = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Prefer the record's declared management level. Only inspect managing
 * agencies/program metadata when that field is absent or inconclusive.
 * Never infer a local-level task from the name of its host university alone.
 */
export const getScienceTaskLevel = (record: BaseEntity): ScienceTaskLevel => {
  const explicit = normalizeScienceTaskText(
    record.managementLevel || record.management_level || record.taskLevel || record.level || ''
  );

  const classify = (value: string): ScienceTaskLevel => {
    if (!value) return 'unknown';

    if (/du an nong thon mien nui|nong thon mien nui/.test(value)) return 'rural_mountain';
    if (/cap co so|cap truong|co so/.test(value)) return 'local';
    if (/(^| )bo($| )|quoc gia|nha nuoc|cap bo|bo khoa hoc|bo kh\s*&\s*cn|bo khcn|bo nganh|nafosted/.test(value)) return 'national';
    if (/tinh|thanh pho|cap tinh|cap thanh pho|ubnd tinh|ubnd thanh pho/.test(value)) return 'provincial';

    return 'unknown';
  };

  const explicitLevel = classify(explicit);
  const managementMetadata = normalizeScienceTaskText([
    record.managingAgency,
    record.source,
    record.fundingProgram,
    record.funding_program,
    record.fundingProgramName,
    record.funding_program_name,
    record.programName,
    record.program_name,
    record.program,
    record.programType,
    record.program_type,
    record.projectType,
    record.project_type,
    record.projectTypeName,
    record.project_type_name,
    record.projectCategory,
    record.project_category,
    record.projectName,
    record.project_name,
    record.taskCategory,
    record.task_category,
    record.fundingSourceName,
    record.funding_source_name
  ].map(value => value && typeof value === 'object'
    ? (value.name ?? value.label ?? value.title ?? value.value ?? value.text ?? '')
    : value).filter(value => typeof value === 'string' && value.trim()).join(' '));

  // The rural-mountain program is a separate reporting group even when
  // legacy records also carry a generic local-level value.
  if (explicitLevel === 'rural_mountain' || /du an nong thon mien nui|nong thon mien nui/.test(managementMetadata)) {
    return 'rural_mountain';
  }
  if (explicitLevel !== 'unknown') return explicitLevel;

  // Check higher-level indicators first to prevent a city/provincial record
  // from also falling through into the local-level bucket.
  if (/quoc gia|nha nuoc|cap bo|bo khoa hoc|bo kh\s*&\s*cn|bo khcn|bo nganh|nafosted/.test(managementMetadata)) {
    return 'national';
  }
  if (/cap tinh|cap thanh pho|tinh thanh pho|ubnd tinh|ubnd thanh pho|thanh pho da nang|so khoa hoc va cong nghe|quy phat trien khoa hoc va cong nghe thanh pho|chuong trinh .*thanh pho|de an .*thanh pho/.test(managementMetadata)) {
    return 'provincial';
  }
  if (/du an nong thon mien nui|nong thon mien nui/.test(managementMetadata)) {
    return 'rural_mountain';
  }
  if (/cap co so|cap truong/.test(managementMetadata)) {
    return 'local';
  }

  return 'unknown';
};

export const matchesScienceTaskLevel = (record: BaseEntity, selectedLevel: string): boolean => {
  const level = getScienceTaskLevel(record);
  if (selectedLevel === 'Cấp Bộ' || selectedLevel === 'Cấp Quốc gia' || selectedLevel === 'Cấp Bộ / Ngành' || selectedLevel === 'Cấp Quốc gia / Nhà nước') return level === 'national';
  if (selectedLevel === 'Cấp Tỉnh/Thành phố' || selectedLevel === 'Cấp Thành phố' || selectedLevel === 'Cấp Tỉnh' || selectedLevel === 'Cấp tỉnh/thành phố') return level === 'provincial';
  if (selectedLevel === 'Cấp Cơ sở') return level === 'local';
  if (selectedLevel === 'Dự án nông thôn miền núi') return level === 'rural_mountain';
  if (selectedLevel === 'Chưa phân loại' || selectedLevel === 'Chưa xác định') return level === 'unknown';
  return true;
};

export const getScienceTaskYears = (record: BaseEntity): string[] => {
  const values = [
    record.year,
    record.startYear,
    record.start_year,
    record.endYear,
    record.end_year,
    record.executionYear,
    record.approvalYear,
    record.createdYear,
    record.executionTime,
    record.execution_time,
    record.implementationTime,
    record.implementation_time,
    record.expectedStartDate,
    record.expected_start_date,
    record.expectedEndDate,
    record.expected_end_date,
    record.startDate,
    record.start_date,
    record.endDate,
    record.end_date,
    record.approvalDate
  ];
  const years = new Set<string>();
  values.forEach(value => {
    const matches = String(value ?? '').match(/\b(?:19|20)\d{2}\b/g) || [];
    matches.forEach(year => years.add(year));
  });
  return Array.from(years);
};

export const getScienceTaskYear = (record: BaseEntity): string =>
  getScienceTaskYears(record)[0] || '';

type DatePrecision = 'day' | 'month' | 'year';

interface ParsedDatePoint {
  precision: DatePrecision;
  year: number;
  month?: number;
  day?: number;
}

const PRECISION_RANK: Record<DatePrecision, number> = {
  year: 1,
  month: 2,
  day: 3
};

const pad2 = (value: number): string => String(value).padStart(2, '0');

const isValidYear = (year: number): boolean => year >= 1900 && year <= 2100;

const daysInMonth = (year: number, month: number): number => new Date(year, month, 0).getDate();

const parseDatePoint = (raw: unknown): ParsedDatePoint | null => {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (Number.isInteger(raw) && isValidYear(raw)) {
      return { precision: 'year', year: raw };
    }
    return null;
  }

  const text = String(raw).trim().replace(/\s+/g, ' ');
  if (!text) return null;

  // Reject pure duration values such as "12 tháng" or "18"
  if (/^\d+(?:[.,]\d+)?\s*(?:th[aá]ng|thg\.?|months?|mos?\.?)$/i.test(text)) return null;

  // ISO full date: YYYY-MM-DD (optionally with timestamp)
  const isoDay = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (isoDay) {
    const year = Number(isoDay[1]);
    const month = Number(isoDay[2]);
    const day = Number(isoDay[3]);
    if (isValidYear(year) && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)) {
      return { precision: 'day', year, month, day };
    }
  }

  // Vietnamese full date: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, or "ngày DD tháng MM năm YYYY"
  const vnDay = text.match(
    /^(?:ng[aà]y\s*)?(\d{1,2})(?:\s*[-/.]\s*|\s+th[aá]ng\s+)(\d{1,2})(?:\s*[-/.]\s*|\s+n[aă]m\s+)(\d{4})$/i
  );
  if (vnDay) {
    const day = Number(vnDay[1]);
    const month = Number(vnDay[2]);
    const year = Number(vnDay[3]);
    if (isValidYear(year) && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)) {
      return { precision: 'day', year, month, day };
    }
  }

  // ISO month/year: YYYY-MM or YYYY/MM
  const isoMonth = text.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (isoMonth) {
    const year = Number(isoMonth[1]);
    const month = Number(isoMonth[2]);
    if (isValidYear(year) && month >= 1 && month <= 12) {
      return { precision: 'month', year, month };
    }
  }

  // Vietnamese month/year: MM/YYYY, MM-YYYY, "tháng MM/YYYY", "tháng MM năm YYYY", "T12/2025"
  const vnMonth = text.match(
    /^(?:th[aá]ng\s*|thg\.?\s*|t)?(\d{1,2})(?:\s*[-/.]\s*|\s+n[aă]m\s+)(\d{4})$/i
  );
  if (vnMonth) {
    const month = Number(vnMonth[1]);
    const year = Number(vnMonth[2]);
    if (isValidYear(year) && month >= 1 && month <= 12) {
      return { precision: 'month', year, month };
    }
  }

  // Year only: YYYY or "năm YYYY"
  const yearOnly = text.match(/^(?:n[aă]m\s*)?((?:19|20)\d{2})$/i);
  if (yearOnly) {
    const year = Number(yearOnly[1]);
    if (isValidYear(year)) {
      return { precision: 'year', year };
    }
  }

  return null;
};

const formatDatePoint = (point: ParsedDatePoint): string => {
  if (point.precision === 'day' && point.day && point.month) {
    return `${pad2(point.day)}/${pad2(point.month)}/${point.year}`;
  }
  if (point.precision === 'month' && point.month) {
    return `${pad2(point.month)}/${point.year}`;
  }
  return String(point.year);
};

const extractDurationMonths = (raw: unknown, allowBareNumber = false): number | null => {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (Number.isFinite(raw) && raw > 0 && raw < 600) {
      return Math.round(raw * 10) / 10;
    }
    return null;
  }

  const text = String(raw).trim();
  if (!text) return null;

  const monthMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:th[aá]ng|thg\.?|months?|mos?\b)/i);
  if (monthMatch) {
    const value = Number(monthMatch[1].replace(',', '.'));
    if (Number.isFinite(value) && value > 0 && value < 600) {
      return Math.round(value * 10) / 10;
    }
  }

  if (allowBareNumber) {
    const yearDuration = text.match(/^(\d+(?:[.,]\d+)?)\s*n[aă]m$/i);
    if (yearDuration) {
      const value = Number(yearDuration[1].replace(',', '.')) * 12;
      if (Number.isFinite(value) && value > 0 && value < 600) {
        return Math.round(value * 10) / 10;
      }
    }

    const bareMatch = text.match(/^(\d+(?:[.,]\d+)?)$/);
    if (bareMatch) {
      const value = Number(bareMatch[1].replace(',', '.'));
      if (Number.isFinite(value) && value > 0 && value < 600) {
        return Math.round(value * 10) / 10;
      }
    }
  }

  return null;
};

const isPureDurationText = (text: string): boolean => {
  const cleaned = text.trim();
  if (!cleaned) return false;
  if (/^\(?\s*\d+(?:[.,]\d+)?\s*(?:th[aá]ng|thg\.?|months?|mos?\.?)\s*\)?$/i.test(cleaned)) {
    return true;
  }
  const bare = cleaned.match(/^(\d+(?:[.,]\d+)?)$/);
  if (bare) {
    const value = Number(bare[1].replace(',', '.'));
    return Number.isFinite(value) && value > 0 && value < 600;
  }
  return false;
};

const compareDatePoints = (a: ParsedDatePoint, b: ParsedDatePoint): number => {
  if (a.year !== b.year) return a.year - b.year;
  const am = a.month ?? 1;
  const bm = b.month ?? 1;
  if (am !== bm) return am - bm;
  return (a.day ?? 1) - (b.day ?? 1);
};

const calculateDurationMonths = (start: ParsedDatePoint, end: ParsedDatePoint): number | null => {
  if (compareDatePoints(end, start) < 0) return null;

  if (start.precision === 'day' && end.precision === 'day' && start.month && end.month && start.day && end.day) {
    const monthDiff = (end.year - start.year) * 12 + (end.month - start.month);
    if (start.day === 1 && end.day >= daysInMonth(end.year, end.month) - 1) {
      return Math.max(1, monthDiff + 1);
    }
    const approx = monthDiff + (end.day - start.day) / 30.4375;
    const rounded = Math.round(approx);
    return rounded > 0 ? rounded : null;
  }

  if (start.month && end.month) {
    const diff = (end.year - start.year) * 12 + (end.month - start.month);
    return diff === 0 ? 1 : diff > 0 ? diff : null;
  }

  const yearMonths = (end.year - start.year) * 12;
  return yearMonths > 0 ? yearMonths : null;
};

const formatMonthsLabel = (months: number): string => {
  const formatted = Number.isInteger(months)
    ? String(months)
    : String(months).replace('.', ',');
  return `${formatted} tháng`;
};

const parseRangeText = (
  rawText: string
): { start: ParsedDatePoint | null; end: ParsedDatePoint | null; embeddedMonths: number | null } => {
  const embeddedMonths = extractDurationMonths(rawText, false);
  const stripped = rawText
    .replace(/\(\s*\d+(?:[.,]\d+)?\s*(?:th[aá]ng|thg\.?|months?|mos?\.?|n[aă]m)\s*\)/gi, '')
    .replace(/[,;]\s*\d+(?:[.,]\d+)?\s*(?:th[aá]ng|thg\.?|months?|mos?\.?|n[aă]m)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped || isPureDurationText(stripped)) {
    return { start: null, end: null, embeddedMonths: embeddedMonths ?? extractDurationMonths(rawText, true) };
  }

  const withoutLead = stripped.replace(/^t[uừ]\s+/i, '').trim();

  // First try unambiguous range separators
  const parts = withoutLead.split(/\s+(?:đ[eế]n|t[oớ]i|to)\s+|\s*[–—~→]\s*|\s+-\s+/i).map(p => p.trim()).filter(Boolean);
  if (parts.length === 2) {
    const start = parseDatePoint(parts[0]);
    const end = parseDatePoint(parts[1]);
    if (start && end) {
      return { start, end, embeddedMonths };
    }
  }

  // Fallback for compact hyphenated ranges without spaces (e.g. 2025-2026, 12/2025-12/2026, 06/12/2025-06/12/2026)
  for (let i = 1; i < withoutLead.length - 1; i += 1) {
    if (withoutLead[i] !== '-') continue;
    const left = withoutLead.slice(0, i).trim();
    const right = withoutLead.slice(i + 1).trim();
    const start = parseDatePoint(left);
    const end = parseDatePoint(right);
    if (start && end) {
      return { start, end, embeddedMonths };
    }
  }

  if (/^t[uừ]\s+/i.test(stripped)) {
    const start = parseDatePoint(withoutLead);
    if (start) return { start, end: null, embeddedMonths };
  }

  if (/^(?:đ[eế]n|t[oớ]i)\s+/i.test(stripped)) {
    const end = parseDatePoint(stripped.replace(/^(?:đ[eế]n|t[oớ]i)\s+/i, '').trim());
    if (end) return { start: null, end, embeddedMonths };
  }

  return { start: null, end: null, embeddedMonths };
};

const pickRichestDatePoint = (candidates: unknown[]): ParsedDatePoint | null => {
  let best: ParsedDatePoint | null = null;
  for (const candidate of candidates) {
    const parsed = parseDatePoint(candidate);
    if (!parsed) continue;
    if (!best || PRECISION_RANK[parsed.precision] > PRECISION_RANK[best.precision]) {
      best = parsed;
    }
  }
  return best;
};

/**
 * Format science task execution time as "<start> - <end> (<X> tháng)", preserving
 * available date precision (DD/MM/YYYY, MM/YYYY, or YYYY) and month duration.
 */
export const formatScienceTaskExecutionTime = (
  record: BaseEntity,
  fallback = 'Chưa cập nhật'
): string => {
  if (!record || typeof record !== 'object') return fallback;

  const rawTextCandidates = [
    record.executionTime,
    record.execution_time,
    record.implementationTime,
    record.implementation_time
  ]
    .filter(value => value !== null && value !== undefined && String(value).trim() !== '')
    .map(value => String(value).trim());

  const primaryText = rawTextCandidates[0] || '';
  const textRange = primaryText
    ? parseRangeText(primaryText)
    : { start: null, end: null, embeddedMonths: null };

  const fieldStart = pickRichestDatePoint([
    record.expectedStartDate,
    record.expected_start_date,
    record.startDate,
    record.start_date,
    record.actualStartDate,
    record.actual_start_date,
    record.startMonth,
    record.start_month,
    record.startYear,
    record.start_year
  ]);

  const fieldEnd = pickRichestDatePoint([
    record.expectedEndDate,
    record.expected_end_date,
    record.endDate,
    record.end_date,
    record.actualEndDate,
    record.actual_end_date,
    record.endMonth,
    record.end_month,
    record.endYear,
    record.end_year
  ]);

  const fieldDuration = [
    record.actualDuration,
    record.actual_duration,
    record.durationMonths,
    record.duration_months,
    record.duration,
    record.months
  ]
    .map(value => extractDurationMonths(value, true))
    .find((value): value is number => value !== null) ?? null;

  const hasTextRange = Boolean(textRange.start && textRange.end);
  const hasFieldRange = Boolean(fieldStart && fieldEnd);

  let chosenStart: ParsedDatePoint | null = null;
  let chosenEnd: ParsedDatePoint | null = null;
  let useFieldDuration = true;

  if (hasTextRange && hasFieldRange) {
    const textRank = PRECISION_RANK[textRange.start!.precision] + PRECISION_RANK[textRange.end!.precision];
    const fieldRank = PRECISION_RANK[fieldStart!.precision] + PRECISION_RANK[fieldEnd!.precision];
    const sameYears =
      textRange.start!.year === fieldStart!.year && textRange.end!.year === fieldEnd!.year;

    if (fieldRank > textRank && sameYears) {
      chosenStart = fieldStart;
      chosenEnd = fieldEnd;
    } else {
      chosenStart = textRange.start;
      chosenEnd = textRange.end;
      if (!sameYears) useFieldDuration = false;
    }
  } else if (hasFieldRange) {
    chosenStart = fieldStart;
    chosenEnd = fieldEnd;
  } else if (hasTextRange) {
    chosenStart = textRange.start;
    chosenEnd = textRange.end;
  } else {
    chosenStart = textRange.start ?? fieldStart;
    chosenEnd = textRange.end ?? fieldEnd;
  }

  const explicitMonths = textRange.embeddedMonths ?? (useFieldDuration ? fieldDuration : null);

  if (chosenStart && chosenEnd) {
    const months = explicitMonths ?? calculateDurationMonths(chosenStart, chosenEnd);
    const rangeLabel = `${formatDatePoint(chosenStart)} - ${formatDatePoint(chosenEnd)}`;
    return months ? `${rangeLabel} (${formatMonthsLabel(months)})` : rangeLabel;
  }

  if (primaryText && !isPureDurationText(primaryText)) {
    if (explicitMonths && !/(\d+(?:[.,]\d+)?)\s*(?:th[aá]ng|thg\.?|months?|mos?\b)/i.test(primaryText)) {
      return `${primaryText} (${formatMonthsLabel(explicitMonths)})`;
    }
    return primaryText;
  }

  if (chosenStart) {
    const label = `Từ ${formatDatePoint(chosenStart)}`;
    return explicitMonths ? `${label} (${formatMonthsLabel(explicitMonths)})` : label;
  }

  if (chosenEnd) {
    const label = `Đến ${formatDatePoint(chosenEnd)}`;
    return explicitMonths ? `${label} (${formatMonthsLabel(explicitMonths)})` : label;
  }

  const fallbackMonths = explicitMonths ?? fieldDuration;
  if (fallbackMonths) {
    return formatMonthsLabel(fallbackMonths);
  }

  return fallback;
};

export const getScienceTaskUnits = (record: BaseEntity): string[] =>
  Array.from(new Set([
    record.leadOrganization,
    record.hostOrganization,
    record.ownerName,
    record.proposingOrg,
    record.organization,
    record.managingAgency,
    record.coordinatingOrganization,
    record.workplace
  ].filter(value => typeof value === 'string' && value.trim().length > 0).map(value => String(value).trim())));

export const getScienceTaskUnit = (record: BaseEntity): string =>
  getScienceTaskUnits(record)[0] || '';
