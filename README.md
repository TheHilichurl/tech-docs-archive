# Game Hacking: Phát triển Bot Tự hành cho Trò chơi Trực tuyến (Bản dịch Tiếng Việt & Phân tích Kỹ thuật 2026)

> Bản dịch đầy đủ tiếng Việt từ nguyên tác **Game Hacking: Developing Autonomous Bots for Online Games** của **Nick Cano** (No Starch Press, 2016), kèm hệ thống **Giải nghĩa Khái niệm Kỹ thuật chuyên sâu** và **Đánh giá Đối chiếu Công nghệ & Bảo mật 2016 → 2026**.

## Điểm nổi bật của dự án

- **Dịch thuật trọn vẹn 4 Phần / 12 Chương + Lời mở đầu**: Bảo toàn 100% cấu trúc chương mục, **44 hình minh họa gốc (Figures)**, **25 bảng tham chiếu (Tables)**, **60 đoạn mã nguồn (Listings)** bằng C++ / x86 Assembly / Lua và toàn bộ ghi chú kỹ thuật từ tác giả.
- **Làm rõ Khái niệm Kỹ thuật (`:::concept`)**: Bổ sung hàng chục khối giải phẫu cơ chế hệ điều hành Windows, quản lý bộ nhớ ảo, thứ tự byte Little-Endian, IEEE-754, bảng hàm ảo (`VFTable`), ABI gọi hàm, cấu trúc nội bộ MSVC STL, đường ống đồ họa và thuật toán điều khiển/tìm đường `A*`.
- **Đánh giá Khách quan & Cập nhật 2026 (`:::modern2026`)**: Đối chiếu trung thực từng công cụ và kỹ thuật trong sách năm 2016 với thực tế tháng 12/2026 (chuyển dịch x86 → x64 ABI, OllyDbg → x64dbg/Ghidra/IDA Pro 9, engine dumpers UE5/IL2CPP, `ObRegisterCallbacks` / VAD / NMI stack walk, PCIe DMA vs UEFI Secure Boot + TPM 2.0 + VBS/HVCI + IOMMU, và Behavioral ML như VACNet 3.0).
- **Giao diện Web Dark Mode Hiện đại & Responsive**: Hỗ trợ máy tính và điện thoại, tìm kiếm toàn văn (`Ctrl+K`), bộ lọc chế độ đọc, chỉnh cỡ chữ, phóng to sơ đồ minh họa và từ điển tra cứu thuật ngữ song ngữ.

## Cấu trúc dự án

- `content/chapters/`: 13 tệp Markdown dịch thuật kèm khối `:::concept` và `:::modern2026`.
- `content/glossary.json`: Từ điển thuật ngữ kỹ thuật song ngữ Anh – Việt.
- `content/landscape2026.json`: Dữ liệu báo cáo đối chiếu 7 trụ cột công nghệ 2016 → 2026.
- `src/`: Mã nguồn giao diện tĩnh (`index.html`, `styles.css`, `app.js`).
- `scripts/`: Bộ công cụ Python trích xuất hình ảnh, biên dịch Markdown/Pygments sang JSON tĩnh (`build_site.py`) và kiểm định chất lượng (`verify_site.py`).
- `docs/`: Đầu ra tĩnh sẵn sàng phục vụ trực tiếp trên GitHub Pages.

## Biên dịch và kiểm thử cục bộ

```bash
python scripts/build_site.py
python scripts/verify_site.py
python -m http.server 8080 --directory docs
```

*Lưu ý: Tài liệu chỉ phục vụ mục đích nghiên cứu học thuật về kiến trúc hệ thống, dịch ngược (reverse engineering) và kỹ thuật bảo mật trò chơi (Game Security / Anti-Cheat Engineering).*
