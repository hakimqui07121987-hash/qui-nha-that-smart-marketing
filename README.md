# QUÍ NHÀ THẬT SMART MARKETING 1.0 (bản DEMO)

Phân hệ quản lý đăng tin bất động sản cho **Quí Nhà Thật** – *Nhà thật, giá trị thật, an cư trọn đời.*

Từ nguồn nhà đã xác minh, phần mềm giúp:
- soạn tin theo DNA thương hiệu;
- duyệt từng phiên bản;
- lên lịch đăng đa kênh;
- đăng thủ công bằng gói đăng, hoặc qua kết nối giả lập (mock);
- lưu lịch sử bất biến;
- xử lý khi giá hoặc trạng thái nhà thay đổi;
- quản lý khách quan tâm và đo hiệu quả.

> ⚠️ **Đây là bản DEMO.** Mọi nhà, ảnh, khách và số liệu đều là giả lập. Kết nối API live (Facebook, Zalo, TikTok, YouTube…) **đang tắt**. Không nhập dữ liệu thật của chủ nhà hay khách hàng vào bản demo.

## Dùng thử

- Mở link Cloudflare, chọn **DEMO**. Không cần đăng nhập.
- Dữ liệu lưu trong trình duyệt của bạn: localStorage cho dữ liệu, IndexedDB cho ảnh và video. Mỗi người dùng thử có dữ liệu riêng.
- Nạp lại dữ liệu mẫu: **Cấu hình thương hiệu → Nạp lại dữ liệu demo**.

### Luồng gợi ý (khoảng 5 phút)
1. **Kho nhà**: xem 6 căn mẫu QNT-001…006. QNT-004 chưa đạt cổng xác minh; QNT-006 đã cọc và đã dừng quảng bá.
2. **Trình soạn tin**: chọn QNT-001 → *Tạo bản nháp*. Hệ thống tự chạy kiểm duyệt: đối chiếu giá, diện tích, số phòng ngủ; chặn số điện thoại riêng và từ cấm; bắt buộc nêu nhược điểm. Tích xác nhận → **Duyệt**.
3. **Lịch đăng → + Tạo lịch**: hệ thống kiểm giới hạn số tin mỗi ngày, giãn cách giữa các tin và phạm vi đã duyệt, rồi tạo lịch.
4. **Hàng đợi & lỗi**:
   - *Chạy worker ngay*. Job thủ công chuyển sang *Chờ đăng thủ công* kèm thông báo.
   - Job mock có thể chọn kịch bản thành công, 429, 401 hoặc timeout. Timeout dẫn tới UNKNOWN và phải đối soát.
5. **Gói đăng thủ công**: copy caption, tải gói .zip, tự đăng, rồi dán URL bài để xác nhận. URL sai tên miền bị chặn.
6. **Thay đổi giá & hết hạn**: gửi sự kiện *PropertyChanged* với giá mới. Khi đó:
   - lịch chưa gửi chuyển sang tạm giữ;
   - phê duyệt cũ bị thu hồi;
   - bài cũ được đánh dấu *Cần cập nhật*, kèm việc cần làm.
7. **Khách quan tâm**: thêm lead. Chỉ lưu liên hệ khi khách đã đồng ý. Hệ thống đề xuất nóng/ấm/lạnh, tạo việc chăm sóc và soạn sẵn câu trả lời; Quí tự gửi.
8. **Hiệu quả / Chi phí / Trợ lý chiến lược**: KPI có định nghĩa; thiếu dữ liệu hiển thị N/A; cảnh báo khi chi đạt 80% ngân sách.

## Kiến trúc

| Lớp | Công nghệ |
|---|---|
| Giao diện | React 19 + TypeScript + Vite, react-router 7, giao diện tiếng Việt, responsive |
| Nghiệp vụ | `src/domain/*`: TypeScript thuần, không phụ thuộc giao diện, kiểm thử bằng Vitest |
| Lưu trữ demo | localStorage (`qnt-smart-marketing-db`, schema v3) + IndexedDB cho blob ảnh/video |
| Worker | Mô phỏng trong tab: chạy mỗi 30 giây, kiểm tra lại các cổng ngay trước khi gửi |
| Hosting | Cloudflare Workers + Static Assets. `worker/index.ts` phục vụ `/api/v1/health`; các đường dẫn khác trả về SPA |

### Thật hay giả lập

| Thành phần | Trạng thái |
|---|---|
| Rule engine kiểm duyệt, cổng xác minh, idempotency, revision và snapshot, outbox, audit | **Có thật** (chạy trong trình duyệt) |
| Đăng thủ công (gói đăng + xác nhận URL) | **Có thật** |
| Xử lý ảnh: crop theo tỷ lệ, watermark, ảnh bìa, che riêng tư, kiểm MIME bằng magic bytes, SHA-256 | **Có thật** (Canvas API) |
| Nhập CSV/XLSX, xuất CSV (chống CSV injection), sao lưu và khôi phục JSON có checksum | **Có thật** |
| Kết nối Facebook / Zalo / TikTok / YouTube API | **Tắt.** Chỉ có chế độ MANUAL và MOCK |
| "AI" soạn tin, kịch bản, trả lời khách | **Mẫu DNA (template fallback)**, không gọi nhà cung cấp AI nào |
| Đồng bộ SMART CRM | CRM chưa có API → xuất và nhập CSV thủ công |
| Đăng nhập nhiều người dùng, backend dùng chung | Chưa triển khai (bản LIVE cần auth server và cơ sở dữ liệu) |

## Phát triển

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 52 bài kiểm thử chấp nhận AC-01…AC-50 + bảo mật
npm run build      # typecheck + build ra dist/
npx wrangler deploy   # deploy lên Cloudflare Workers
```

## Kiểm thử

Tệp `tests/acceptance.test.ts` gồm 52 bài kiểm thử, ánh xạ tiêu chí chấp nhận **AC-01…AC-50** của đặc tả, cùng các kiểm thử seed và bảo mật. Một số ví dụ:
- không tạo lịch khi chưa duyệt hoặc chưa qua cổng xác minh;
- giá thay đổi thì thu hồi phê duyệt và giữ lịch;
- nhà đã cọc thì hủy lịch và tạo việc gỡ bài;
- timeout dẫn tới UNKNOWN, không gửi lại khi chưa đối soát;
- lead trùng được phát hiện;
- CPL bằng N/A khi chưa có lead;
- chặn số điện thoại riêng, CCCD và từ cấm.

## Bản đồ màn hình (S01–S43)

| Nhóm | Màn hình | Đường dẫn |
|---|---|---|
| Tổng quan | S01, S43, S02 | `/marketing`, `/marketing/help`, `/login` |
| Nguồn nhà | S03–S09, S32 | `/marketing/properties`, `/import`, `/duplicates`, `/properties/:id/verification`, `/properties/priority`, `/properties/:id/stop` |
| Nội dung | S10–S15 | `/marketing/composer`, `/contents/:id/variants`, `/contents/:id/preview`, `/scripts`, `/owner-campaign`, `/review/:id` |
| Ảnh & video | S16–S20 | `/marketing/media/images`, `/media/videos`, `/media/privacy` |
| Kênh & lịch | S21–S31 | `/marketing/channels`, `/groups`, `/calendar`, `/calendar/new`, `/batch`, `/jobs`, `/jobs/:id/manual`, `/posts`, `/posts/:id`, `/tasks/property-changes` |
| Khách & hiệu quả | S33–S42 | `/marketing/settings`, `/leads`, `/leads/:id`, `/leads/sync`, `/leads/:id/reply`, `/followups`, `/analytics`, `/costs`, `/strategy`, `/admin/audit` |

## Nguyên tắc DNA được cài vào phần mềm
- Không bao giờ công khai SĐT chủ nhà, CCCD, địa chỉ chính xác hay giá nội bộ. Số công khai duy nhất: **0985925315**.
- Chặn các cụm từ "giá sốc", "siêu phẩm", "cam kết tăng giá", "bao sổ" và mọi lời hối thúc.
- Bắt buộc nêu nhược điểm quan trọng (ví dụ hẻm cụt, lộ giới). Độ rộng hẻm đo ở đoạn hẹp nhất.
- Không bao giờ ghi nhận "đã đăng" khi chưa có bằng chứng (URL, ID hoặc xác nhận thủ công).

## Trợ lý Tiểu Yêu Tinh

Nút tiên nhỏ ở góc phải dưới mỗi màn hình. Bấm vào để chat, hỏi đáp và tổng kết số liệu:
"tổng kết hôm nay", "khách nóng", "lịch đăng hôm nay", "tin chờ duyệt", "tin cần cập nhật",
"hiệu quả kênh", "chi phí", mã căn như "QNT-001", "cách đăng tin", "quy tắc DNA".

- **Mặc định: ngoại tuyến.** Trả lời bằng cách tính trực tiếp trên dữ liệu trong trình duyệt
  (`src/domain/assistant.ts`), không gửi gì ra ngoài, không bịa số.
- **Bật AI Claude (tùy chọn).** Chủ phần mềm tự đặt khóa API lên Cloudflare:
  `npx wrangler secret put ANTHROPIC_API_KEY`. Khi có khóa, Worker (`POST /api/v1/assistant`)
  gửi câu hỏi kèm bản tóm tắt số liệu (không có liên hệ khách/chủ nhà) tới mô hình `claude-opus-5-5`.
  Đổi mô hình bằng biến `ASSISTANT_MODEL`. Gỡ khóa: `npx wrangler secret delete ANTHROPIC_API_KEY`.
  Lưu ý: link demo công khai, ai mở link cũng dùng được AI và tính phí vào tài khoản của khóa.
