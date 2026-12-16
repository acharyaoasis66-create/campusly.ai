// ============================================================================
// Campusly — Public Unstop Opportunity Collector & Normalizer
//
// Collects publicly listed student opportunities from Unstop's robots.txt-allowed
// public endpoints (`Allow: /api/public/*` in https://unstop.com/robots.txt).
//
// Security & Reliability Guarantees:
//   - Strict outbound host allowlist (ONLY https://unstop.com/api/public/*)
//   - Strict output URL validation (apply/source URLs MUST be https://unstop.com/...)
//   - Strict logo host allowlist (Unstop & Unstop CloudFront CDN only)
//   - Plain-text HTML stripping & entity decoding (zero raw HTML stored)
//   - Never fabricates missing fields (unavailable fields stored as null / '' / [])
//   - Polite request pacing, per-request timeouts, and resilient error recording
// ============================================================================

export type CampuslyOpportunityCategory =
  | 'internship'
  | 'hackathon'
  | 'scholarship'
  | 'job'
  | 'competition'
  | 'workshop'
  | 'campus_event'
  | 'program';

export type WorkMode = '' | 'online' | 'offline' | 'hybrid';
export type ParticipationType = '' | 'individual' | 'team' | 'both';
export type OpportunityStatus = 'open' | 'expired' | 'unavailable';

export interface NormalizedUnstopOpportunity {
  id: string;
  source: 'unstop';
  externalId: string;
  sourceUrl: string;
  dedupeKey: string;
  title: string;
  organization: string;
  category: CampuslyOpportunityCategory;
  description: string;
  eligibility: string;
  eligibleCourses: string[];
  eligibleYears: string[];
  deadline: string;
  deadlineAt: string | null;
  startsAt: string | null;
  endsAt: string | null;
  applyUrl: string;
  logoUrl: string;
  location: string;
  workMode: WorkMode;
  isRemote: boolean;
  rewardText: string;
  participationType: ParticipationType;
  skills: string[];
  status: OpportunityStatus;
  lastVerifiedAt: string;
}

export interface UnstopCategoryFeed {
  unstopSlug: string;
  defaultCategory: CampuslyOpportunityCategory;
  pages: number;
  perPage: number;
}

export interface CollectionError {
  scope: string;
  message: string;
  itemId?: string;
}

export interface UnstopCollectionResult {
  items: NormalizedUnstopOpportunity[];
  discoveredCount: number;
  failedCount: number;
  categoriesSynced: string[];
  errors: CollectionError[];
}

export const UNSTOP_CATEGORY_FEEDS: UnstopCategoryFeed[] = [
  { unstopSlug: 'internships', defaultCategory: 'internship', pages: 2, perPage: 15 },
  { unstopSlug: 'hackathons', defaultCategory: 'hackathon', pages: 2, perPage: 15 },
  { unstopSlug: 'scholarships', defaultCategory: 'scholarship', pages: 2, perPage: 15 },
  { unstopSlug: 'jobs', defaultCategory: 'job', pages: 2, perPage: 15 },
  { unstopSlug: 'competitions', defaultCategory: 'competition', pages: 2, perPage: 15 },
  { unstopSlug: 'quizzes', defaultCategory: 'competition', pages: 1, perPage: 15 },
  { unstopSlug: 'workshops', defaultCategory: 'workshop', pages: 2, perPage: 15 },
  { unstopSlug: 'cultural', defaultCategory: 'campus_event', pages: 2, perPage: 15 },
  { unstopSlug: 'conferences', defaultCategory: 'program', pages: 2, perPage: 15 },
];

const UNSTOP_API_HOST = 'unstop.com';
const ALLOWED_LOGO_HOSTS = new Set([
  'unstop.com',
  'www.unstop.com',
  'd8it4huxumps7.cloudfront.net',
]);

const USER_AGENT = 'CampuslyOpportunitiesSync/1.0 (+https://campusly.app)';
const REQUEST_TIMEOUT_MS = 12_000;
const POLITE_DELAY_MS = 250;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Strips HTML tags, script/style blocks, and decodes common HTML entities
 * into clean, safe plain text. Never preserves raw HTML.
 */
export function stripHtmlToPlainText(raw: unknown, maxLength = 2000): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  let text = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|h5|h6|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ');

  const entities: Record<string, string> = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&rsquo;': "'",
    '&lsquo;': "'",
    '&rdquo;': '"',
    '&ldquo;': '"',
    '&ndash;': '–',
    '&mdash;': '—',
    '&bull;': '•',
    '&rupee;': '₹',
    '&#8377;': '₹',
  };

  text = text.replace(/&[a-zA-Z0-9#]+;/g, (match) => {
    const lower = match.toLowerCase();
    if (entities[lower]) return entities[lower];
    if (lower.startsWith('&#x')) {
      const code = Number.parseInt(lower.slice(3, -1), 16);
      return Number.isFinite(code) && code > 31 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : ' ';
    }
    if (lower.startsWith('&#')) {
      const code = Number.parseInt(lower.slice(2, -1), 10);
      return Number.isFinite(code) && code > 31 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : ' ';
    }
    return ' ';
  });

  text = text
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

export function cleanShortText(raw: unknown, maxLength = 160): string {
  return stripHtmlToPlainText(raw, maxLength).replace(/\s+/g, ' ').trim();
}

export function normalizeDedupeSegment(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 120);
}

export function buildDedupeKey(title: string, organization: string): string {
  const normTitle = normalizeDedupeSegment(title);
  const normOrg = normalizeDedupeSegment(organization || 'unknown');
  return `unstop:${normTitle}::${normOrg}`;
}

/**
 * Validates and canonicalizes an Unstop listing URL.
 * Rejects any non-HTTPS or non-unstop.com URL.
 */
export function buildSafeUnstopListingUrl(seoUrl: unknown, publicUrl: unknown): string {
  const candidates: string[] = [];
  if (typeof seoUrl === 'string' && seoUrl.trim()) {
    candidates.push(seoUrl.trim());
  }
  if (typeof publicUrl === 'string' && publicUrl.trim()) {
    const rel = publicUrl.trim().replace(/^\/+/, '');
    if (rel.startsWith('https://')) {
      candidates.push(rel);
    } else if (!rel.includes('://')) {
      candidates.push(`https://unstop.com/${rel}`);
    }
  }

  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol !== 'https:') continue;
      if (parsed.username || parsed.password) continue;
      if (host !== 'unstop.com' && host !== 'www.unstop.com') continue;
      if (!parsed.pathname || parsed.pathname === '/') continue;
      // Canonicalize to https://unstop.com/<path> without tracking query params or fragments
      return `https://unstop.com${parsed.pathname.replace(/\/+$/, '')}`;
    } catch {
      // Try next candidate
    }
  }
  return '';
}

/**
 * Validates permitted organization logo/image URLs from Unstop/CloudFront.
 */
export function sanitizeUnstopLogoUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return '';
  // Skip broken Unstop icon placeholders like "/color_icons/.svg"
  if (trimmed.endsWith('/.svg') || trimmed.endsWith('/.png')) return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password) return '';
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_LOGO_HOSTS.has(host)) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

export function parseIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('0000-00-00')) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const year = parsed.getUTCFullYear();
  if (year < 2020 || year > 2100) return null;
  return parsed.toISOString();
}

export function formatDeadlineLabel(iso: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function mapUnstopCategory(
  type: unknown,
  subtype: unknown,
  fallback: CampuslyOpportunityCategory,
): CampuslyOpportunityCategory {
  const t = typeof type === 'string' ? type.toLowerCase().trim() : '';
  const st = typeof subtype === 'string' ? subtype.toLowerCase().trim() : '';

  if (st.includes('internship') || t === 'internships') return 'internship';
  if (t === 'hackathons' || st.includes('hackathon') || st.includes('coding_challenge')) {
    return 'hackathon';
  }
  if (t === 'scholarships' || st.includes('scholarship')) return 'scholarship';
  if (t === 'jobs' || st === 'jobs' || st.includes('full_time')) return 'job';
  if (t === 'workshops' || st.includes('workshop') || st.includes('webinar')) return 'workshop';
  if (t === 'cultural' || st.includes('cultural') || st.includes('festival')) {
    return 'campus_event';
  }
  if (t === 'conferences' || st.includes('conference') || st.includes('fellowship')) {
    return 'program';
  }
  if (t === 'competitions' || t === 'quizzes' || st.includes('quiz') || st.includes('case')) {
    return 'competition';
  }
  return fallback;
}

function currencySymbol(currencyCode?: unknown, currencyIcon?: unknown): string {
  const code = typeof currencyCode === 'string' ? currencyCode.toUpperCase().trim() : '';
  const icon = typeof currencyIcon === 'string' ? currencyIcon.toLowerCase().trim() : '';
  if (code === 'INR' || icon.includes('rupee') || icon.includes('inr')) return '₹';
  if (code === 'USD' || icon.includes('dollar') || icon.includes('usd')) return '$';
  if (code === 'EUR' || icon.includes('euro') || icon.includes('eur')) return '€';
  if (code === 'GBP' || icon.includes('pound') || icon.includes('gbp')) return '£';
  return code ? `${code} ` : '₹';
}

function formatMoneyAmount(amount: number, symbol: string): string {
  const rounded = Math.round(amount);
  const locale = symbol === '₹' ? 'en-IN' : 'en-US';
  return `${symbol}${rounded.toLocaleString(locale)}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractRewardText(item: Record<string, any>): string {
  // 1. Check job/internship stipend or salary
  const jd = item.jobDetail;
  if (jd && typeof jd === 'object' && !jd.not_disclosed) {
    const showSalary = jd.show_salary === 1 || jd.show_salary === true || jd.paid_unpaid === 'paid';
    const minSal = Number(jd.min_salary);
    const maxSal = Number(jd.max_salary);
    if (showSalary && (Number.isFinite(minSal) && minSal > 0 || Number.isFinite(maxSal) && maxSal > 0)) {
      const sym = currencySymbol(jd.currencyCode, jd.currency);
      const payInRaw = typeof jd.pay_in === 'string' ? jd.pay_in.toLowerCase() : '';
      const suffix =
        payInRaw.includes('month')
          ? '/month'
          : payInRaw.includes('year') || payInRaw.includes('annual')
            ? '/year'
            : payInRaw.includes('week')
              ? '/week'
              : '';
      if (minSal > 0 && maxSal > 0 && maxSal !== minSal) {
        return `${formatMoneyAmount(minSal, sym)} – ${formatMoneyAmount(maxSal, sym)}${suffix}`;
      }
      const single = maxSal > 0 ? maxSal : minSal;
      return `${formatMoneyAmount(single, sym)}${suffix}`;
    }
    if (jd.paid_unpaid === 'unpaid') {
      return 'Unpaid';
    }
  }

  // 2. Check competition/hackathon/scholarship cash prizes
  if (Array.isArray(item.prizes) && item.prizes.length > 0) {
    let totalCash = 0;
    let sym = '₹';
    let hasPpo = false;
    let hasPpi = false;
    for (const prize of item.prizes) {
      if (!prize || typeof prize !== 'object') continue;
      const cash = Number(prize.cash);
      if (Number.isFinite(cash) && cash > 0) {
        totalCash += cash;
        sym = currencySymbol(prize.currencyCode, prize.currency);
      }
      if (prize.pre_placement_opportunity) hasPpo = true;
      if (prize.pre_placement_internship) hasPpi = true;
    }
    const parts: string[] = [];
    if (totalCash > 0) {
      parts.push(`${formatMoneyAmount(totalCash, sym)} in prizes`);
    }
    if (hasPpo) parts.push('PPO');
    else if (hasPpi) parts.push('PPI');
    if (parts.length > 0) return parts.join(' • ');
  }

  return '';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractLocationAndMode(item: Record<string, any>): {
  location: string;
  workMode: WorkMode;
  isRemote: boolean;
} {
  const region = typeof item.region === 'string' ? item.region.toLowerCase().trim() : '';
  const jobType =
    typeof item.jobDetail?.type === 'string' ? item.jobDetail.type.toLowerCase().trim() : '';

  let workMode: WorkMode = '';
  if (
    jobType.includes('hybrid') ||
    region.includes('hybrid')
  ) {
    workMode = 'hybrid';
  } else if (
    jobType.includes('in_office') ||
    jobType.includes('office') ||
    jobType.includes('onsite') ||
    region === 'offline'
  ) {
    workMode = 'offline';
  } else if (
    jobType.includes('remote') ||
    jobType.includes('wfh') ||
    jobType.includes('work_from_home') ||
    region === 'online'
  ) {
    workMode = 'online';
  }

  const locationParts: string[] = [];

  if (Array.isArray(item.jobDetail?.locations)) {
    for (const loc of item.jobDetail.locations) {
      const cleaned = cleanShortText(loc, 60);
      if (cleaned && !locationParts.includes(cleaned)) locationParts.push(cleaned);
    }
  }

  if (locationParts.length === 0 && Array.isArray(item.locations)) {
    for (const loc of item.locations) {
      if (!loc || typeof loc !== 'object') continue;
      const city = cleanShortText(loc.city, 40);
      const state = cleanShortText(loc.state, 40);
      const country = cleanShortText(loc.country, 40);
      const formatted = [city, state || country].filter(Boolean).join(', ');
      if (formatted && !locationParts.includes(formatted)) locationParts.push(formatted);
    }
  }

  if (locationParts.length === 0 && item.address_with_country_logo && typeof item.address_with_country_logo === 'object') {
    const addr = item.address_with_country_logo;
    const city = cleanShortText(addr.city, 40);
    const state = cleanShortText(addr.state, 40);
    const country =
      typeof addr.country === 'object' && addr.country !== null
        ? cleanShortText(addr.country.name, 40)
        : cleanShortText(addr.country, 40);
    const formatted = [city, state, country].filter(Boolean).slice(0, 2).join(', ');
    if (formatted) locationParts.push(formatted);
  }

  const isRemote = workMode === 'online' || workMode === 'hybrid';
  let location = locationParts.slice(0, 2).join(' · ');
  if (!location && workMode === 'online') {
    location = 'Online';
  }

  return { location: location.slice(0, 120), workMode, isRemote };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractEligibility(item: Record<string, any>): {
  eligibility: string;
  eligibleCourses: string[];
  eligibleYears: string[];
} {
  const coursesSet = new Set<string>();
  const yearsSet = new Set<string>();
  const summaryParts: string[] = [];

  if (Array.isArray(item.filters)) {
    for (const f of item.filters) {
      if (!f || typeof f !== 'object') continue;
      if (f.type === 'eligible' && typeof f.name === 'string') {
        const name = cleanShortText(f.name, 60);
        if (name) coursesSet.add(name);
      }
    }
  }

  const rawElig = item.regnRequirements?.eligibility;
  if (typeof rawElig === 'string' && rawElig.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawElig) as Record<string, unknown>;
      const yearArrays = [
        parsed.studentPassoutYearsSelected,
        parsed.fresherPassoutYearsSelected,
      ];
      for (const arr of yearArrays) {
        if (!Array.isArray(arr)) continue;
        for (const y of arr) {
          const val = String(y).trim();
          if (val && val.toLowerCase() !== 'all') {
            yearsSet.add(val);
          }
        }
      }
      if (Array.isArray(parsed.experience)) {
        const expVals = parsed.experience
          .map((e) => cleanShortText(e, 30))
          .filter((e) => e && e.toLowerCase() !== 'all');
        if (expVals.length > 0) {
          summaryParts.push(`Experience: ${expVals.slice(0, 3).join(', ')}`);
        }
      }
      if (Array.isArray(parsed.sector)) {
        const sectors = parsed.sector
          .map((s) => cleanShortText(s, 30))
          .filter(Boolean)
          .map((s) => s.charAt(0).toUpperCase() + s.slice(1));
        if (sectors.length > 0 && coursesSet.size === 0) {
          summaryParts.push(sectors.join(', '));
        }
      }
    } catch {
      // Ignore malformed eligibility JSON safely
    }
  }

  const eligibleCourses = Array.from(coursesSet).slice(0, 10);
  const eligibleYears = Array.from(yearsSet).slice(0, 8);

  if (eligibleCourses.length > 0) {
    summaryParts.unshift(eligibleCourses.slice(0, 4).join(', '));
  }
  if (eligibleYears.length > 0) {
    summaryParts.push(`Graduating: ${eligibleYears.join(', ')}`);
  }

  return {
    eligibility: summaryParts.join(' • ').slice(0, 300),
    eligibleCourses,
    eligibleYears,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractParticipationType(item: Record<string, any>): ParticipationType {
  const minTeam = Number(item.regnRequirements?.min_team_size);
  const maxTeam = Number(item.regnRequirements?.max_team_size);
  if (!Number.isFinite(minTeam) || !Number.isFinite(maxTeam) || maxTeam <= 0) {
    return '';
  }
  if (minTeam <= 1 && maxTeam === 1) return 'individual';
  if (minTeam > 1 && maxTeam >= minTeam) return 'team';
  if (minTeam <= 1 && maxTeam > 1) return 'both';
  return '';
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractSkills(item: Record<string, any>): string[] {
  const skills = new Set<string>();
  if (Array.isArray(item.required_skills)) {
    for (const s of item.required_skills) {
      if (!s || typeof s !== 'object') continue;
      const name = cleanShortText(s.skill_name || s.skill, 50);
      if (name) skills.add(name);
    }
  }
  if (Array.isArray(item.tags)) {
    for (const t of item.tags) {
      const name =
        typeof t === 'string'
          ? cleanShortText(t, 50)
          : t && typeof t === 'object'
            ? cleanShortText(t.name || t.tag, 50)
            : '';
      if (name) skills.add(name);
    }
  }
  return Array.from(skills).slice(0, 12);
}

/**
 * Normalizes and validates one raw public Unstop listing object.
 * Returns null if required fields (id, title, valid https://unstop.com URL) are missing.
 */
export function normalizeUnstopItem(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw: Record<string, any>,
  defaultCategory: CampuslyOpportunityCategory,
  verifiedAtIso: string,
): NormalizedUnstopOpportunity | null {
  if (!raw || typeof raw !== 'object') return null;

  const rawId = raw.id;
  if (rawId === undefined || rawId === null || String(rawId).trim() === '') return null;
  const externalId = String(rawId).trim();

  const title = cleanShortText(raw.title, 160);
  if (!title || title.length < 3) return null;

  const sourceUrl = buildSafeUnstopListingUrl(raw.seo_url, raw.public_url);
  if (!sourceUrl) return null;

  const organization = cleanShortText(raw.organisation?.name, 120);
  const category = mapUnstopCategory(raw.type, raw.subtype, defaultCategory);
  const description = stripHtmlToPlainText(raw.details, 2000);

  const startsAt =
    parseIsoDate(raw.start_date) || parseIsoDate(raw.regnRequirements?.start_regn_dt);
  const endsAt = parseIsoDate(raw.end_date);
  const deadlineAt =
    parseIsoDate(raw.regnRequirements?.end_regn_dt) || endsAt;
  const deadline = formatDeadlineLabel(deadlineAt);

  const { location, workMode, isRemote } = extractLocationAndMode(raw);
  const { eligibility, eligibleCourses, eligibleYears } = extractEligibility(raw);
  const rewardText = extractRewardText(raw);
  const participationType = extractParticipationType(raw);
  const skills = extractSkills(raw);

  const logoUrl =
    sanitizeUnstopLogoUrl(raw.logoUrl2) ||
    sanitizeUnstopLogoUrl(raw.organisation?.logoUrl2) ||
    sanitizeUnstopLogoUrl(raw.organisation?.logoUrl);

  const nowMs = Date.parse(verifiedAtIso);
  const rawStatus = typeof raw.status === 'string' ? raw.status.toUpperCase() : '';
  const isDeadlinePast = Boolean(deadlineAt && Date.parse(deadlineAt) < nowMs);
  const isRegnClosed = raw.regn_open === 0 || raw.regn_open === false;
  const status: OpportunityStatus =
    isDeadlinePast || isRegnClosed || (rawStatus && rawStatus !== 'LIVE')
      ? 'expired'
      : 'open';

  return {
    id: `unstop_${externalId}`,
    source: 'unstop',
    externalId,
    sourceUrl,
    dedupeKey: buildDedupeKey(title, organization),
    title,
    organization,
    category,
    description,
    eligibility,
    eligibleCourses,
    eligibleYears,
    deadline,
    deadlineAt,
    startsAt,
    endsAt,
    applyUrl: sourceUrl,
    logoUrl,
    location,
    workMode,
    isRemote,
    rewardText,
    participationType,
    skills,
    status,
    lastVerifiedAt: verifiedAtIso,
  };
}

function assertAllowedUnstopApiUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS requests are permitted.');
  }
  if (parsed.hostname.toLowerCase() !== UNSTOP_API_HOST) {
    throw new Error(`Disallowed outbound host: ${parsed.hostname}`);
  }
  if (!parsed.pathname.startsWith('/api/public/')) {
    throw new Error(`Disallowed Unstop path outside robots.txt /api/public/* allowlist: ${parsed.pathname}`);
  }
  return parsed;
}

async function fetchUnstopJson(url: string, attempt = 1): Promise<{ status: number; json: unknown }> {
  const safeUrl = assertAllowedUnstopApiUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
    });

    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      const retryAfterSec = Number(res.headers.get('retry-after'));
      const waitMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0 && retryAfterSec <= 5
          ? retryAfterSec * 1000
          : 1200;
      await sleep(waitMs);
      return fetchUnstopJson(url, attempt + 1);
    }

    if (!res.ok) {
      return { status: res.status, json: null };
    }

    const json = await res.json();
    return { status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Collects currently open opportunities across Unstop's public listing categories.
 * Deduplicates in-memory across overlapping Unstop feeds before returning.
 */
export async function collectPublicUnstopOpportunities(
  feeds: UnstopCategoryFeed[] = UNSTOP_CATEGORY_FEEDS,
): Promise<UnstopCollectionResult> {
  const verifiedAtIso = new Date().toISOString();
  const byExternalId = new Map<string, NormalizedUnstopOpportunity>();
  const bySourceUrl = new Set<string>();
  const byDedupeKey = new Set<string>();
  const errors: CollectionError[] = [];
  const categoriesSynced = new Set<string>();
  let discoveredCount = 0;
  let failedCount = 0;

  for (const feed of feeds) {
    let feedSucceeded = false;

    for (let page = 1; page <= feed.pages; page += 1) {
      const endpoint =
        `https://unstop.com/api/public/opportunity/search-result` +
        `?opportunity=${encodeURIComponent(feed.unstopSlug)}` +
        `&page=${page}&per_page=${feed.perPage}&oppstatus=open`;

      try {
        const { status, json } = await fetchUnstopJson(endpoint);
        if (status !== 200 || !json || typeof json !== 'object') {
          failedCount += 1;
          errors.push({
            scope: `${feed.unstopSlug}:page-${page}`,
            message: `Unstop public listing returned HTTP ${status}`,
          });
          break;
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const list = (json as any)?.data?.data;
        if (!Array.isArray(list)) {
          failedCount += 1;
          errors.push({
            scope: `${feed.unstopSlug}:page-${page}`,
            message: 'Unexpected Unstop listing response structure.',
          });
          break;
        }

        feedSucceeded = true;
        if (list.length === 0) break;

        for (const rawItem of list) {
          discoveredCount += 1;
          try {
            const normalized = normalizeUnstopItem(rawItem, feed.defaultCategory, verifiedAtIso);
            if (!normalized) {
              failedCount += 1;
              errors.push({
                scope: feed.unstopSlug,
                itemId: rawItem?.id ? String(rawItem.id) : undefined,
                message: 'Skipped listing missing required title, ID, or valid Unstop URL.',
              });
              continue;
            }

            // In-memory deduplication across overlapping Unstop categories
            if (
              byExternalId.has(normalized.externalId) ||
              bySourceUrl.has(normalized.sourceUrl) ||
              byDedupeKey.has(normalized.dedupeKey)
            ) {
              continue;
            }

            byExternalId.set(normalized.externalId, normalized);
            bySourceUrl.add(normalized.sourceUrl);
            byDedupeKey.add(normalized.dedupeKey);
          } catch (itemErr) {
            failedCount += 1;
            errors.push({
              scope: feed.unstopSlug,
              itemId: rawItem?.id ? String(rawItem.id) : undefined,
              message: itemErr instanceof Error ? itemErr.message : 'Extraction error',
            });
          }
        }

        // Stop paginating early if this was the last page
        if (list.length < feed.perPage) break;
      } catch (err) {
        failedCount += 1;
        errors.push({
          scope: `${feed.unstopSlug}:page-${page}`,
          message: err instanceof Error ? err.message : 'Network error fetching Unstop page',
        });
        break;
      }

      await sleep(POLITE_DELAY_MS);
    }

    if (feedSucceeded) {
      categoriesSynced.add(feed.defaultCategory);
    }
  }

  return {
    items: Array.from(byExternalId.values()),
    discoveredCount,
    failedCount,
    categoriesSynced: Array.from(categoriesSynced),
    errors: errors.slice(0, 40),
  };
}

/**
 * Re-verifies a previously imported Unstop listing directly via Unstop's public
 * detail endpoint (`Allow: /api/public/*`). Returns 'error' on network/rate-limit
 * issues so transient outages NEVER wrongly expire a live opportunity.
 */
export async function verifyUnstopListingStatus(
  externalId: string,
  nowIso = new Date().toISOString(),
): Promise<{
  outcome: 'open' | 'expired' | 'unavailable' | 'error';
  deadlineAt?: string | null;
  deadline?: string;
  reason?: string;
}> {
  if (!/^\d+$/.test(externalId)) {
    return { outcome: 'error', reason: 'Invalid externalId format' };
  }

  const endpoint = `https://unstop.com/api/public/competition/${encodeURIComponent(externalId)}`;
  try {
    const { status, json } = await fetchUnstopJson(endpoint);
    if (status === 404 || status === 410) {
      return { outcome: 'unavailable', reason: `HTTP ${status}` };
    }
    if (status !== 200 || !json || typeof json !== 'object') {
      return { outcome: 'error', reason: `HTTP ${status}` };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const comp = (json as any)?.data?.competition;
    if (!comp || typeof comp !== 'object') {
      return { outcome: 'unavailable', reason: 'Listing no longer present in Unstop response' };
    }

    const deadlineAt =
      parseIsoDate(comp.regnRequirements?.end_regn_dt) || parseIsoDate(comp.end_date);
    const deadline = formatDeadlineLabel(deadlineAt);
    const rawStatus = typeof comp.status === 'string' ? comp.status.toUpperCase() : '';
    const isPast = Boolean(deadlineAt && Date.parse(deadlineAt) < Date.parse(nowIso));
    const isClosed = comp.regn_open === 0 || comp.regn_open === false || (rawStatus && rawStatus !== 'LIVE');

    if (isPast || isClosed) {
      return { outcome: 'expired', deadlineAt, deadline };
    }

    return { outcome: 'open', deadlineAt, deadline };
  } catch (err) {
    return {
      outcome: 'error',
      reason: err instanceof Error ? err.message : 'Verification request failed',
    };
  }
}

function sameStringArray(a: unknown, b: string[]): boolean {
  const arrA = Array.isArray(a) ? a.map(String) : [];
  if (arrA.length !== b.length) return false;
  for (let i = 0; i < arrA.length; i += 1) {
    if (arrA[i] !== b[i]) return false;
  }
  return true;
}

function sameNullableIso(a: unknown, b: string | null): boolean {
  const isoA = parseIsoDate(a);
  return isoA === b;
}

/**
 * Returns true ONLY when meaningful opportunity data actually changed,
 * ensuring idempotent re-runs report 0 spurious updates.
 */
export function hasOpportunityChanged(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  existingRow: Record<string, any>,
  incoming: NormalizedUnstopOpportunity,
): boolean {
  return (
    (existingRow.title || '') !== incoming.title ||
    (existingRow.organization || '') !== incoming.organization ||
    (existingRow.category || '') !== incoming.category ||
    (existingRow.description || '') !== incoming.description ||
    (existingRow.eligibility || '') !== incoming.eligibility ||
    (existingRow.deadline || '') !== incoming.deadline ||
    (existingRow.apply_url || '') !== incoming.applyUrl ||
    (existingRow.source_url || '') !== incoming.sourceUrl ||
    (existingRow.logo_url || '') !== incoming.logoUrl ||
    (existingRow.location || '') !== incoming.location ||
    Boolean(existingRow.is_remote) !== incoming.isRemote ||
    (existingRow.work_mode || '') !== incoming.workMode ||
    (existingRow.reward_text || '') !== incoming.rewardText ||
    (existingRow.participation_type || '') !== incoming.participationType ||
    (existingRow.status || 'open') !== incoming.status ||
    !sameNullableIso(existingRow.deadline_at, incoming.deadlineAt) ||
    !sameNullableIso(existingRow.starts_at, incoming.startsAt) ||
    !sameNullableIso(existingRow.ends_at, incoming.endsAt) ||
    !sameStringArray(existingRow.eligible_courses, incoming.eligibleCourses) ||
    !sameStringArray(existingRow.eligible_years, incoming.eligibleYears) ||
    !sameStringArray(existingRow.skills, incoming.skills)
  );
}

/**
 * Converts a normalized opportunity into a parameterized DB column payload.
 */
export function toOpportunityDbRow(item: NormalizedUnstopOpportunity) {
  return {
    id: item.id,
    source: item.source,
    external_id: item.externalId,
    source_url: item.sourceUrl,
    dedupe_key: item.dedupeKey,
    title: item.title,
    organization: item.organization,
    category: item.category,
    description: item.description,
    eligibility: item.eligibility,
    eligible_courses: item.eligibleCourses,
    eligible_years: item.eligibleYears,
    deadline: item.deadline,
    deadline_at: item.deadlineAt,
    starts_at: item.startsAt,
    ends_at: item.endsAt,
    apply_url: item.applyUrl,
    logo_url: item.logoUrl,
    location: item.location,
    work_mode: item.workMode,
    is_remote: item.isRemote,
    reward_text: item.rewardText,
    participation_type: item.participationType,
    skills: item.skills,
    status: item.status,
    is_sample_listing: false,
    creator_id: null,
    last_verified_at: item.lastVerifiedAt,
    consecutive_misses: 0,
    updated_at: item.lastVerifiedAt,
  };
}
