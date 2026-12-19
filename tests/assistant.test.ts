import { describe, expect, test } from 'vitest';
import { createSeed } from '../src/domain/seed';
import { answer, buildContext, detectIntent } from '../src/domain/assistant';
import { overview } from '../src/domain/analytics';
import { addDays } from '../src/domain/util';

const now = new Date('2026-12-19T03:00:00.000Z'); // 10:00 giờ Việt Nam
const db = createSeed(now);

describe('Tiểu Yêu Tinh – nhận diện câu hỏi', () => {
  test.each([
    ['Tổng kết hôm nay', 'summary'],
    ['khách nóng', 'leads_hot'],
    ['Lịch đăng hôm nay', 'schedule'],
    ['tin chờ duyệt', 'review'],
    ['Hiệu quả kênh', 'channels'],
    ['Tin cần cập nhật', 'update'],
    ['chi phí tháng này', 'cost'],
    ['kho nhà có bao nhiêu căn', 'inventory'],
    ['cách đăng tin thế nào', 'howto'],
    ['quy tắc DNA', 'brand'],
    ['xin chào', 'help'],
    ['abc xyz', 'unknown'],
  ])('"%s" → %s', (q, intent) => expect(detectIntent(q).intent).toBe(intent));

  test('nhận mã căn viết thường/thiếu gạch', () => {
    expect(detectIntent('cho xem qnt 2')).toEqual({ intent: 'property', code: 'QNT-002' });
  });
});

describe('Tiểu Yêu Tinh – số liệu khớp phần mềm', () => {
  test('tổng kết dùng đúng KPI của Tổng quan', () => {
    const o = overview(db, now, { from: addDays(now.toISOString(), -30), to: addDays(now.toISOString(), 1) });
    const k = Object.fromEntries(o.kpis.map((x) => [x.key, x.value]));
    const r = answer(db, now, 'tổng kết hôm nay');
    expect(r.text).toContain(`**${k.active_properties} căn**`);
    expect(r.text).toContain(`**${k.leads} khách**`);
    expect(r.text).toContain(`**${k.posts_manual}** thủ công`);
  });

  test('lịch hôm nay liệt kê đủ giờ trong dữ liệu mẫu', () => {
    const r = answer(db, now, 'lịch đăng hôm nay');
    for (const t of ['07:00', '09:00', '11:30', '19:00']) expect(r.text).toContain(t);
  });

  test('tra cứu căn chỉ dùng thông tin công khai và có link', () => {
    const r = answer(db, now, 'QNT-001');
    expect(r.text).toContain('QNT-001');
    expect(r.links.some((l) => l.to.startsWith('/marketing/properties/'))).toBe(true);
  });

  test('căn không tồn tại thì nói rõ, không bịa', () => {
    expect(answer(db, now, 'QNT-999').text).toContain('Không tìm thấy');
  });

  test('không lộ liên hệ khách trong câu trả lời và trong dữ liệu gửi AI', () => {
    const all = ['khách nóng', 'khách', 'tổng kết'].map((q) => answer(db, now, q).text).join('\n') + buildContext(db, now);
    expect(all.replace(/0985925315/g, '')).not.toMatch(/(\+?84|0)(\d[\s.-]?){8,10}\d/);
    for (const l of db.leads) if (l.contactCipher) expect(all).not.toContain(l.contactCipher);
    expect(buildContext(db, now).length).toBeLessThanOrEqual(12000);
  });
});
