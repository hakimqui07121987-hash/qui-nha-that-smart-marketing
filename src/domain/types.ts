// Mô hình dữ liệu logic theo mục 5 của đặc tả (bản DEMO, lưu trong trình duyệt).
// Mọi thời gian lưu dạng ISO UTC; hiển thị theo Asia/Ho_Chi_Minh. Tiền VND là số nguyên.

export type ISO = string;
export type WorkspaceMode = 'DEMO' | 'LIVE';

export type PropertyStatus = 'DRAFT' | 'STAGING' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'STALE' | 'STOPPED' | 'ARCHIVED';
export type StopReason = 'DEPOSITED' | 'SOLD' | 'STOPPED';

export interface PriceHistoryItem { revision: number; priceVnd: number | null; at: ISO; verified: boolean }

export interface Property {
  id: string;
  workspaceId: string;
  crmPropertyId: string | null;
  code: string;
  title: string;
  area: string; // phường/khu vực
  propertyType: string; // nhà phố, nhà hẻm xe hơi, đất thổ cư...
  priceVnd: number | null;
  landM2: number | null;
  floorM2: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  floors: number | null;
  alleyMinM: number | null;
  condition: string;
  drawbacks: string;
  legalSummary: string;
  publicLocation: string;
  tags: string[];
  status: PropertyStatus;
  stopReason?: StopReason;
  crmRevision: number;
  revision: number;
  source: 'CRM' | 'IMPORT' | 'AI_EXTRACT' | 'MANUAL' | 'SEED';
  priceHistory: PriceHistoryItem[];
  coverAssetId: string | null;
  mergedInto?: string;
  createdAt: ISO;
  updatedAt: ISO;
}

export interface PropertySnapshot {
  id: string;
  propertyId: string;
  revision: number;
  facts: PublicFacts;
  createdAt: ISO;
}

export interface PublicFacts {
  code: string;
  title: string;
  area: string;
  propertyType: string;
  priceVnd: number | null;
  landM2: number | null;
  floorM2: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  floors: number | null;
  alleyMinM: number | null;
  condition: string;
  drawbacks: string;
  legalSummary: string;
  publicLocation: string;
}

export interface PropertyPrivate {
  propertyId: string;
  exactAddress: string;
  ownerRef: string;
  internalNote: string;
  internalPriceVnd: number | null;
}

export type VerificationItemKey = 'owner_consent' | 'price' | 'availability' | 'survey' | 'real_photos' | 'legal_review' | 'drawbacks';
export type VerificationResult = 'PASS' | 'PENDING' | 'FAIL';

export interface VerificationRecord {
  id: string;
  propertyId: string;
  revision: number;
  itemKey: VerificationItemKey;
  result: VerificationResult;
  severity?: 'NORMAL' | 'CRITICAL';
  evidenceRef: string; // tham chiếu bằng chứng riêng tư
  verifiedBy: string;
  verifiedAt: ISO;
  expiresAt: ISO;
  note: string;
  invalidatedAt: ISO | null;
  invalidatedReason?: string;
}

export interface ImportRow {
  rowNumber: number;
  raw: Record<string, string>;
  normalized: Partial<Property> | null;
  errors: string[];
  duplicateOf?: string; // property id cùng CRM ID / mã
}

export interface ImportBatch {
  id: string;
  sourceType: 'CSV' | 'XLSX' | 'TEXT';
  filename: string;
  mapping: Record<string, string>;
  headers: string[];
  rows: ImportRow[];
  status: 'PREVIEW' | 'COMMITTED';
  createdAt: ISO;
  committedAt?: ISO;
  result?: { created: number; updated: number; errors: number; duplicateCases: number };
}

export interface DuplicateCase {
  id: string;
  candidateA: string;
  candidateB: string;
  score: number;
  reasons: string[];
  decision: 'PENDING' | 'MERGED' | 'NOT_DUPLICATE';
  decidedAt?: ISO;
  createdAt: ISO;
}

export type AssetStatus = 'UPLOADING' | 'QUARANTINED' | 'REVIEW_REQUIRED' | 'APPROVED' | 'REJECTED' | 'STALE';
export type RightsStatus = 'OWNED' | 'OWNER_CONSENT' | 'DEMO_SAMPLE' | 'UNKNOWN' | 'NO_RIGHTS';

export interface Asset {
  id: string;
  propertyId: string;
  type: 'IMAGE' | 'VIDEO' | 'LOGO';
  blobKey: string | null; // khóa IndexedDB (private)
  sha256: string;
  mime: string;
  width: number | null;
  height: number | null;
  bytes: number;
  durationMs: number | null;
  filename: string;
  source: string;
  capturedAt: string | null;
  rightsStatus: RightsStatus;
  realPhotoProof: 'VERIFIED' | 'UNVERIFIED';
  privacyFlags: string[]; // cảnh báo riêng tư phát hiện
  privacyReviewed: boolean;
  status: AssetStatus;
  parentId: string | null;
  transform: { kind: 'crop' | 'watermark' | 'cover' | 'redact'; ratio?: string; width?: number; height?: number; detail?: string } | null;
  snapshotRevision: number | null; // nếu overlay dữ kiện
  sampleFlag?: boolean; // ảnh mẫu/chữ tạm
  order: number;
  thumbDataUrl?: string;
  createdAt: ISO;
}

export type ChannelKind =
  | 'facebook_page' | 'facebook_group' | 'facebook_personal'
  | 'zalo_personal' | 'zalo_group' | 'zalo_oa'
  | 'tiktok' | 'youtube' | 'website' | 'classifieds';

export type ContentPurpose = 'SALE' | 'OWNER_ACQUISITION' | 'KNOWLEDGE';
export type ContentStatus = 'DRAFT' | 'REVIEW_PENDING' | 'APPROVED' | 'SUPERSEDED' | 'REJECTED' | 'ARCHIVED';

export interface VideoScene { title: string; start: number; end: number; shot: string; voiceover: string; subtitle: string; footageStatus: 'CO_SAN' | 'CAN_QUAY' }
export interface VideoScript {
  kind: 'tiktok' | 'youtube_shorts' | 'youtube_long';
  durationSec: number;
  hook: string;
  scenes: VideoScene[];
  chapters?: { at: string; title: string }[];
  description?: string;
  cta: string;
  requiredFootage: string[];
  checks: string[];
}

export interface WebsiteMeta { slug: string; metaTitle: string; metaDescription: string; markdown: string }

export interface Content {
  id: string;
  code: string;
  purpose: ContentPurpose;
  propertyId: string | null;
  channelKind: ChannelKind;
  audience: string;
  variantOf: string | null;
  variantStyle: string;
  locked: boolean;
  createdAt: ISO;
  updatedAt: ISO;
}

export interface ContentVersion {
  id: string;
  contentId: string;
  versionNo: number;
  snapshotRevision: number | null;
  title: string;
  body: string;
  hashtags: string[];
  headlines: string[];
  script: VideoScript | null;
  website: WebsiteMeta | null;
  assetIds: string[];
  coverAssetId: string | null;
  usedFactIds: string[];
  missingFields: string[];
  warnings: string[];
  status: ContentStatus;
  stale: boolean;
  contentHash: string;
  aiRunId: string | null;
  rejectReason?: string;
  createdAt: ISO;
}

export interface ValidationIssue { severity: 'BLOCK' | 'WARN'; code: string; field: string; expected?: string; actual?: string; reason: string }
export interface ValidationResult { ok: boolean; issues: ValidationIssue[]; digest: string; checkedAt: ISO }

export interface Approval {
  id: string;
  contentVersionId: string;
  contentHash: string;
  snapshotRevision: number | null;
  assetIds: string[];
  scopeTargetIds: string[];
  validationDigest: string;
  status: 'ACTIVE' | 'REVOKED';
  revokedReason?: string;
  decidedAt: ISO;
  actor: string;
  expiresAt: ISO;
}

export type TargetMode = 'MANUAL' | 'MOCK' | 'API';
export interface ChannelTarget {
  id: string;
  platform: ChannelKind;
  mode: TargetMode;
  displayName: string;
  url: string;
  area: string;
  rules: string;
  capabilities: { publish: boolean; edit: boolean; delete: boolean; metrics: boolean };
  verifiedAt: ISO | null;
  tokenStatus: 'NONE' | 'VALID' | 'EXPIRED' | 'REVOKED';
  maxPerDay: number;
  cooldownMinutes: number;
  active: boolean;
  createdAt: ISO;
}

export type JobState =
  | 'PLANNED' | 'READY' | 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'UNKNOWN'
  | 'HOLD' | 'CANCELLED' | 'MANUAL_PENDING' | 'MANUAL_CONFIRMED' | 'MOCK_SUCCEEDED';

export interface JobAttempt { id: string; at: ISO; outcome: string; code: string; safeMessage: string; correlationId: string }

export interface PublishJob {
  id: string;
  code: string;
  contentVersionId: string;
  approvalId: string;
  targetId: string;
  propertyId: string | null;
  scheduledAt: ISO;
  mode: TargetMode;
  state: JobState;
  snapshotRevision: number | null;
  idempotencyKey: string;
  batchId: string | null;
  attempts: JobAttempt[];
  attemptCount: number;
  nextAttemptAt: ISO | null;
  errorCode: string | null;
  safeMessage: string | null;
  retryable: boolean;
  holdReason: string | null;
  cancelReason: string | null;
  remoteId: string | null;
  mockScenario: 'SUCCESS' | 'RATE_LIMIT' | 'AUTH' | 'TIMEOUT';
  notifiedAt: ISO | null;
  createdAt: ISO;
  updatedAt: ISO;
}

export type PostStatus = 'ACTIVE' | 'PENDING_EVIDENCE' | 'NEEDS_UPDATE' | 'NEEDS_REMOVAL' | 'UPDATED' | 'REMOVED' | 'UNKNOWN';
export interface PostEvent { at: ISO; type: string; detail: string; actor: string }
export interface Post {
  id: string;
  code: string;
  jobId: string;
  propertyId: string | null;
  targetId: string;
  contentVersionId: string;
  mode: TargetMode;
  remoteId: string | null;
  url: string | null;
  confirmationType: 'MANUAL' | 'API' | 'MOCK';
  confirmedAt: ISO;
  snapshot: { title: string; priceVnd: number | null; revision: number | null; body: string };
  status: PostStatus;
  events: PostEvent[]; // append-only
  createdAt: ISO;
}

export type TaskType = 'PRICE_CHANGE' | 'EXPIRED' | 'STOP' | 'REPLY' | 'CARE' | 'VIEW' | 'RECONCILE' | 'STRATEGY';
export interface Task {
  id: string;
  entityType: 'property' | 'post' | 'job' | 'lead' | 'strategy';
  entityId: string;
  type: TaskType;
  title: string;
  status: 'OPEN' | 'DONE' | 'DISMISSED';
  priority: 'HIGH' | 'NORMAL' | 'LOW';
  dueAt: ISO | null;
  dedupeKey: string;
  resolutionEvidence: string | null;
  createdAt: ISO;
  completedAt?: ISO;
}

export type LeadStage = 'NEW' | 'QUALIFIED' | 'ACTIVE' | 'FOLLOW_UP' | 'VIEWING' | 'CLOSED' | 'LOST';
export type Temperature = 'HOT' | 'WARM' | 'COLD';
export type SyncStatus = 'PENDING' | 'SUCCESS' | 'CONFLICT' | 'FAILED' | 'MANUAL_REQUIRED';
export interface Lead {
  id: string;
  code: string;
  alias: string;
  contactCipher: string | null; // demo: mã hóa nhẹ, không hiển thị công khai
  contactHash: string | null;
  consentAt: ISO | null;
  consentSource: string;
  source: ChannelKind | 'walk_in' | 'referral' | 'other';
  postId: string | null;
  propertyId: string | null;
  budgetVnd: number | null;
  areaWanted: string;
  bedroomsWanted: number | null;
  readiness: 'READY_TO_VIEW' | 'RESEARCHING' | 'JUST_BROWSING' | 'UNKNOWN';
  financeFit: 'YES' | 'NO' | 'UNKNOWN';
  timeline: string;
  note: string;
  stage: LeadStage;
  temperature: Temperature | null;
  temperatureReason: string;
  suggestedTemperature?: Temperature;
  crmCustomerId: string | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  firstTouchAt: ISO;
  lastTouchAt: ISO;
  createdAt: ISO;
}

export interface Followup {
  id: string;
  leadId: string;
  type: 'CALL' | 'CONSULT' | 'VIEWING' | 'OTHER';
  dueAt: ISO;
  status: 'OPEN' | 'DONE' | 'RESCHEDULED';
  note: string;
  crmLinked: boolean;
  log: { at: ISO; text: string }[];
  createdAt: ISO;
}

export interface MetricSnapshot {
  id: string;
  postId: string;
  metric: 'views' | 'interactions' | 'clicks' | 'leads';
  kind: 'CUMULATIVE' | 'PERIOD_DELTA';
  value: number;
  observedAt: ISO;
  source: 'API' | 'MANUAL' | 'MOCK';
}

export interface Cost {
  id: string;
  date: string; // YYYY-MM-DD
  channelKind: ChannelKind;
  campaign: string;
  amountVnd: number;
  receiptRef: string;
  source: string;
  note: string;
  createdAt: ISO;
}

export interface AiRun {
  id: string;
  kind: string;
  provider: 'TEMPLATE_FALLBACK';
  promptVersion: string;
  inputDigest: string;
  safetyFlags: string[];
  latencyMs: number;
  createdAt: ISO;
}

export interface AuditEntry { id: string; at: ISO; actor: string; action: string; resource: string; detail: string; correlationId: string }
export interface OutboxEvent { id: string; type: string; aggregateId: string; revision: number | null; payload: Record<string, unknown>; createdAt: ISO; publishedAt: ISO | null }
export interface Notification { id: string; at: ISO; text: string; link: string; read: boolean }

export interface BrandConfig {
  name: string;
  slogan: string;
  publicPhone: string;
  publicEmail: string;
  approvedLogoAssetId: string | null;
  watermarkPosition: 'BOTTOM_RIGHT' | 'BOTTOM_LEFT' | 'TOP_RIGHT' | 'TOP_LEFT' | 'CENTER';
  watermarkOpacity: number;
  watermarkScale: number;
  verificationDays: number;
  monthlyBudgetVnd: number;
  hashtagCount: number;
  priorityWeights: { segment: number; freshness: number; demand: number; photos: number; readiness: number };
}

export interface CrmSourceRecord {
  crmPropertyId: string;
  revision: number;
  code: string;
  title: string;
  area: string;
  propertyType: string;
  priceVnd: number | null;
  landM2: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  floors: number | null;
  alleyMinM: number | null;
  condition: string;
  drawbacks: string;
  legalSummary: string;
  publicLocation: string;
  availability: 'AVAILABLE' | 'DEPOSITED' | 'SOLD';
}

export interface SavedFilter { id: string; name: string; query: PropertyQuery }
export interface PropertyQuery {
  text?: string;
  areas?: string[];
  types?: string[];
  priceMin?: number | null;
  priceMax?: number | null;
  alleyMin?: number | null;
  landMin?: number | null;
  status?: string;
  tag?: string;
}

export interface VideoJob {
  id: string;
  assetId: string;
  storyboard: string;
  trimStart: number;
  trimEnd: number;
  subtitles: { start: number; end: number; text: string }[];
  state: 'QUEUED' | 'RUNNING' | 'PREVIEW_READY' | 'FAILED' | 'CANCELLED';
  subtitlesConfirmed: boolean;
  retryOf: string | null;
  error: string | null;
  createdAt: ISO;
}

export interface DB {
  schemaVersion: number;
  workspace: { id: string; name: string; mode: WorkspaceMode; timezone: string };
  user: { id: string; name: string; role: 'OWNER' };
  properties: Property[];
  snapshots: PropertySnapshot[];
  privates: PropertyPrivate[];
  verifications: VerificationRecord[];
  imports: ImportBatch[];
  duplicates: DuplicateCase[];
  assets: Asset[];
  contents: Content[];
  versions: ContentVersion[];
  approvals: Approval[];
  targets: ChannelTarget[];
  jobs: PublishJob[];
  posts: Post[];
  tasks: Task[];
  leads: Lead[];
  followups: Followup[];
  metrics: MetricSnapshot[];
  costs: Cost[];
  aiRuns: AiRun[];
  audit: AuditEntry[];
  outbox: OutboxEvent[];
  processedEvents: string[];
  notifications: Notification[];
  brand: BrandConfig;
  crmSource: CrmSourceRecord[];
  savedFilters: SavedFilter[];
  videoJobs: VideoJob[];
  counters: Record<string, number>;
}
