# TechDocs Archive — Thư viện Dịch thuật & Chú giải Tài liệu Kỹ thuật

**TechDocs Archive** là nền tảng đọc tài liệu kỹ thuật đa sách (Warm Sepia Light & Nocturne Dark), lưu trữ các bản dịch tiếng Việt trọn vẹn từ tài liệu chuyên môn tiếng Anh kèm giải nghĩa cơ chế tầng thấp, đánh dấu đọc dở theo từng đoạn văn và phân tích đối chiếu công nghệ hiện đại.

## Kiến trúc Thư mục (Plug-and-Play Đa Tài liệu)

Toàn bộ phần giao diện (`src/`) và trình biên dịch (`scripts/build_site.py`) hoàn toàn độc lập với nội dung. Khi muốn thêm tài liệu mới, bạn chỉ cần thêm **1 thư mục con** vào `library/`:

```text
├── library/                   # Chứa toàn bộ các tài liệu (mỗi tài liệu là 1 thư mục riêng)
│   ├── _template/             # Thư mục mẫu dùng để nhân bản khi thêm sách/PDF mới
│   └── game-hacking-2016/     # Tài liệu #1: Game Hacking (Nick Cano, 2016 → 2026)
│       ├── doc.json           # Cấu hình metadata, danh sách chương, sơ đồ
│       ├── glossary.json      # (Tùy chọn) Từ điển thuật ngữ song ngữ
│       ├── landscape.json     # (Tùy chọn) Báo cáo đối chiếu hiện đại
│       ├── assets/figures/    # (Tùy chọn) Hình ảnh minh họa gốc
│       └── chapters/*.md      # Nội dung dịch thuật + khối :::concept, :::modern2026
├── src/                       # Giao diện Web dùng chung cho mọi tài liệu
├── scripts/
│   ├── build_site.py          # Quét library/* và biên dịch ra docs/
│   ├── verify_site.py         # Kiểm định tự động toàn bộ catalog & tài liệu
│   └── pdf_tools/             # Tiện ích bóc tách text và hình ảnh từ PDF
└── docs/                      # Đầu ra tĩnh phục vụ trực tiếp trên GitHub Pages
```

## Quy trình Thêm Tài liệu Mới (chỉ 3 bước)

1. Nhân bản `library/_template/` thành `library/<ten-tai-lieu>/`.
2. Điền thông tin vào `doc.json`, đặt các tệp chương Markdown vào `chapters/` và hình ảnh vào `assets/figures/`.
3. Chạy biên dịch & kiểm định:

```bash
python scripts/build_site.py
python scripts/verify_site.py
```

Sau khi chạy xong, đẩy lên GitHub là tài liệu mới tự động xuất hiện trên Kệ Thư viện của trang web mà không cần sửa bất kỳ dòng code nào trong `src/`.

## Tính năng Chính

- **Chuyển đổi Giao diện Sáng / Tối (`T`):** Mặc định là **Warm Sepia (Light)** dịu mắt như trang sách kết hợp font tiêu đề **Newsreader**, hỗ trợ chuyển sang **Warm Nocturne (Dark)** bất cứ lúc nào.
- **Đánh dấu đọc dở & Tự động lưu vị trí (`B`):** Cắm cờ trực tiếp vào từng đoạn văn kèm ghi chú cá nhân và tự động ghi nhớ phần trăm/đoạn văn đang dừng theo từng tài liệu.
- **Tìm kiếm toàn văn (`Ctrl+K`) & Phóng to sơ đồ:** Tra cứu tức thì trong tài liệu đang mở, hỗ trợ công thức toán LaTeX (KaTeX) và chế độ đọc tập trung (`F`).
