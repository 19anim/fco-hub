# Thiết kế lại pipeline đồng bộ cầu thủ

Trạng thái: chờ duyệt (bản 2, thay hoàn toàn bản 1). Số liệu đo ngày 2026-12-24, chỉ đọc.

## Mục tiêu

- Đủ 100% mùa và thẻ của server VN, đúng sprite, đúng nền thẻ.
- Chạy tự động hằng đêm trên GitHub Actions; job cầu thủ không cần trình duyệt.
- Nguồn đổi cấu trúc thì dừng và báo lỗi, không làm hỏng dữ liệu đang có.

Không giữ lại luồng cũ. Mỗi loại dữ liệu lấy theo cách tốt nhất tìm được trên nguồn.

## Kết quả khảo sát

| Phát hiện | Hệ quả |
|---|---|
| Nguồn có 92.382 thẻ, database có 24.002 | Thiếu gần ba phần tư |
| API trả tối đa 100 thẻ và bỏ qua `page`. Cách cũ dừng khi hơn 100 thẻ cùng OVR | Mất phần lớn thẻ ở các mùa 17 đến 25 và LIVE |
| Lọc `pos` và `height` có tác dụng | Chia nhỏ được tới khi mọi nhóm dưới 100 thẻ |
| Thử trên mùa 24: 5.480 thẻ, 341 yêu cầu, 73 giây, 0 lỗi. Tại OVR 56, chia theo vị trí và chia theo chiều cao đều ra đúng 315 thẻ | Cách chia lấy đủ |
| Mùa LIVE có hơn 100 thẻ cùng OVR và cùng vị trí; chỉ chia theo vị trí hoặc chỉ theo chiều cao đều sót | Phải chia theo cả hai |
| Bộ lọc OVR dùng OVR gốc, còn `attrB` ở các mùa có phong độ là OVR sau cộng trừ | Chia theo khoảng lọc, không dựa vào `attrB` |
| Giá là giá máy chủ Hàn, giống nhau với mọi `sv`; mặt bằng giá trên nguồn đã giảm mạnh so với tháng 8 | Giá trong database đã lỗi thời |
| OVR trong trang chi tiết có thể khác danh sách (Pelé ICONTM: 124 và 127) | OVR hiển thị luôn lấy từ danh sách |
| Ảnh nền thẻ ở `fo4squad/assets/img/fo4cards/c{mã}.png`; cả 142 mùa đều có | Không cần Chromium |
| Sprite có hai nguồn, ảnh trùng từng byte: CSS của trang `fo4db`, và `badged.css` có đường dẫn cố định | Có nguồn dự phòng để đối chiếu |
| Giá có sẵn trong danh sách | Đổi giá không cần tải chi tiết |
| Bảng `players` và `playeraliases` rỗng, chỉ còn khoảng 60 MB dung lượng và index thừa | Bỏ được Nexon sync và alias |

Chạy thử toàn bộ ngày 2026-12-24: 142 mùa, 2.722 yêu cầu, 11 phút 24 giây, không lỗi, không nhóm nào còn bị cắt ở 100 thẻ. Kiểm tra lại bằng yêu cầu ngẫu nhiên: 3.308 thẻ, không thẻ nào nằm ngoài kết quả quét.

## Khi FIFAAddict thêm mùa hoặc đổi HTML, CSS

### Nguồn lấy

| Dữ liệu | Nguồn chính | Đối chiếu hoặc dự phòng |
|---|---|---|
| Danh sách mùa VN | Checkbox `season` có `server` chứa `vn` trong HTML `/fo4db` | Danh sách lần trước trong database |
| Toạ độ và ảnh sprite | CSS được liên kết trong chính trang `/fo4db` | `fco-upgrade-simulator/assets/images/badged.css` |
| Nền thẻ | `fo4cards/c{mã}.png` | Giữ ảnh cũ |

Tên file CSS và ảnh của FIFAAddict có hash và đổi mỗi lần họ deploy, nên luôn đọc liên kết từ HTML, không ghi cứng. Đọc HTML bằng `cheerio` theo thuộc tính (`name="season"`, `value`, `server`, lớp `y{mã}`), không phụ thuộc thứ tự thẻ.

### Mùa mới

Mỗi mùa được định danh bằng **mã số** (`y881` là `881`), không phải tên viết tắt. Trong một lượt chạy: phát hiện mã mới, lưu tên và thứ tự, lấy sprite, tải nền thẻ, quét toàn bộ thẻ, đưa thẻ vào đầu hàng đợi chi tiết. Không cần sửa code hay deploy.

### Mùa bị gỡ

Ví dụ thật: FSL (850) nay chỉ còn server KR, còn VN có EFSL (894). Mùa vắng 3 lượt thành công liên tiếp thì bị ẩn cùng thẻ của nó, không xoá. Nếu quay lại thì tự hiện.

### Nguồn đổi cấu trúc

Dữ liệu phải qua kiểm tra **trước khi ghi**:

- Số mùa ít nhất bằng 80% lần trước.
- Mỗi mùa có mã số, tên và cờ server.
- Mọi mã đều có toạ độ sprite; kích thước ảnh khớp với lưới khai báo trong CSS.
- Dòng thẻ có `uid`, `year`, `attrA` (lương), `attrB` (OVR), và `year` đúng mùa đang quét.

Nguồn chính lỗi thì thử dự phòng. Cả hai lỗi thì bước đó thất bại, dữ liệu cũ giữ nguyên, workflow báo đỏ. Không đính kèm HTML/CSS: trang nguồn vẫn mở được khi sửa parser. Bước danh sách thẻ vẫn chạy với danh sách mùa đã biết.

## Pipeline

### Bước 1: Mùa, sprite, nền thẻ (khoảng 150 yêu cầu)

- Chỉ tải lên Cloudinary khi nội dung ảnh đổi, so bằng ETag rồi mã băm.
- Mỗi mùa lưu cùng lúc URL ảnh sprite (đặt tên theo mã băm) và toạ độ. Ảnh và toạ độ không thể lệch nhau dù bị ngắt giữa chừng.
- Nền thẻ lưu thành phiên bản trong trang Assets (`cardTheme/{mã}`), nên admin vẫn xem lại và quay về bản cũ được. Ảnh do admin tải lên hoặc lưu trữ thì job không ghi đè.
- Client đọc sprite từ `/api/players/meta` và nền thẻ từ `/api/assets/public-map` theo mã mùa. `cardThemeRegistry.json` và ảnh sprite cục bộ chỉ còn là dự phòng.
- Mùa 210 và 215 hiện mượn nền 865; giữ ngoại lệ này trong cấu hình.

### Bước 2: Danh sách thẻ

Quét từng mùa bằng cách chia nhỏ dần:

1. Hỏi cả khoảng OVR. Trang trả đủ 100 thẻ thì tách khoảng làm hai và hỏi lại **cả hai phần**; `attrB` nhỏ nhất của trang chỉ là gợi ý chỗ tách.
2. Một OVR vẫn đầy thì chia theo chiều cao, giảm dần tới từng cm.
3. Một OVR và một chiều cao vẫn đầy thì chia theo 15 vị trí.
4. Thẻ có ở yêu cầu lớn mà mất ở các yêu cầu nhỏ (ví dụ không có chiều cao) thì hỏi thêm theo vị trí.
5. Vẫn đầy thì ghi mùa đó là "chưa đủ" và cảnh báo. Không bao giờ dừng im lặng.

Quét xong mùa nào ghi mùa đó, mùa có lần quét cũ nhất đi trước, mùa quét chưa tới 12 giờ thì bỏ qua. Vì vậy ngắt giữa chừng không cần lưu vị trí: lượt sau tự làm tiếp phần còn lại.

Không ghi một mùa nếu quá nửa số thẻ biến mất, hoặc quá nửa số thẻ mất cùng một trường (giá, CLB, kỹ năng, chân, vị trí chính): đó là nguồn đổi cấu trúc, không phải dữ liệu mới.

Thẻ vắng 3 lần quét đủ liên tiếp thì bị ẩn bằng cách đổi `source` thành `fifaaddict-vn:hidden`, vì mọi truy vấn của trang đều lọc theo `source`. Thẻ quay lại thì tự hiện. Thẻ của mùa đã ẩn cũng vậy.

Ghi theo lô. So sánh nội dung để chỉ ghi thẻ thật sự đổi. OVR, vị trí, lương hoặc CLB đổi thì đưa vào hàng đợi chi tiết; chỉ đổi giá thì không.

### Bước 3: UIC

UIC là mã của cầu thủ trên thẻ, cần cho team color. Danh sách thẻ và trang chi tiết không có mã này; trang squad maker của nguồn có, và API tìm kiếm của nó trả đúng cặp mã thẻ và UIC. Vì vậy không còn ghép theo tên và ngày sinh: cách cũ gán nhầm một số thẻ.

Đã làm trong `stages/uic.js` và `uicStore.js`:

- Chỉ hỏi những mùa và khoảng OVR có thẻ còn thiếu UIC, chia nhỏ bằng `seasonWalker` như bước 2. Mỗi yêu cầu trả tối đa 99 thẻ, không cần token riêng cho từng thẻ.
- Thẻ có UIC khác với nguồn thì được sửa. Quá nửa số UIC đã lưu của một mùa bị khác thì không ghi mùa đó: nguồn đã đổi mã, cần người xem lại.
- Thẻ mà trang tìm kiếm chưa có thì hỏi lại ở lượt sau.
- `--stage=uic --force` kiểm tra mọi thẻ, kể cả thẻ đã có UIC.
- Bộ lọc OVR của trang tìm kiếm dùng cùng số với danh sách thẻ, nhưng số nó trả về thấp hơn 3.

### Bước 4: Chi tiết

Một yêu cầu lấy đủ chỉ số, trait, lịch sử CLB, thông tin cá nhân. Hàng đợi ưu tiên: thẻ vừa đổi chỉ số, thẻ chưa có chi tiết theo OVR giảm dần, thẻ cũ nhất. Thẻ lỗi được hẹn lại theo thời gian tăng dần.

Đã làm trong `stages/details.js`, `detailStore.js` và `detailParser.js` (trang chi tiết tự tải bù cũng dùng `detailParser.js`):

- Ghi theo lô 50 thẻ. Thẻ ghi xong thì rời hàng đợi, nên lượt sau tự làm tiếp mà không cần lưu vị trí.
- Lô nào quá nửa thẻ không đọc được, thiếu cùng một trường cơ bản, hoặc sắp mất trait, CLB, giải đấu thì cả lượt dừng và lô đó không được ghi.
- Thẻ lỗi hẹn lại sau 1, 2, 4... tối đa 30 ngày (`detailFailures`, `detailRetryAt`).
- Mỗi lượt đọc lại tối đa 3.000 chi tiết cũ hơn 30 ngày (`--refresh`).
- Không ghi OVR, vị trí, CLB, chân thuận và kỹ thuật: các trường này lấy từ danh sách.

Các điểm của nguồn cần nhớ:

- Mỗi token chỉ xem được 2 thẻ, sau đó trả 401; danh sách thì không giới hạn. Trang của họ cũng xin token mới khi gặp 401. Vì vậy mỗi thẻ tốn 1,5 yêu cầu.
- Token được tính từ tham số `t`: hai yêu cầu trùng `t` nhận cùng một token, nên `t` phải luôn khác nhau.
- `attr` và `postlist` là giá trị hiện tại. `all_statchange` là tổng thay đổi gần đây, không phải điểm cộng cho từng chỉ số; code cũ cộng nhầm nên có thẻ hiện tốc độ 179 thay vì 55.
- OVR ở danh sách cao hơn `current_ovr` ở chi tiết đúng 3. Mùa đang có phong độ (26PL) cộng thêm `db.liveperf` vào cả hai số này, còn `attr` và `postlist` là điểm gốc, nên hiệu giữa OVR và điểm vị trí là 3 + phong độ.

### Bước 5: Đối soát

Báo cáo số mùa, thẻ mới, đổi, ẩn, thiếu chi tiết, thiếu UIC, thiếu ảnh, mùa chưa quét đủ. Lưu vào `SyncRun` và phần tóm tắt của Actions.

## Dung lượng database

Mỗi thẻ hiện chiếm khoảng 7 KB, nên 92.000 thẻ cần hơn 630 MB, vượt giới hạn 512 MB nếu dùng Atlas miễn phí. Vì vậy cần thu gọn trước khi nạp đủ:

- 34 chỉ số lưu dạng `{ mã: giá trị }`; tên tiếng Việt thêm lại khi trả API.
- Mô tả trait lưu một lần trong bảng danh mục, thẻ chỉ giữ mã và tên. Khoá danh mục là cặp (mã, tên) vì nguồn từng dùng một mã cho hai trait.
- Bỏ `raw`, `rawDescription`, `keyStats`, `dataQuality`, `_id` thừa trong mảng con, trường rỗng, và các link suy ra được từ mã thẻ.

Mục tiêu dưới 3,5 KB mỗi thẻ. Đo trên 24.002 thẻ thật (2026-12-24): 158,9 MB còn 47,9 MB, tức 2,1 KB mỗi thẻ; 92.000 thẻ cần khoảng 185 MB. Code ở `services/cardFormat.js` và `cardStore.js`, script chuyển đổi là `scripts/compact-cards.js`. API giữ nguyên định dạng trả về nên giao diện không phải đổi. Danh sách cầu thủ chỉ trả các trường cần hiển thị.

## Chạy trên GitHub Actions

| Mục | Thiết kế |
|---|---|
| `sync-players.yml` | Đã làm. 03:17 giờ Việt Nam mỗi ngày (viết theo UTC trong workflow: khi dùng `timezone`, không lượt nào theo lịch chạy trong đêm đầu), và chạy tay theo từng bước hoặc `dry_run` |
| `sync-events.yml` | Đã làm. Quét sự kiện mỗi 2 giờ, có cài Chromium (không cache, theo khuyến nghị của Playwright). Cron cũ trong Render đã bỏ: chỉ chạy khi server không ngủ, và bước đọc ngày trong popup thể lệ luôn trả rỗng vì Render không có Chromium. Ghim `ubuntu-24.04` vì Playwright 1.60 chưa hỗ trợ bản mới hơn |
| Chi phí | Repo public nên dùng runner chuẩn miễn phí |
| Chạy trùng | `concurrency` không huỷ lượt đang chạy, cộng với khoá trong MongoDB có hạn 5 phút |
| Giới hạn thời gian | Pipeline tự dừng gọn ở phút 100 và lưu tiến độ; Actions cắt ở phút 120. Lượt sau chạy tiếp |
| Tốc độ gọi nguồn | 3 luồng, tối đa 4 yêu cầu/giây toàn cục. Gặp 403, 429, 5xx thì giảm còn 1 luồng và chờ tăng dần; 10 lỗi liên tiếp thì dừng |
| Bảo mật | Quyền `contents: read`. Secrets chỉ cấp cho bước chạy sync, không chạy với pull request. Log của repo public ai cũng xem được nên không in URL kết nối hay token: lỗi của driver chứa địa chỉ máy chủ, `hideDatabase` xoá trước khi in |
| Cài đặt | `npm ci` có cache, không tải Chromium cho job cầu thủ |
| Báo lỗi | Workflow thất bại thì GitHub gửi email; Data Ops cảnh báo khi dữ liệu quá 36 giờ |

GitHub có thể chạy trễ lịch, và tự tắt lịch của repo public sau 60 ngày không có hoạt động. Cảnh báo 36 giờ trong Data Ops giúp phát hiện việc này.

**Ước tính:** danh sách cần khoảng 2.700 yêu cầu, tức 11 đến 12 phút (đã đo). Phần còn lại tải được khoảng 20.000 chi tiết mỗi lượt, nên nạp đủ lần đầu mất khoảng 4 đêm. Sau đó mỗi đêm chỉ tải thẻ mới và thẻ đổi, cộng 3.000 thẻ cũ nhất, khoảng 35 phút.

**Rủi ro lớn nhất:** FIFAAddict hoặc Garena có thể chặn IP của GitHub. Việc này được thử **đầu tiên**, bằng workflow chỉ đọc và không có secrets. Nếu bị chặn thì không tìm cách vượt qua, mà chạy cùng lệnh đó bằng Task Scheduler trên máy của chủ dự án.

## Cấu trúc code

`server/src/sync/`:

| File | Nhiệm vụ |
|---|---|
| `sourceClient.js` | Nơi duy nhất gọi FIFAAddict: token, giới hạn tốc độ, thử lại |
| `parsers.js` | Hàm thuần đọc HTML, CSS, JSON |
| `validators.js` | Kiểm tra dữ liệu trước khi ghi |
| `seasonWalker.js` | Thuật toán chia nhỏ, không biết gì về database |
| `stages/*.js` | `seasons`, `players`, `uic`, `details` |
| `syncSession.js` | Khoá, tiến độ, lịch sử chạy |
| `cli.js` | `npm run sync -- [--stage=] [--max-minutes=] [--dry-run]` |

Web server không chạy crawl nữa. Nút "Đồng bộ ngay" gọi `workflow_dispatch` của GitHub bằng token chỉ có quyền Actions của repo này.

## Số phận các job cũ

Đã xoá toàn bộ code trong bảng này. Phần server còn gọi nguồn khi có khách xem nằm ở `services/liveSource.js`.

| Job | Xử lý |
|---|---|
| Scrape Seasons, Scrape Card Themes | Thay bằng bước 1 |
| Discover by Season | Thay bằng bước 2 |
| Bulk Detail, hai job Backfill Club Career | Thay bằng bước 3 |
| Backfill UIC | Thay bằng bước 3, đọc theo mùa thay vì theo tên |
| Sync Nexon | Xoá; tên mùa lấy từ FIFAAddict |
| `discover`, `discover-v2`, `discover-pids`, `discover-hybrid`, `scrape-playwright`, `sync`, `sync-all`, `sync-full`, `resync` | Xoá |
| Cron sự kiện trong web server | Đã chuyển sang `sync-events.yml`; lỗi mở trình duyệt được báo thay vì bị nuốt. Sửa kèm: năm của khoảng ngày qua Tết Dương lịch, ngày cũ còn sót khi sự kiện mở lại, sự kiện bị ẩn khi quét thiếu trang. `POST /api/events/scan` đã bỏ, chạy tay bằng Data Ops hoặc GitHub |

Giữ `GET /api/enrichment/fifaaddict/seasons` vì trang Monetization đang dùng. Giữ hành vi của team color, danh sách đội theo giải, và tải bù khi mở trang chi tiết; riêng tải bù chỉ áp dụng cho thẻ chưa từng có chi tiết (hiện 2.451 thẻ không có trait bị tải lại mỗi lượt xem).

## Data Ops

Đã làm (`DataOpsPage.jsx`, `services/syncStatus.js`). Khi server chưa có `GITHUB_ACTIONS_TOKEN`, nút chạy được thay bằng liên kết sang GitHub. Nút Backfill UIC đã bỏ khi có bước 3.

Nút "Đồng bộ ngay", tiến độ từng bước, độ đầy đủ theo mùa, tuổi dữ liệu, cảnh báo, 10 lượt gần nhất kèm liên kết tới log Actions, và lần quét sự kiện gần nhất. Quyền `dataOps.run` để chạy, `dataOps.view` để xem, có audit log. Bỏ các nút cũ.

## Kiểm thử

- Parser và validator: HTML, CSS, JSON mẫu; gồm mùa mới, mùa gỡ, đổi hash CSS, thiếu toạ độ, đổi lưới sprite, HTML hỏng.
- `seasonWalker`: nguồn giả có hơn 100 thẻ cùng OVR, rồi cùng OVR và vị trí, thứ tự lộn xộn, lỗi giữa chừng.
- Pipeline: khoá, hết thời gian, chạy tiếp, chạy hai lần liên tiếp không ghi thừa.
- API: định dạng trả về trước và sau khi thu gọn phải giống nhau.

## Thứ tự triển khai

1. Workflow thử kết nối từ GitHub tới FIFAAddict và Garena.
2. Client nguồn, parser, validator, `seasonWalker`, kèm test.
3. Bước 1 và phần client đọc sprite, nền thẻ từ API.
4. Thu gọn dữ liệu, có script chuyển đổi.
5. Bước 2 đến 5, pipeline, dòng lệnh.
6. Workflow, API, Data Ops.
7. Xoá code cũ, cập nhật `CLAUDE.md` (đã làm). Dọn 39 lượt kẹt, collection `players`, `playeraliases` và index thừa: chờ chủ dự án đồng ý.

Trước lần ghi đầu tiên vào database thật: sao lưu, chạy `--dry-run`, chủ dự án duyệt báo cáo.

## Hoàn thành khi

- Mọi mùa VN có sprite và nền thẻ đúng; mọi mùa có trạng thái "quét đủ".
- Một mùa mới xuất hiện trên nguồn thì lên web sau một lượt chạy, không cần sửa code.
- Ngắt giữa chừng rồi chạy lại thì hoàn tất, không để lại lượt kẹt.
- Nguồn trả dữ liệu hỏng thì database không đổi và workflow báo đỏ.
- Workflow chạy thành công 3 đêm liên tiếp.

## Ngoài phạm vi

Sửa trang Theo dõi, đổi giao diện tìm kiếm cầu thủ, thống kê trận đấu Nexon.
