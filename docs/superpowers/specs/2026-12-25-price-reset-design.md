# Giờ reset giá cầu thủ

## Mục tiêu

Cho biết giá của một thẻ đổi vào khung giờ nào (chu kỳ 2 giờ, mỗi khung khoảng 20 phút), không phải đo từng thẻ.

## Cơ sở

- Trong một mùa, thẻ được làm mới lần lượt theo ID cầu thủ. Xếp thẻ theo ID thì phút reset tăng dần gần như đều, nên biết giờ của vài **thẻ mốc** là suy ra được các thẻ còn lại.
- Có mùa không theo quy luật này. Vì vậy mỗi thẻ mốc được kiểm tra bằng các mốc bên cạnh (lệch tối đa 2 phút). Được bỏ tối đa 20% số mốc bị sai; vẫn không khớp thì không suy ra gì, chỉ hiện các thẻ do admin nhập.
- Không có nguồn chính thức. Giao diện luôn ghi rõ là số tham khảo.

## Mùa khó

- Từ 12 mốc trở lên, mùa trượt phép thử trên được thử lại bằng **chuỗi tăng dài nhất**: chịu được bậc nhảy (mùa phát hành nhiều đợt) và nhiều mốc sai hơn.
- Mỗi mốc lần lượt được giấu đi rồi đoán lại. Từ 80% mốc lệch không quá 5 phút là `estimated`; từ 75% lệch không quá 10 phút là `rough`; còn lại không tính.
- Có mùa không theo thứ tự ID chút nào (các mùa TOTY). Đặt `perCard: true` cho mùa đó: mỗi mốc chỉ dùng cho đúng thẻ của nó, ghi nhãn `reference`.

## Số liệu ban đầu (2026-12-25)

- Mốc `reference`: đọc 4–10 thẻ rải đều theo ID mỗi mùa ở một trang cộng đồng. Đọc 110 mùa, chỉ nạp những mùa khớp quy luật.
- Không nạp mùa mà từ 80% số mốc trở lên đúng bằng phút 0: có thể là giá trị mặc định chứ không phải số đo.
- ID cầu thủ: 1.565 người từ Data Center; phần còn lại ghép bằng tập mùa thẻ so với danh sách thẻ công khai của Nexon (đúng 1.143/1.145 khi đối chiếu với nhóm đầu).

## Dữ liệu

- `PlayerGameId`: `uic` → ID thật của cầu thủ. Lấy từ Data Center của Garena, ghép theo mùa + tên + lương + OVR (OVR ở đó thấp hơn 3). Bước `--stage=ids` của pipeline bổ sung cầu thủ mới.
- `PriceResetSeason`: các thẻ mốc của một mùa, kèm nguồn (`admin` hoặc `reference`), và cờ ẩn mùa.
- `PriceResetReport`: khách báo "vừa đổi giá". Mỗi người một lần cho mỗi thẻ trong một chu kỳ, tự xoá sau 90 ngày. Phân biệt người báo bằng địa chỉ mạng (chỉ lưu mã băm); địa chỉ này giả được, nên báo cáo chỉ dùng cho thẻ chưa có giờ và luôn ghi nhãn riêng.

Phút trong chu kỳ là số 0–119: 0–59 là giờ chẵn, 60–119 là giờ lẻ, theo giờ Việt Nam.

## Thứ tự ưu tiên khi hiện giờ

1. `measured`: thẻ mốc do admin nhập.
2. `estimated`: suy ra từ thẻ mốc. Mốc `reference` chỉ dùng để suy ra, không hiện nguyên giá trị.
3. `rough`, rồi `reference` (xem "Mùa khó").
4. `reported`: ít nhất 3 người báo, lệch nhau không quá 20 phút.
5. Không đủ căn cứ thì không hiện gì.

## Giao diện

- Trang chi tiết: khung giờ, đếm ngược, nhãn nguồn, nút báo "Vừa đổi giá".
- Trang theo dõi: giờ reset từng thẻ và sắp xếp theo thẻ sắp reset.
- Danh sách cầu thủ: lọc "Đang reset" (giờ hiện tại nằm trong khung của thẻ), "15/30 phút nữa", "1 giờ nữa" (giờ hiện tại cộng ngần ấy phút nằm trong khung) và khung tự chọn từ chẵn/lẻ mấy phút đến chẵn/lẻ mấy phút (khung của thẻ nằm trọn trong khoảng; khoảng ngắn hơn 20 phút thì khung phải mở suốt khoảng đó). Sắp xếp "Sắp reset giá": khung đóng sớm nhất lên đầu, rồi tới khung mở sớm nhất. Server lọc và xếp để phân trang đúng; chỉ gồm thẻ đã biết giờ, giao diện có ghi rõ.
- Admin `/admin/price-resets`: danh sách mùa và độ khớp, sửa thẻ mốc, ẩn mùa, xem báo cáo của khách. Quyền `priceResets.view` và `priceResets.edit`.
