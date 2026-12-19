import type { DB, PublishJob, ChannelTarget, Post, TargetMode, ChannelKind } from './types';
import { GateError, Ctx, nowIso, uid, audit, outbox, notify, addMinutes, hashStr, vnDateKey, checkSafeUrl, ALLOWED_POST_HOSTS, nextCode, fmtDateTime } from './util';
import { getProperty, verificationStatus, addTask } from './property';
import { getVersion, getContent, validateVersion, activeApprovalFor, CHANNEL_LABELS, createContent as createContentFn } from './content';

const UNSENT: PublishJob['state'][] = ['PLANNED', 'READY', 'QUEUED', 'MANUAL_PENDING'];
const ACTIVE_JOB: PublishJob['state'][] = ['PLANNED', 'READY', 'QUEUED', 'RUNNING', 'MANUAL_PENDING', 'MANUAL_CONFIRMED', 'MOCK_SUCCEEDED', 'SUCCEEDED', 'UNKNOWN', 'HOLD'];

export function getTarget(db: DB, id: string): ChannelTarget {
  const t = db.targets.find((x) => x.id === id);
  if (!t) throw new GateError('NOT_FOUND', 'Không tìm thấy đích đăng.', 404);
  return t;
}
export function getJob(db: DB, id: string): PublishJob {
  const j = db.jobs.find((x) => x.id === id || x.code === id);
  if (!j) throw new GateError('NOT_FOUND', 'Không tìm thấy job.', 404);
  return j;
}

// ---------------- Kênh & nhóm (FR-27, FR-28) ----------------
export interface TargetInput { platform: ChannelKind; displayName: string; url?: string; area?: string; rules?: string; maxPerDay?: number; cooldownMinutes?: number; mode?: TargetMode }
export function upsertTarget(db: DB, ctx: Ctx, input: TargetInput, id?: string): ChannelTarget {
  if (!input.displayName.trim()) throw new GateError('NAME_REQUIRED', 'Cần tên đích/nhóm.', 400);
  let url = '';
  if (input.url?.trim()) {
    const allow = ALLOWED_POST_HOSTS[input.platform];
    const r = checkSafeUrl(input.url, allow && allow.length ? allow : null);
    if (!r.ok) throw new GateError('URL_REJECTED', r.reason, 400);
    url = r.url;
  }
  const maxPerDay = Math.max(1, Math.min(50, Math.floor(input.maxPerDay ?? 3)));
  const cooldown = Math.max(0, Math.min(43200, Math.floor(input.cooldownMinutes ?? 240)));
  if (input.mode === 'API') throw new GateError('LIVE_DISABLED', 'Chế độ API live bị tắt mặc định ở bản demo. Cần qua cổng Live (app review, OAuth, sandbox) từng kênh.', 422);
  if (id) {
    const t = getTarget(db, id);
    const before = `${t.maxPerDay}/${t.cooldownMinutes}`;
    Object.assign(t, { displayName: input.displayName.trim(), url, area: input.area ?? t.area, rules: input.rules ?? t.rules, maxPerDay, cooldownMinutes: cooldown, mode: input.mode ?? t.mode });
    audit(db, ctx, 'target.update', t.displayName, `cap ${before} → ${maxPerDay}/${cooldown}`);
    return t;
  }
  const t: ChannelTarget = {
    id: uid('tgt'), platform: input.platform, mode: input.mode ?? 'MANUAL', displayName: input.displayName.trim(), url, area: input.area ?? '', rules: input.rules ?? '',
    capabilities: { publish: input.mode === 'MOCK', edit: false, delete: false, metrics: input.mode === 'MOCK' }, verifiedAt: null,
    tokenStatus: input.mode === 'MOCK' ? 'VALID' : 'NONE', maxPerDay, cooldownMinutes: cooldown, active: true, createdAt: nowIso(ctx),
  };
  db.targets.push(t);
  audit(db, ctx, 'target.create', t.displayName, `${t.platform} ${t.mode} cap ${maxPerDay}/ngày, giãn ${cooldown} phút`);
  return t;
}

export function connectMockTarget(db: DB, ctx: Ctx, id: string) {
  const t = getTarget(db, id);
  t.mode = 'MOCK'; t.tokenStatus = 'VALID'; t.verifiedAt = nowIso(ctx);
  t.capabilities = { publish: true, edit: true, delete: true, metrics: true };
  audit(db, ctx, 'target.connect_mock', t.displayName, 'sandbox giả lập, không credentials thật');
  return t;
}
export function setTokenStatus(db: DB, ctx: Ctx, id: string, status: ChannelTarget['tokenStatus']) {
  const t = getTarget(db, id);
  t.tokenStatus = status;
  let held = 0;
  if (status === 'EXPIRED' || status === 'REVOKED') {
    for (const j of db.jobs) if (j.targetId === t.id && j.mode !== 'MANUAL' && UNSENT.includes(j.state)) { j.state = 'HOLD'; j.holdReason = 'TOKEN_INVALID: cần kết nối lại'; j.updatedAt = nowIso(ctx); held++; }
    notify(db, ctx, `${t.displayName}: token ${status === 'EXPIRED' ? 'hết hạn' : 'bị thu hồi'} – dừng ${held} job, cần kết nối lại.`, '/marketing/channels');
  }
  audit(db, ctx, 'target.token', t.displayName, status);
  return held;
}
export function disconnectTarget(db: DB, ctx: Ctx, id: string) {
  const t = getTarget(db, id);
  t.mode = 'MANUAL'; t.tokenStatus = 'NONE'; t.verifiedAt = null; t.capabilities = { publish: false, edit: false, delete: false, metrics: false };
  for (const j of db.jobs) if (j.targetId === t.id && j.mode !== 'MANUAL' && UNSENT.includes(j.state)) { j.state = 'HOLD'; j.holdReason = 'DISCONNECTED'; }
  audit(db, ctx, 'target.disconnect', t.displayName, '');
}
export function deleteTarget(db: DB, ctx: Ctx, id: string) {
  const t = getTarget(db, id);
  if (db.jobs.some((j) => j.targetId === id) || db.posts.some((p) => p.targetId === id)) { t.active = false; audit(db, ctx, 'target.deactivate', t.displayName, 'có lịch sử nên chỉ tắt'); return 'DEACTIVATED'; }
  db.targets = db.targets.filter((x) => x.id !== id);
  audit(db, ctx, 'target.delete', t.displayName, '');
  return 'DELETED';
}

// ---------------- Tần suất & cổng lịch (FR-34, FR-29) ----------------
export interface ScheduleCheck { ok: boolean; errors: { code: string; message: string }[]; warnings: string[]; suggestion: string | null }

export function checkScheduleGates(db: DB, now: Date, input: { versionId: string; targetId: string; scheduledAt: string; ignoreJobId?: string }): ScheduleCheck {
  const errors: { code: string; message: string }[] = []; const warnings: string[] = [];
  const err = (code: string, message: string) => errors.push({ code, message });
  let v, c, t;
  try { v = getVersion(db, input.versionId); c = getContent(db, v.contentId); } catch { err('NOT_FOUND', 'Không tìm thấy phiên bản nội dung.'); return { ok: false, errors, warnings, suggestion: null }; }
  try { t = getTarget(db, input.targetId); } catch { err('NOT_FOUND', 'Không tìm thấy đích.'); return { ok: false, errors, warnings, suggestion: null }; }
  const at = new Date(input.scheduledAt);
  if (isNaN(at.getTime())) err('INVALID_TIME', 'Thời gian không hợp lệ.');
  else if (at.getTime() < now.getTime() - 60000) err('PAST_TIME', 'Không thể lên lịch ở thời điểm quá khứ.');
  if (v.status !== 'APPROVED') err('NOT_APPROVED', `Phiên bản ${c.code} v${v.versionNo} chưa được duyệt (${v.status}).`);
  const ap = activeApprovalFor(db, v.id);
  if (v.status === 'APPROVED' && !ap) err('APPROVAL_INVALID', 'Phê duyệt không còn hiệu lực.');
  if (ap && ap.scopeTargetIds.length && !ap.scopeTargetIds.includes(t.id)) err('OUT_OF_SCOPE', `${t.displayName} không nằm trong phạm vi đã duyệt.`);
  if (ap && ap.contentHash !== v.contentHash) err('HASH_MISMATCH', 'Nội dung khác bản đã duyệt.');
  if (!t.active) err('TARGET_INACTIVE', `${t.displayName} đang tắt.`);
  if (t.mode !== 'MANUAL' && t.tokenStatus !== 'VALID') err('TOKEN_INVALID', `${t.displayName} mất kết nối/token – cần kết nối lại hoặc chuyển thủ công.`);
  if (t.mode === 'API') err('LIVE_DISABLED', 'Kết nối API live đang tắt ở bản demo.');
  if (c.propertyId) {
    const p = getProperty(db, c.propertyId);
    const vs = verificationStatus(db, p, now);
    if (!vs.eligible) err('VERIFICATION_GATE', vs.blockingReasons[0]);
    if (v.snapshotRevision !== p.revision) err('PROPERTY_STALE', `Giá/dữ liệu nhà đã thay đổi (duyệt r${v.snapshotRevision}, hiện r${p.revision}). Cần duyệt lại.`);
  }
  if (!isNaN(at.getTime())) {
    const day = vnDateKey(at.toISOString());
    const sameTarget = db.jobs.filter((j) => j.id !== input.ignoreJobId && j.targetId === t.id && ACTIVE_JOB.includes(j.state) && j.state !== 'HOLD');
    const sameDay = sameTarget.filter((j) => vnDateKey(j.scheduledAt) === day);
    if (sameDay.length >= t.maxPerDay) err('DAILY_CAP', `${t.displayName} chỉ cho ${t.maxPerDay} tin/ngày – ngày ${day.split('-').reverse().join('/')} đã đủ.`);
    if (c.propertyId && t.cooldownMinutes > 0) {
      const near = sameTarget.find((j) => j.propertyId === c!.propertyId && Math.abs(new Date(j.scheduledAt).getTime() - at.getTime()) < t!.cooldownMinutes * 60000);
      if (near) err('COOLDOWN', `Cùng căn, cùng đích trong thời gian giãn cách ${t.cooldownMinutes} phút (đã có ${near.code} lúc ${fmtDateTime(near.scheduledAt)}).`);
    }
    const sameHash = db.jobs.find((j) => j.id !== input.ignoreJobId && j.targetId === t!.id && j.state !== 'CANCELLED' && db.versions.find((x) => x.id === j.contentVersionId)?.contentHash === v!.contentHash && Math.abs(new Date(j.scheduledAt).getTime() - at.getTime()) < 7 * 86400000);
    if (sameHash) warnings.push(`Nội dung giống hệt đã lên lịch ở ${t.displayName} (${sameHash.code}) trong 7 ngày – nên dùng biến thể khác.`);
    if (errors.some((e) => e.code === 'DAILY_CAP' || e.code === 'COOLDOWN')) {
      // gợi ý giãn lịch: tìm slot tiếp theo hợp lệ (bước 60 phút, tối đa 14 ngày)
      for (let k = 1; k <= 24 * 14; k++) {
        const cand = addMinutes(at.toISOString(), k * 60);
        const h = Number(new Date(new Date(cand).getTime() + 7 * 3600000).toISOString().slice(11, 13));
        if (h < 7 || h > 21) continue;
        const d2 = vnDateKey(cand);
        const cnt = sameTarget.filter((j) => vnDateKey(j.scheduledAt) === d2).length;
        const cool = c.propertyId ? sameTarget.some((j) => j.propertyId === c!.propertyId && Math.abs(new Date(j.scheduledAt).getTime() - new Date(cand).getTime()) < t!.cooldownMinutes * 60000) : false;
        if (cnt < t.maxPerDay && !cool) return { ok: false, errors, warnings, suggestion: cand };
      }
    }
  }
  return { ok: errors.length === 0, errors, warnings, suggestion: null };
}

export function idempotencyKeyFor(db: DB, versionId: string, targetId: string, scheduledAt: string, mode: TargetMode) {
  return hashStr(`${db.workspace.id}|${versionId}|${targetId}|${new Date(scheduledAt).toISOString()}|${mode}`);
}

export function createSchedule(db: DB, ctx: Ctx, input: { versionId: string; targetId: string; scheduledAt: string; batchId?: string | null; idempotencyKey?: string }): { job: PublishJob; duplicate: boolean } {
  const t = getTarget(db, input.targetId);
  const key = input.idempotencyKey ?? idempotencyKeyFor(db, input.versionId, input.targetId, input.scheduledAt, t.mode);
  const existing = db.jobs.find((j) => j.idempotencyKey === key);
  if (existing) {
    if (existing.contentVersionId !== input.versionId || existing.targetId !== input.targetId) throw new GateError('IDEMPOTENCY_CONFLICT', 'Idempotency-Key đã dùng cho yêu cầu khác.', 409);
    return { job: existing, duplicate: true };
  }
  const chk = checkScheduleGates(db, ctx.now, input);
  if (!chk.ok) throw new GateError(chk.errors[0].code, chk.errors[0].message, chk.errors[0].code === 'DAILY_CAP' || chk.errors[0].code === 'COOLDOWN' ? 429 : 422, { errors: chk.errors, suggestion: chk.suggestion });
  const v = getVersion(db, input.versionId);
  const c = getContent(db, v.contentId);
  const ap = activeApprovalFor(db, v.id)!;
  const job: PublishJob = {
    id: uid('job'), code: nextCode(db, 'JOB'), contentVersionId: v.id, approvalId: ap.id, targetId: t.id, propertyId: c.propertyId,
    scheduledAt: new Date(input.scheduledAt).toISOString(), mode: t.mode, state: 'QUEUED', snapshotRevision: v.snapshotRevision, idempotencyKey: key,
    batchId: input.batchId ?? null, attempts: [], attemptCount: 0, nextAttemptAt: null, errorCode: null, safeMessage: null, retryable: false,
    holdReason: null, cancelReason: null, remoteId: null, mockScenario: 'SUCCESS', notifiedAt: null, createdAt: nowIso(ctx), updatedAt: nowIso(ctx),
  };
  db.jobs.push(job);
  outbox(db, ctx, 'job.queued', job.id, v.snapshotRevision, { target: t.id, mode: t.mode });
  audit(db, ctx, 'schedule.create', job.code, `${c.code} v${v.versionNo} → ${t.displayName} lúc ${fmtDateTime(job.scheduledAt)} (${t.mode})`);
  return { job, duplicate: false };
}

export function rescheduleJob(db: DB, ctx: Ctx, jobId: string, newAt: string, confirm: boolean) {
  if (!confirm) throw new GateError('CONFIRM_REQUIRED', 'Cần xác nhận đổi lịch.', 400);
  const j = getJob(db, jobId);
  if (!['QUEUED', 'PLANNED', 'READY', 'HOLD'].includes(j.state)) throw new GateError('INVALID_STATE', `Không đổi lịch job ở trạng thái ${j.state}.`, 409);
  const chk = checkScheduleGates(db, ctx.now, { versionId: j.contentVersionId, targetId: j.targetId, scheduledAt: newAt, ignoreJobId: j.id });
  if (!chk.ok) throw new GateError(chk.errors[0].code, chk.errors[0].message, 422, { suggestion: chk.suggestion });
  const old = j.scheduledAt;
  j.scheduledAt = new Date(newAt).toISOString();
  j.idempotencyKey = idempotencyKeyFor(db, j.contentVersionId, j.targetId, j.scheduledAt, j.mode);
  if (j.state === 'HOLD') { j.state = 'QUEUED'; j.holdReason = null; }
  j.updatedAt = nowIso(ctx);
  audit(db, ctx, 'schedule.reschedule', j.code, `${fmtDateTime(old)} → ${fmtDateTime(j.scheduledAt)}`);
  return j;
}

export function cancelJob(db: DB, ctx: Ctx, jobId: string, reason: string) {
  const j = getJob(db, jobId);
  if (!['PLANNED', 'READY', 'QUEUED', 'HOLD', 'MANUAL_PENDING', 'FAILED'].includes(j.state)) throw new GateError('INVALID_STATE', `Không hủy job ở trạng thái ${j.state} (đã gửi hoặc đang gửi – cần đối soát).`, 409);
  j.state = 'CANCELLED'; j.cancelReason = reason || 'Quí hủy'; j.updatedAt = nowIso(ctx);
  audit(db, ctx, 'job.cancel', j.code, j.cancelReason);
  return j;
}

/** Bỏ giữ (HOLD → QUEUED) sau khi kiểm lại toàn bộ cổng. */
export function releaseHold(db: DB, ctx: Ctx, jobId: string) {
  const j = getJob(db, jobId);
  if (j.state !== 'HOLD') throw new GateError('INVALID_STATE', 'Job không ở trạng thái giữ.', 409);
  const chk = checkScheduleGates(db, ctx.now, { versionId: j.contentVersionId, targetId: j.targetId, scheduledAt: new Date(Math.max(new Date(j.scheduledAt).getTime(), ctx.now.getTime())).toISOString(), ignoreJobId: j.id });
  if (!chk.ok) throw new GateError(chk.errors[0].code, chk.errors[0].message, 422);
  j.state = 'QUEUED'; j.holdReason = null; j.updatedAt = nowIso(ctx);
  if (new Date(j.scheduledAt) < ctx.now) j.scheduledAt = nowIso(ctx);
  audit(db, ctx, 'job.release', j.code, '');
  return j;
}

// ---------------- Batch (FR-30) ----------------
export interface BatchItem { id: string; versionId: string; targetId: string; scheduledAt: string; ok: boolean; errors: string[]; warnings: string[]; duplicateOf?: string }
export interface BatchPreview { id: string; items: BatchItem[]; hash: string; createdAt: string }

export function previewBatch(db: DB, ctx: Ctx, items: { versionId: string; targetId: string; scheduledAt: string }[]): BatchPreview {
  const seen = new Map<string, string>();
  const shadow: PublishJob[] = [];
  const out: BatchItem[] = items.map((it, i) => {
    const id = `item-${i + 1}`;
    const k = `${it.versionId}|${it.targetId}|${it.scheduledAt}`;
    if (seen.has(k)) return { id, ...it, ok: false, errors: ['Trùng mục trong batch'], warnings: [], duplicateOf: seen.get(k) };
    seen.set(k, id);
    const chk = checkScheduleGates(db, ctx.now, it);
    // kiểm cap cộng dồn với các mục hợp lệ trước đó trong cùng batch
    if (chk.ok) {
      const t = db.targets.find((x) => x.id === it.targetId)!;
      const v = db.versions.find((x) => x.id === it.versionId)!;
      const pid = db.contents.find((x) => x.id === v.contentId)?.propertyId ?? null;
      const day = vnDateKey(it.scheduledAt);
      const existingDay = db.jobs.filter((j) => j.targetId === t.id && ACTIVE_JOB.includes(j.state) && j.state !== 'HOLD' && vnDateKey(j.scheduledAt) === day).length;
      const batchDay = shadow.filter((j) => j.targetId === t.id && vnDateKey(j.scheduledAt) === day).length;
      if (existingDay + batchDay >= t.maxPerDay) return { id, ...it, ok: false, errors: [`Vượt ${t.maxPerDay} tin/ngày của ${t.displayName} khi cộng các mục trong batch`], warnings: chk.warnings };
      if (pid && shadow.some((j) => j.targetId === t.id && j.propertyId === pid && Math.abs(new Date(j.scheduledAt).getTime() - new Date(it.scheduledAt).getTime()) < t.cooldownMinutes * 60000)) {
        return { id, ...it, ok: false, errors: [`Cùng căn, cùng đích trong giãn cách ${t.cooldownMinutes} phút (trong batch)`], warnings: chk.warnings };
      }
      shadow.push({ targetId: t.id, propertyId: pid, scheduledAt: it.scheduledAt } as PublishJob);
    }
    return { id, ...it, ok: chk.ok, errors: chk.errors.map((e) => e.message), warnings: chk.warnings };
  });
  const hash = hashStr(JSON.stringify(out.map((x) => [x.id, x.versionId, x.targetId, x.scheduledAt, x.ok])));
  return { id: uid('bp'), items: out, hash, createdAt: nowIso(ctx) };
}

export function confirmBatch(db: DB, ctx: Ctx, preview: BatchPreview, selectedItemIds: string[], confirm: boolean) {
  if (!confirm) throw new GateError('CONFIRM_REQUIRED', 'Cần xác nhận phạm vi batch.', 400);
  const fresh = previewBatch(db, ctx, preview.items.map((i) => ({ versionId: i.versionId, targetId: i.targetId, scheduledAt: i.scheduledAt })));
  const batchId = 'batch_' + preview.hash;
  const jobIds: string[] = []; const rejected: { itemId: string; reason: string }[] = [];
  for (const it of fresh.items) {
    if (!selectedItemIds.includes(it.id)) continue;
    const prior = db.jobs.find((j) => j.idempotencyKey === idempotencyKeyFor(db, it.versionId, it.targetId, it.scheduledAt, getTarget(db, it.targetId).mode));
    if (prior) { jobIds.push(prior.id); continue; } // idempotent: xác nhận lại không nhân đôi
    if (!it.ok) { rejected.push({ itemId: it.id, reason: it.errors.join('; ') }); continue; }
    try {
      const { job } = createSchedule(db, ctx, { versionId: it.versionId, targetId: it.targetId, scheduledAt: it.scheduledAt, batchId });
      jobIds.push(job.id);
    } catch (e) { rejected.push({ itemId: it.id, reason: (e as Error).message }); }
  }
  audit(db, ctx, 'batch.confirm', batchId, `${jobIds.length} vào hàng đợi, ${rejected.length} bị loại`);
  return { batchId, jobIds, rejected };
}

// ---------------- Worker (FR-31, FR-32, FR-40) ----------------
function attempt(j: PublishJob, ctx: Ctx, outcome: string, code: string, msg: string) {
  j.attempts.push({ id: uid('att'), at: nowIso(ctx), outcome, code, safeMessage: msg, correlationId: uid('corr') });
}

/** Kiểm lại cổng ngay trước khi gửi. Trả lý do giữ nếu không đạt. */
export function revalidateBeforeSend(db: DB, now: Date, j: PublishJob): string | null {
  const v = db.versions.find((x) => x.id === j.contentVersionId);
  const ap = db.approvals.find((a) => a.id === j.approvalId);
  const t = db.targets.find((x) => x.id === j.targetId);
  if (!v || !ap || !t) return 'MISSING_REFERENCE';
  if (ap.status !== 'ACTIVE') return `APPROVAL_REVOKED: ${ap.revokedReason ?? ''}`;
  if (v.status !== 'APPROVED' || v.contentHash !== ap.contentHash) return 'VERSION_CHANGED';
  if (!t.active) return 'TARGET_INACTIVE';
  if (t.mode !== 'MANUAL' && t.tokenStatus !== 'VALID') return 'TOKEN_INVALID: cần kết nối lại';
  if (j.propertyId) {
    const p = db.properties.find((x) => x.id === j.propertyId);
    if (!p) return 'PROPERTY_MISSING';
    if (p.status === 'STOPPED') return 'PROPERTY_STOPPED';
    if (p.revision !== j.snapshotRevision) return `PROPERTY_STALE: duyệt r${j.snapshotRevision}, hiện r${p.revision}`;
    const vs = verificationStatus(db, p, now);
    if (!vs.eligible) return 'VERIFICATION_INVALID: ' + vs.blockingReasons[0];
  }
  for (const id of ap.assetIds) {
    const a = db.assets.find((x) => x.id === id);
    if (!a || a.status !== 'APPROVED') return 'ASSET_INVALID';
  }
  return null;
}

/** Một nhịp worker (mô phỏng tick 1 phút): xử lý job đến hạn. Demo không gọi API thật. */
export function runWorkerTick(db: DB, ctx: Ctx) {
  const now = ctx.now;
  const summary = { processed: 0, manual: 0, mock: 0, held: 0, failed: 0, unknown: 0 };
  const due = db.jobs.filter((j) => (j.state === 'QUEUED' || j.state === 'READY' || j.state === 'PLANNED') && new Date(j.scheduledAt) <= now && (!j.nextAttemptAt || new Date(j.nextAttemptAt) <= now));
  for (const j of due) {
    summary.processed++;
    const hold = revalidateBeforeSend(db, now, j);
    if (hold) {
      j.state = 'HOLD'; j.holdReason = hold; j.updatedAt = nowIso(ctx); summary.held++;
      attempt(j, ctx, 'HOLD', hold.split(':')[0], 'Cổng kiểm tra trước khi gửi không đạt');
      continue;
    }
    if (j.mode === 'MANUAL') {
      j.state = 'MANUAL_PENDING'; j.notifiedAt = nowIso(ctx); j.updatedAt = nowIso(ctx); summary.manual++;
      const t = getTarget(db, j.targetId);
      notify(db, ctx, `Đến giờ đăng thủ công ${j.code} lên ${t.displayName}. Mở gói đăng để copy caption & tải ảnh.`, `/marketing/jobs/${j.id}/manual`);
      continue;
    }
    if (j.mode === 'API') { j.state = 'HOLD'; j.holdReason = 'LIVE_DISABLED'; summary.held++; continue; }
    // MOCK connector (chế độ demo không gọi API)
    j.state = 'RUNNING'; j.attemptCount++;
    executeMock(db, ctx, j);
    if ((j.state as string) === 'MOCK_SUCCEEDED') summary.mock++;
    if ((j.state as string) === 'FAILED' || ((j.state as string) === 'QUEUED' && j.nextAttemptAt)) summary.failed++;
    if ((j.state as string) === 'UNKNOWN') summary.unknown++;
  }
  // Reconciliation: RUNNING quá lease → UNKNOWN
  for (const j of db.jobs) if (j.state === 'RUNNING' && new Date(j.updatedAt).getTime() < now.getTime() - 10 * 60000) { j.state = 'UNKNOWN'; j.safeMessage = 'Quá thời gian lease – không rõ đã gửi chưa, cần đối soát.'; }
  return summary;
}

const MAX_ATTEMPTS = 3;
function executeMock(db: DB, ctx: Ctx, j: PublishJob) {
  const t = getTarget(db, j.targetId);
  j.updatedAt = nowIso(ctx);
  switch (j.mockScenario) {
    case 'SUCCESS': {
      j.state = 'MOCK_SUCCEEDED'; j.remoteId = 'mock_' + uid('r').slice(-10); j.errorCode = null; j.safeMessage = null;
      attempt(j, ctx, 'MOCK_SUCCEEDED', '200', 'Giả lập đăng thành công (không gọi API thật)');
      createPostFromJob(db, ctx, j, { remoteId: j.remoteId, url: null, confirmationType: 'MOCK' });
      return;
    }
    case 'RATE_LIMIT': {
      const retryAfterSec = 60 * Math.pow(2, j.attemptCount - 1);
      attempt(j, ctx, 'FAILED', '429', `Giới hạn tần suất – thử lại sau ${retryAfterSec}s (Retry-After)`);
      j.errorCode = '429'; j.safeMessage = 'Nền tảng giới hạn tần suất.'; j.retryable = true;
      if (j.attemptCount >= MAX_ATTEMPTS) { j.state = 'FAILED'; j.nextAttemptAt = null; j.safeMessage += ' Đã hết số lần thử (dead-letter).'; notify(db, ctx, `${j.code} thất bại sau ${MAX_ATTEMPTS} lần (429).`, '/marketing/jobs'); }
      else { j.state = 'QUEUED'; j.nextAttemptAt = addMinutes(nowIso(ctx), retryAfterSec / 60 + Math.random() * 0.2); }
      return;
    }
    case 'AUTH': {
      attempt(j, ctx, 'FAILED', '401', 'Token không hợp lệ – cần kết nối lại (không retry tự động)');
      j.state = 'HOLD'; j.holdReason = 'TOKEN_INVALID: cần kết nối lại'; j.errorCode = '401'; j.retryable = false; j.safeMessage = 'Lỗi quyền/token.';
      t.tokenStatus = 'EXPIRED';
      notify(db, ctx, `${t.displayName}: lỗi quyền (401). Kết nối lại trước khi đăng tiếp.`, '/marketing/channels');
      return;
    }
    case 'TIMEOUT': {
      attempt(j, ctx, 'UNKNOWN', 'TIMEOUT', 'Hết thời gian chờ sau khi gửi – không biết đã đăng chưa');
      j.state = 'UNKNOWN'; j.errorCode = 'TIMEOUT'; j.retryable = false; j.safeMessage = 'Không xác định được kết quả. Đối soát trước khi thử lại – không gửi lại mù.';
      addTask(db, ctx, { entityType: 'job', entityId: j.id, type: 'RECONCILE', title: `Đối soát ${j.code} (timeout – không rõ đã đăng)`, priority: 'HIGH', dueAt: nowIso(ctx), dedupeKey: `RECONCILE:${j.id}:timeout:${j.attemptCount}` });
      return;
    }
  }
}

export function retryJob(db: DB, ctx: Ctx, jobId: string, expectedState: string) {
  const j = getJob(db, jobId);
  if (j.state !== expectedState) throw new GateError('STATE_CONFLICT', `Trạng thái đã đổi (${j.state}). Tải lại.`, 409);
  if (j.state === 'UNKNOWN') throw new GateError('RECONCILE_REQUIRED', 'Job UNKNOWN phải đối soát trước khi thử lại – không gửi lại mù.', 409);
  if (j.state === 'HOLD' && j.holdReason?.startsWith('TOKEN_INVALID')) {
    const t = getTarget(db, j.targetId);
    if (t.tokenStatus !== 'VALID') throw new GateError('RECONNECT_REQUIRED', 'Lỗi quyền: kết nối lại kênh trước khi thử lại.', 409);
  }
  if (!['FAILED', 'HOLD'].includes(j.state)) throw new GateError('INVALID_STATE', 'Chỉ thử lại job lỗi hoặc đang giữ.', 409);
  const hold = revalidateBeforeSend(db, ctx.now, j);
  if (hold) throw new GateError(hold.split(':')[0], 'Cổng chưa đạt: ' + hold, 422);
  j.state = 'QUEUED'; j.holdReason = null; j.nextAttemptAt = null; j.attemptCount = 0; j.errorCode = null; j.safeMessage = null;
  if (new Date(j.scheduledAt) < ctx.now) j.scheduledAt = nowIso(ctx);
  j.updatedAt = nowIso(ctx);
  audit(db, ctx, 'job.retry', j.code, '');
  return j;
}

/** Đối soát UNKNOWN: có bằng chứng đã đăng → tạo post; xác nhận chưa đăng → cho phép retry an toàn. */
export function reconcileJob(db: DB, ctx: Ctx, jobId: string, input: { published: boolean; remoteId?: string; url?: string }) {
  const j = getJob(db, jobId);
  if (j.state !== 'UNKNOWN') throw new GateError('INVALID_STATE', 'Chỉ đối soát job UNKNOWN.', 409);
  if (input.published) {
    if (!input.remoteId?.trim() && !input.url?.trim()) throw new GateError('EVIDENCE_REQUIRED', 'Cần remote ID hoặc URL làm bằng chứng.', 400);
    let url: string | null = null;
    if (input.url?.trim()) {
      const t = getTarget(db, j.targetId);
      const r = checkSafeUrl(input.url, ALLOWED_POST_HOSTS[t.platform]?.length ? ALLOWED_POST_HOSTS[t.platform] : null);
      if (!r.ok) throw new GateError('URL_REJECTED', r.reason, 400);
      url = r.url;
    }
    j.state = j.mode === 'MOCK' ? 'MOCK_SUCCEEDED' : 'SUCCEEDED'; j.remoteId = input.remoteId?.trim() || null;
    attempt(j, ctx, 'RECONCILED', 'FOUND', 'Đối soát: đã đăng');
    createPostFromJob(db, ctx, j, { remoteId: j.remoteId, url, confirmationType: j.mode === 'MOCK' ? 'MOCK' : 'API' });
  } else {
    j.state = 'FAILED'; j.retryable = true; j.safeMessage = 'Đối soát: xác nhận chưa đăng – có thể thử lại an toàn.';
    attempt(j, ctx, 'RECONCILED', 'NOT_FOUND', 'Đối soát: chưa đăng');
  }
  for (const t of db.tasks) if (t.entityId === j.id && t.type === 'RECONCILE' && t.status === 'OPEN') { t.status = 'DONE'; t.completedAt = nowIso(ctx); t.resolutionEvidence = input.published ? `đã đăng ${input.remoteId ?? input.url}` : 'chưa đăng'; }
  audit(db, ctx, 'job.reconcile', j.code, input.published ? 'đã đăng' : 'chưa đăng');
  return j;
}

// ---------------- Đăng thủ công (FR-32, FR-36) ----------------
export function manualConfirm(db: DB, ctx: Ctx, jobId: string, input: { externalUrl?: string; remoteId?: string; noUrlYet?: boolean; confirmedBySession: boolean }) {
  if (!input.confirmedBySession) throw new GateError('CONFIRM_REQUIRED', 'Cần Quí xác nhận đã tự đăng.', 400);
  const j = getJob(db, jobId);
  if (j.state !== 'MANUAL_PENDING' && j.state !== 'QUEUED') throw new GateError('INVALID_STATE', `Job đang ở trạng thái ${j.state}.`, 409);
  if (j.mode !== 'MANUAL') throw new GateError('NOT_MANUAL', 'Job không phải đăng thủ công.', 409);
  const hold = revalidateBeforeSend(db, ctx.now, j);
  if (hold) { j.state = 'HOLD'; j.holdReason = hold; throw new GateError(hold.split(':')[0], `Không xác nhận được: ${hold}. Job đã chuyển sang giữ.`, 422); }
  const t = getTarget(db, j.targetId);
  let url: string | null = null;
  if (input.externalUrl?.trim()) {
    const allow = ALLOWED_POST_HOSTS[t.platform];
    const r = checkSafeUrl(input.externalUrl, allow && allow.length ? allow : null);
    if (!r.ok) throw new GateError('URL_REJECTED', r.reason, 400);
    url = r.url;
  }
  const remoteId = input.remoteId?.trim() || null;
  if (!url && !remoteId && !input.noUrlYet) throw new GateError('EVIDENCE_REQUIRED', 'Cần URL bài đăng hoặc ID làm bằng chứng (hoặc chọn “đã đăng, chưa có URL” để ghi chờ xác minh).', 400);
  j.state = 'MANUAL_CONFIRMED'; j.remoteId = remoteId; j.updatedAt = nowIso(ctx);
  attempt(j, ctx, 'MANUAL_CONFIRMED', 'MANUAL', url || remoteId ? 'Quí xác nhận kèm bằng chứng' : 'Quí xác nhận đã đăng, chờ bổ sung URL');
  const post = createPostFromJob(db, ctx, j, { remoteId, url, confirmationType: 'MANUAL' });
  if (!url && !remoteId) { post.status = 'PENDING_EVIDENCE'; post.events.push({ at: nowIso(ctx), type: 'PENDING_EVIDENCE', detail: 'Chưa có URL/ID – chờ xác minh', actor: db.user.name }); }
  audit(db, ctx, 'job.manual_confirm', j.code, url ? 'có URL' : remoteId ? 'có ID' : 'chờ URL');
  return { job: j, post };
}

export function createPostFromJob(db: DB, ctx: Ctx, j: PublishJob, input: { remoteId: string | null; url: string | null; confirmationType: Post['confirmationType'] }): Post {
  const existing = db.posts.find((p) => p.jobId === j.id);
  if (existing) return existing; // job 0–1 post
  const v = getVersion(db, j.contentVersionId);
  const p = j.propertyId ? db.properties.find((x) => x.id === j.propertyId) : null;
  const snap = j.propertyId ? db.snapshots.find((s) => s.propertyId === j.propertyId && s.revision === j.snapshotRevision) : null;
  const post: Post = {
    id: uid('post'), code: nextCode(db, 'POST'), jobId: j.id, propertyId: j.propertyId, targetId: j.targetId, contentVersionId: v.id, mode: j.mode,
    remoteId: input.remoteId, url: input.url, confirmationType: input.confirmationType, confirmedAt: nowIso(ctx),
    snapshot: { title: v.title, priceVnd: snap?.facts.priceVnd ?? p?.priceVnd ?? null, revision: j.snapshotRevision, body: v.body },
    status: 'ACTIVE', events: [{ at: nowIso(ctx), type: 'PUBLISHED', detail: `${input.confirmationType}${input.url ? ' · ' + input.url : ''}${input.remoteId ? ' · ID ' + input.remoteId : ''}`, actor: input.confirmationType === 'MANUAL' ? db.user.name : 'worker' }],
    createdAt: nowIso(ctx),
  };
  db.posts.unshift(post);
  outbox(db, ctx, 'post.published', post.id, j.snapshotRevision, { mode: j.mode });
  return post;
}

export function getPost(db: DB, id: string): Post {
  const p = db.posts.find((x) => x.id === id || x.code === id);
  if (!p) throw new GateError('NOT_FOUND', 'Không tìm thấy bài đăng.', 404);
  return p;
}

export function updatePostLink(db: DB, ctx: Ctx, postId: string, input: { url?: string; remoteId?: string; confirm: boolean }) {
  if (!input.confirm) throw new GateError('CONFIRM_REQUIRED', 'Cần xác nhận.', 400);
  const post = getPost(db, postId);
  const t = getTarget(db, post.targetId);
  if (input.url?.trim()) {
    const allow = ALLOWED_POST_HOSTS[t.platform];
    const r = checkSafeUrl(input.url, allow && allow.length ? allow : null);
    if (!r.ok) throw new GateError('URL_REJECTED', r.reason, 400);
    post.url = r.url;
  }
  if (input.remoteId?.trim()) post.remoteId = input.remoteId.trim();
  if (!post.url && !post.remoteId) throw new GateError('EVIDENCE_REQUIRED', 'Cần URL hoặc ID.', 400);
  if (post.status === 'PENDING_EVIDENCE') post.status = 'ACTIVE';
  post.events.push({ at: nowIso(ctx), type: 'LINK_UPDATED', detail: `${post.url ?? ''} ${post.remoteId ?? ''}`.trim(), actor: db.user.name });
  audit(db, ctx, 'post.link', post.code, 'cập nhật bằng chứng');
  return post;
}

/** Xác nhận đã sửa / đã gỡ bài – chỉ khi có bằng chứng. */
export function resolvePostAction(db: DB, ctx: Ctx, postId: string, action: 'UPDATED' | 'REMOVED', evidence: string) {
  const post = getPost(db, postId);
  if (!evidence.trim()) throw new GateError('EVIDENCE_REQUIRED', 'Cần bằng chứng (URL bài đã sửa, ảnh chụp/ghi chú xác nhận gỡ).', 400);
  if (action === 'UPDATED') {
    if (post.status !== 'NEEDS_UPDATE') throw new GateError('INVALID_STATE', 'Bài không ở trạng thái cần cập nhật.', 409);
    const p = post.propertyId ? db.properties.find((x) => x.id === post.propertyId) : null;
    if (p?.status === 'STOPPED') throw new GateError('PROPERTY_STOPPED', 'Nhà đã dừng bán – chỉ được gỡ/đính chính.', 422);
  } else if (!['NEEDS_REMOVAL', 'NEEDS_UPDATE', 'ACTIVE', 'UNKNOWN', 'PENDING_EVIDENCE'].includes(post.status)) {
    throw new GateError('INVALID_STATE', 'Không gỡ bài ở trạng thái này.', 409);
  }
  post.status = action;
  post.events.push({ at: nowIso(ctx), type: action, detail: evidence.trim(), actor: db.user.name });
  for (const t of db.tasks) if (t.entityId === post.id && t.status === 'OPEN' && (t.type === 'PRICE_CHANGE' || t.type === 'STOP')) { t.status = 'DONE'; t.completedAt = nowIso(ctx); t.resolutionEvidence = evidence.trim(); }
  audit(db, ctx, `post.${action.toLowerCase()}`, post.code, evidence.slice(0, 80));
  return post;
}

/** FR-33: đề xuất đăng lại – tạo draft mới theo dữ liệu hiện tại, cần duyệt mới. */
export function repostCandidates(db: DB, now: Date, minDays = 7) {
  return db.posts.filter((p) => {
    if (!p.propertyId || !['ACTIVE', 'UPDATED'].includes(p.status)) return false;
    const prop = db.properties.find((x) => x.id === p.propertyId);
    if (!prop || prop.status === 'STOPPED') return false;
    if (!verificationStatus(db, prop, now).eligible) return false;
    return now.getTime() - new Date(p.confirmedAt).getTime() >= minDays * 86400000;
  });
}

export function channelLabel(k: ChannelKind) { return CHANNEL_LABELS[k]; }

export function createRepostDraft(db: DB, ctx: Ctx, postId: string) {
  const post = getPost(db, postId);
  if (!post.propertyId) throw new GateError('UNSUPPORTED', 'Chỉ đăng lại bài bán nhà.', 400);
  const prop = getProperty(db, post.propertyId);
  if (prop.status === 'STOPPED') throw new GateError('PROPERTY_STOPPED', 'Nhà đã bán/cọc – không đề xuất đăng lại.', 422);
  const oldV = getVersion(db, post.contentVersionId);
  const oldC = getContent(db, oldV.contentId);
  const res = createContentFn(db, ctx, { purpose: 'SALE', propertyId: prop.id, channelKind: oldC.channelKind, audience: oldC.audience, style: oldC.variantStyle === 'chan_thanh' ? 'ke_chuyen' : 'chan_thanh', assetIds: oldV.assetIds.filter((id) => db.assets.find((a) => a.id === id)?.status === 'APPROVED') });
  audit(db, ctx, 'post.repost_draft', post.code, `tạo ${res.content.code} (cần duyệt mới)`);
  return res;
}
