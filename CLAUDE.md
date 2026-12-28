# FCO Hub ("FCO Đá Phím")

Trang công cụ và dữ liệu cho game FC Online (server VN). Giao diện công khai bằng tiếng Việt, trang admin bằng tiếng Anh.

- `client/`: React 19, Vite, React Query, Zustand, Tailwind 4. Deploy trên Netlify (`netlify.toml`).
- `server/`: Express 4, Mongoose (MongoDB), ES modules. Deploy trên Render (`render.yaml`).
- Netlify chuyển tiếp `/api/*` sang Render. Khi dev, client gọi `http://localhost:5000` (đổi bằng `VITE_API_URL`).

## Lệnh

Không có `package.json` ở gốc repo; chạy trong từng thư mục.

| Việc | `client/` | `server/` |
|---|---|---|
| Dev | `npm run dev` (cổng 5173) | `npm run dev` (cổng 5000) |
| Test | `npm test` | `npm test` |
| Khác | `npm run lint`, `npm run build` | `npm run test:assets` |

## Trang công khai

`client/src/App.jsx` chỉ định tuyến `/admin/*`. Mọi đường dẫn khác vào `client/src/fco/FcoApp.jsx`, nơi **tự định tuyến** bằng `parsePath`/`routeUrl` và `history.pushState`, không dùng `<Route>`. Thêm trang mới thì sửa `NAV_ITEMS`, `VIEW_PATHS`, `parsePath` và phần render trong file này. Hash cũ (`#/db`...) và `/doi-hinh` được chuyển sang đường dẫn mới.

Các view nằm trong `client/src/fco/views/`:

| Đường dẫn | View | Chức năng |
|---|---|---|
| `/players` (mặc định) | `DatabaseView` | Tìm và lọc cầu thủ: vị trí, mùa thẻ, OVR, lương, giá, giải/CLB/quốc gia, chân, kỹ năng, workrate, thể hình, danh tiếng, chỉ số, trait. Có sắp xếp, phân trang, giờ reset giá từng thẻ, lọc theo giờ reset (đang reset, 15/30/60 phút nữa, khung chẵn/lẻ tự chọn; `ResetFilter`) và sắp "Sắp reset giá", tự tải lại mỗi 30 giây; bộ lọc lưu trên URL |
| `/players/:id` | `DetailView` | Chỉ số chi tiết theo vị trí, cấp thẻ, level, bonus team color, giờ reset giá và nút báo "Giá vừa đổi?", tab tính OVR huấn luyện, các mùa thẻ khác của cùng cầu thủ |
| `/events` | `EventsView` | Sự kiện và tin tức còn hạn, chia nhóm sắp hết hạn / đang diễn ra / chưa rõ hạn, mở hàng loạt |
| `/videos` | `VideosView` | Video YouTube và gợi ý mua sắm; nội dung lấy từ mục Monetization trong admin |
| `/upgrade` | `UpgradeView` | Giả lập nâng cấp thẻ +1 đến +13, tối đa 5 phôi, 5 vạch, có chế độ an toàn. Tỷ lệ ở `upgradeConfig.js` |
| `/squad-maker` | `SquadView` | Xếp đội hình: sơ đồ, kéo thả, chỉ dẫn cầu thủ, trần lương, OVR trung bình từng tuyến, team color trực tiếp. Lưu ở trình duyệt, có nút sao chép liên kết |
| `/squad-maker?s=...` | `SquadLinkView` | Xem đội hình từ liên kết, bản nháp của người xem giữ nguyên tới khi bấm "Dùng đội hình này". Cả đội hình nằm trong địa chỉ, không ghi database; định dạng và số phiên bản ở `squadLink.js` |
| `/squad-sharing` | `SquadSharingListView` | Danh sách đội hình chia sẻ (100 bản mới nhất) |
| `/squad-sharing/:id` | `SquadSharingView` | Xem đội hình theo tình huống tỷ số: hòa (mặc định), đang dẫn, đang thua |
| `/squad-sharing/new`, `/:id/edit` | `SquadSharingCreateView` | Tạo/sửa; **chỉ tài khoản admin có quyền `squadSharing.*`** |
| `/compare` | `CompareView` | So sánh tối đa 4 cầu thủ: chỉ số nhóm, chỉ số chi tiết, thông tin (`compareRows.js`). Địa chỉ `?ids=` luôn ghi các thẻ đang so sánh để chia sẻ (`compareLink.js`) |
| `/watchlist` | `WatchlistView` | Cầu thủ đã đánh dấu theo dõi. Lọc theo tuyến, sắp xếp (`watchlistRows.js`, có "Sắp reset giá"), báo thẻ không còn trong dữ liệu |

Khách không có tài khoản: danh sách theo dõi, so sánh và đội hình nháp đều nằm trong `localStorage`.

## Trang admin (`/admin`)

Đăng nhập bằng session cookie. Vai trò `owner` có toàn quyền; `manager` theo danh sách permission. Trang ở `client/src/pages/admin/`.

| Trang | Chức năng |
|---|---|
| Overview | Tình trạng hai job đồng bộ, số nội dung đang đăng, vị trí đang bật, lượt hiển thị và bấm 30 ngày; mỗi ô chỉ hiện khi có quyền xem trang tương ứng |
| Monetization | Tạo, sửa, đăng, gỡ, lưu trữ, nhân bản: video YouTube, link affiliate, banner tài trợ, ô quảng cáo, CTA |
| Placements | Bật/tắt và chỉnh vị trí hiển thị |
| Analytics | Lượt hiển thị và lượt bấm |
| Data Ops | Tình trạng hai job đồng bộ (cầu thủ, sự kiện), cảnh báo khi quá 36 giờ hoặc 6 giờ chưa có lượt thành công, độ đầy đủ theo mùa, 10 lượt gần nhất, nút chạy ngay. API: `/api/admin/sync` (`services/syncStatus.js`). Nút chạy ngay cần `GITHUB_ACTIONS_TOKEN` trên Render (token chỉ có quyền Actions của repo này); chưa có thì trang dẫn sang GitHub |
| Price Resets | Giờ reset giá: nhập giờ của thẻ mốc, xem mùa nào tính được, ẩn mùa, xem báo cáo của khách. Quyền `priceResets.view` / `priceResets.edit` |
| Assets | Ảnh dùng chung trên Cloudinary: tải lên, thay phiên bản, quay lại bản cũ, lưu trữ, xoá |
| Users | Tạo manager, phân quyền, khoá, đặt lại mật khẩu |
| Audit Log | Nhật ký thao tác admin |
| Settings | Thông tin tài khoản, đổi mật khẩu |

## Backend

Route khai báo ở `server/src/server.js`, theo mẫu `routes/` → `controllers/` → `services/` → `models/`.

- **Cầu thủ** (`/api/players`): cả danh sách lẫn chi tiết đều đọc `PlayerEnrichment` (nguồn FIFAAddict); `?ids=` lấy đúng các thẻ đó, tối đa 100 mã mỗi lần (client chia lô bằng `fetchPlayersByIds`); `?resetAhead=<phút>` lấy thẻ mà sau ngần ấy phút sẽ đang trong khung reset (0 là ngay lúc này), `?resetFrom=&resetTo=` (0–119) lấy thẻ có khung nằm trọn trong khoảng đó, `sort=reset` xếp theo giờ đó và bỏ thẻ chưa biết giờ (`priceResets.soonest`, đọc mọi mùa một lần, giữ 5 phút); trang chi tiết tự tải bù thẻ chưa từng có chi tiết.
- **Pipeline cầu thủ** (`server/src/sync/`): `npm run sync` đồng bộ mùa, sprite, nền thẻ, danh sách thẻ của mọi mùa, UIC (mã cầu thủ, dùng cho team color), ID thật của cầu thủ (`ids`, dùng cho giờ reset giá, tối đa 300 tên mỗi đêm) rồi chi tiết từng thẻ; `--stage=seasons|players|uic|ids|details` chạy riêng một bước, `--dry-run` chỉ báo cáo, `--stage=uic --force` kiểm tra lại UIC của mọi thẻ. Ngắt giữa chừng thì chạy lại lệnh cũ để làm tiếp; có khoá chống chạy trùng (`SyncLock`, hết hạn sau 5 phút). Bước chi tiết đọc khoảng 2,7 thẻ mỗi giây và dừng nhận việc mới sau `--max-minutes` (mặc định 100); `--refresh` là số chi tiết cũ hơn 30 ngày được đọc lại. Không có `--dry-run` là **ghi vào database trong `.env`** và tải ảnh lên Cloudinary. Chạy tự động 03:17 giờ Việt Nam mỗi đêm bằng `.github/workflows/sync-players.yml` (cần Secrets `MONGODB_URI`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`); chạy tay ở tab Actions, chọn được bước và `dry_run`. Log Actions ai cũng xem được: lỗi in ra phải qua `hideDatabase` (`sync/summary.js`). Thiết kế: `docs/superpowers/specs/2026-12-24-player-sync-pipeline-design.md`.
- **Cách lưu thẻ**: `PlayerEnrichment` lưu dạng gọn (`attributes`, `ratings`, `traitIds`...), API vẫn trả dạng cũ (`detailedStats`, `positionRatings`, `traitsDescription`...). Luôn ghi bằng `saveCard` và đọc bằng `expandCards` (`services/cardStore.js`); thêm trường thì sửa `services/cardFormat.js`. `node scripts/compact-cards.js` chuyển thẻ dạng cũ: mặc định chỉ đo, `--write` là **sao lưu rồi ghi vào database trong `.env`**, `--restore=<file>` để khôi phục.
- **Giờ reset giá** (`/api/price-resets`, `services/priceReset.js` tính, `services/priceResetStore.js` đọc/ghi): không có nguồn chính thức. Trong một mùa, thẻ được làm mới theo thứ tự ID cầu thủ, nên vài thẻ mốc (`PriceResetSeason`) và ID (`PlayerGameId`) cho ra giờ của cả mùa; mùa nhiễu thì ghi "ước tính thô", mùa không khớp thì không tính; mùa không theo thứ tự ID (TOTY...) đặt `perCard` để mỗi mốc chỉ dùng cho thẻ của nó. Phút là 0–119 theo giờ Việt Nam (60 trở lên là giờ lẻ). Khách báo lưu ở `PriceResetReport`, cần 3 người khớp nhau và chỉ dùng cho thẻ chưa có giờ. Thiết kế: `docs/superpowers/specs/2026-12-25-price-reset-design.md`.
- **Sự kiện** (`/api/events`): `.github/workflows/sync-events.yml` quét mỗi 2 giờ bằng `npm run sync:events` (`sync/eventsCli.js`, `fcoCrawler.js`, `eventScanSync.js`; `-- --dry-run` chỉ in kết quả). Cần Chromium vì nhiều trang sự kiện chỉ hiện ngày trong popup, nên web server không tự quét nữa. Ngày lưu dạng 0 giờ UTC của ngày Việt Nam (`vietnamDay`). Sự kiện vắng mặt 2 lần quét đầy đủ liên tiếp sẽ bị ẩn; lần quét thiếu trang thì không tính.
- **Gọi FIFAAddict**: chỉ qua `sync/sourceClient.js` (token, tốc độ, thử lại). Phần server còn gọi khi có khách xem nằm ở `services/liveSource.js`: chi tiết còn thiếu, team color, đội theo giải. Server không tự chạy job nào.
- **Team color** (`/api/team-colors/evaluate`): gọi FIFAAddict rồi lưu kết quả vào `TeamColorCatalog` và `TeamColorObservation`.
- **Monetization công khai** (`/api/monetization`): feed theo placement, ghi hiển thị/click. Placement mặc định ở `services/seedPlacements.js`, ghi đè lại `page`, `supportedTypes` mỗi lần server khởi động; `label` và `defaultLimit` chỉ đặt lúc tạo, sau đó admin sửa được.
- **Assets** (`/api/assets/public-map`): client đọc qua `AssetProvider`/`useAssets`. Danh mục hợp lệ ở `services/assetService.js`. Server cần biến môi trường Cloudinary mới khởi động được.
- **Meta usage** (`/api/usage`): thống kê từ trận đấu Nexon, cần `NEXON_API_KEY`. Hiện không có trang nào dùng.
- **Xem trước link**: `client/netlify/edge-functions/player-preview.js` chèn thẻ meta và `canonical` cho bot mạng xã hội và công cụ tìm kiếm ở `/players/:id`.
- **Sitemap**: `client/public/sitemap.xml` là các trang chính (viết tay). `/sitemap-players.xml` là các trang cầu thủ, Netlify chuyển tiếp sang `/api/sitemap/players.xml`: không có `page` thì trả danh sách tệp, `?page=1` trả 10.000 thẻ. CDN giữ bản cũ 1 ngày.

## Quy ước

- Gọi API trong app công khai qua `fco/api.js`, `fco/queries.js` và khoá trong `fco/queryKeys.js`.
- Ô tìm kiếm gọi backend dùng `utils/backendSearch.js` (tối thiểu 2 ký tự) và `useDebouncedValue`.
- Mỗi view gọi `useDocumentMeta` để đặt tiêu đề và thẻ SEO.
- Vị trí lệch bên (LCB, RCM, LS...) quy về vị trí gốc bằng `resolvePositionCode` trong `fco/constants.js`.
- Quyền admin mới: thêm vào `client/src/components/admin/adminPermissions.js` để cấp được cho manager.
- `.github/workflows/test.yml` chạy test cả hai phía và build client cho mỗi PR.
- Route ghi dữ liệu phải có `adminAuth` và `requirePermission(...)`; `server/src/routes/writeRouteAuth.test.js` kiểm tra route chạy job; thêm route ghi thì thêm vào đó.
- Thêm vị trí quảng cáo: sửa `seedPlacements.js`, `livePlacements.js` và `adPlacementShapes.js`.
- CSS trang công khai ở `client/src/fco/styles/`; admin dùng Tailwind.
- Tài liệu thiết kế các tính năng đã làm: `docs/superpowers/specs/` và `plans/`.

## Cẩn thận

- **Collection cũ:** `players` và `playeraliases` trong database không còn code nào dùng, chưa xoá.
- **Code cũ, không được route tới:** các file `.jsx` nằm trực tiếp trong `client/src/pages/` (không tính `pages/admin/`), cùng `Sidebar`, `TopNav`, `Header`, `TaxCalculator`, `PlayerTable`, `QuickActionCard`, `EventCard`, `YouTubeEmbed`, `AdSlot` trong `client/src/components/`. Đừng sửa nhầm vào đây.

## Vấn đề đã biết (ghi nhận 2026-12-24; sửa xong thì xoá dòng tương ứng)

- `npm run lint` ở client không còn lỗi, còn 19 cảnh báo (phần lớn là `set-state-in-effect`). CI chỉ chặn khi có lỗi.
