# Chương 5: HTTP Request Smuggling, XXE & Bảo mật Giải tuần tự hóa (Deserialization)

## 5.1. Rủi ro Kiến trúc tại Biên Bộ phân tích Cú pháp (*Parser Boundary Risks*)

Nếu các lỗ hổng ở Chương 4 bắt nguồn từ việc hòa trộn giữa *Mã lệnh* và *Dữ liệu* trong một trình thông dịch đơn lẻ, thì bốn lớp lỗ hổng trọng yếu của Chương 5 — **HTTP Request Smuggling (`WSTG-INJT-15`)**, **XML External Entity (`WSTG-INJT-06`)**, **Insecure Deserialization (`WSTG-INJT-22`)** và **Cloud-Native SSRF (`WSTG-INJT-18`)** — xuất phát từ một gốc rễ kiến trúc sâu hơn ở tầng giao thức và tầng định dạng dữ liệu: **sự bất đồng bộ giữa các bộ phân tích cú pháp (*parser differentials*)** và **việc cấp quá nhiều năng lực thực thi tự động cho bộ phân tích dữ liệu (*over-capable parsers*)**.

Trong kiến trúc ứng dụng web phân tán hiện đại, một yêu cầu từ người dùng hiếm khi đi thẳng tới tiến trình ứng dụng. Nó lần lượt đi qua CDN, tường lửa WAAP, bộ cân bằng tải (Load Balancer), Reverse Proxy, API Gateway, bộ phân tích định dạng (XML/JSON/Binary Deserializer) rồi mới chạm tới logic nghiệp vụ và hạ tầng đám mây phía sau. Mỗi ranh giới chuyển giao dữ liệu giữa hai thành phần độc lập đều ẩn chứa nguy cơ lệch chuẩn ngữ nghĩa nếu hệ thống không áp đặt quy tắc chuẩn hóa nghiêm ngặt theo đặc tả RFC và nguyên tắc đặc quyền tối thiểu.

```mermaid
flowchart LR
    Client["Trình khách\n(HTTP/2 · HTTP/3)"] --> Edge["Tầng Biên\n(CDN / Load Balancer)"]
    Edge -->|"Chuyển đổi giao thức\nRủi ro: Desync / H2.CL"| AppGW["Reverse Proxy / Gateway"]
    AppGW -->|"Phân tích thân gói tin\nRủi ro: XXE · Deserialization"| App["Máy chủ Ứng dụng\n(Parser & Business Logic)"]
    App -->|"Yêu cầu Egress\nRủi ro: SSRF → IMDS"| Cloud["Dịch vụ Nội bộ &\nCloud Metadata (IMDSv2)"]
```

---

## 5.2. Giải phẫu Bất đồng bộ Phân tích HTTP & Request Smuggling (`WSTG-INJT-15`)

### Cơ chế Xác định Ranh giới Thông điệp trong HTTP/1.1 (RFC 9112)

Để tối ưu hiệu năng mạng, kết nối TCP giữa Reverse Proxy phía trước (*Frontend*) và máy chủ ứng dụng phía sau (*Backend*) thường được tái sử dụng cho nhiều yêu cầu nối tiếp nhau (*HTTP Keep-Alive / Connection Pooling*). Trên cùng một luồng byte TCP liên tục, hai bên phải hoàn toàn nhất trí về vị trí kết thúc của yêu cầu thứ $k$ và vị trí bắt đầu của yêu cầu thứ $k+1$.

Giao thức HTTP/1.1 (đặc tả **RFC 9112**) quy định hai cơ chế cơ bản để phân định độ dài thân thông điệp (*message body*):

1. **`Content-Length` (CL):** Khai báo chính xác số byte của phần thân bằng một số nguyên không âm.
2. **`Transfer-Encoding: chunked` (TE):** Chia phần thân thành các khối nối tiếp nhau; mỗi khối có tiền tố độ dài dạng thập lục phân và kết thúc toàn bộ thông điệp bằng khối kích thước `0` theo sau là hai cặp `CRLF`.

**HTTP Request Smuggling (HTTP Desynchronization)** xảy ra khi *Frontend* và *Backend* diễn giải ranh giới của cùng một luồng yêu cầu theo hai cơ chế khác nhau. Phần dữ liệu mà bên này coi là phần đuôi của yêu cầu thứ nhất lại bị bên kia xem là phần đầu của một yêu cầu hoàn toàn mới trong hàng đợi kết nối dùng chung, dẫn tới hiện tượng lệch pha (*desynchronization*), nhiễm độc bộ đệm (*cache poisoning*), bỏ qua lớp kiểm soát truy cập ở tầng biên hoặc trộn lẫn phản hồi giữa các phiên người dùng khác nhau.

```mermaid
sequenceDiagram
    participant F as Frontend Proxy (Đọc ranh giới theo Quy tắc A)
    participant Pool as Kết nối Keep-Alive Dùng chung
    participant B as Backend Server (Đọc ranh giới theo Quy tắc B)
    Note over F,B: Khi xuất hiện tiêu đề mơ hồ hoặc chuyển đổi giao thức không chặt
    F->>Pool: Chuyển tiếp toàn bộ luồng byte như 1 yêu cầu đơn lẻ (R1)
    Pool->>B: Backend cắt sớm ranh giới R1 theo quy tắc khác
    Note over B: Phần dư của R1 bị giữ lại trong bộ đệm đọc của Backend
    F->>Pool: Chuyển tiếp yêu cầu hợp lệ kế tiếp của người dùng khác (R2)
    Pool->>B: Backend ghép phần dư của R1 vào trước R2 -> Lệch pha hàng đợi!
```

### Phân loại Các Mô hình Bất đồng bộ Giao thức Trọng yếu

Trong kiểm thử xác minh kiến trúc theo `WSTG-INJT-15`, kỹ sư AppSec cần đánh giá năm dạng lệch chuẩn phổ biến nhất giữa các lớp trung gian:

| Mô hình Desync | Cơ chế Bất đồng bộ Cốt lõi | Nguyên nhân Kỹ thuật Thường gặp |
|---|---|---|
| **CL.TE** | Frontend phân định độ dài theo `Content-Length`; Backend ưu tiên `Transfer-Encoding: chunked`. | Frontend không hỗ trợ hoặc bỏ qua tiêu đề `Transfer-Encoding` (đặc biệt khi tiêu đề có khoảng trắng/dạng biến thể phi chuẩn), trong khi Backend tuân theo RFC 9112 ưu tiên `TE`. |
| **TE.CL** | Frontend xử lý theo `Transfer-Encoding: chunked`; Backend bỏ qua `TE` và đọc theo `Content-Length`. | Backend là máy chủ cũ không tuân thủ đầy đủ chunked encoding hoặc bị nhầm lẫn khi tồn tại tiêu đề `TE` lồng nhiều giá trị. |
| **TE.TE (Obfuscated TE)** | Cả hai phía đều hỗ trợ `Transfer-Encoding`, nhưng chỉ một phía chấp nhận biến thể cú pháp sai chuẩn (ví dụ có dấu tab, chữ hoa/thường lạ hoặc hai dòng tiêu đề `Transfer-Encoding` trùng lặp). | Thiếu bộ chuẩn hóa nghiêm ngặt (*strict header normalization*) bác bỏ mọi tiêu đề không khớp hoàn toàn cú pháp ABNF của RFC 9112. |
| **H2.CL & H2.TE Downgrade** | Trình khách kết nối Frontend bằng **HTTP/2** (phân định khung nhị phân theo `DATA frame`), nhưng Frontend hạ cấp (*downgrade*) xuống **HTTP/1.1** để nói chuyện với Backend. | Frontend chuyển tiếp nguyên văn tiêu đề `content-length` sai lệch với tổng kích thước khung HTTP/2, hoặc không lọc bỏ tiêu đề `transfer-encoding` vốn bị cấm trong HTTP/2 (RFC 9113 mục 8.2.2), hoặc để lọt ký tự xuống dòng `CRLF` bên trong tên/giá trị tiêu đề nhị phân HTTP/2. |
| **CL.0 & Client-Side Desync** | Frontend chuyển tiếp phần thân theo `Content-Length`, nhưng Backend hoàn toàn bỏ qua phần thân đối với một số đường dẫn tĩnh hoặc mã lỗi rồi vẫn giữ kết nối Keep-Alive mở. | Ứng dụng hoặc máy chủ tệp tĩnh đọc xong dòng yêu cầu và trả phản hồi ngay mà không rút cạn (*drain*) toàn bộ byte thân gói tin còn lại trong bộ đệm socket trước khi tái sử dụng kết nối. |

:::concept Giải nghĩa Kỹ thuật: Vì sao RFC 9112 và HTTP/2 End-to-End Là Lời giải Căn cơ?
Theo đặc tả **RFC 9112 (mục 6.3)**, một thông điệp HTTP/1.1 chứa **đồng thời cả `Transfer-Encoding` và `Content-Length`** là dấu hiệu bất thường cần bị từ chối ngay bằng mã **`400 Bad Request`** và **đóng kết nối TCP ngay lập tức** (không đưa trở lại pool) thay vì cố gắng "đoán" ưu tiên tiêu đề nào. Tương tự, **RFC 9113** quy định HTTP/2 sử dụng cơ chế đóng khung nhị phân (*binary framing*) với trường độ dài tường minh trong từng frame `DATA`, loại bỏ hoàn toàn tính mơ hồ của luồng văn bản HTTP/1.1. Do đó, lỗi H2.CL/H2.TE không phải lỗi của bản thân giao thức HTTP/2 mà là lỗi của **tầng phiên dịch hạ cấp HTTP/2 $\rightarrow$ HTTP/1.1**. Khi toàn bộ tuyến từ CDN $\rightarrow$ Load Balancer $\rightarrow$ Origin đều vận hành thuần **HTTP/2 (End-to-End HTTP/2)**, lớp lỗ hổng phân ranh giới văn bản HTTP/1.1 bị triệt tiêu tận gốc.
:::

### Kiến trúc và Cấu hình Phòng thủ Chống HTTP Request Smuggling

Chiến lược phòng thủ chuẩn trong môi trường sản xuất kết hợp ba lớp kiểm soát đồng thời:

1. **Vận hành HTTP/2 Đầu-cuối (*End-to-End HTTP/2*):** Kích hoạt giao thức HTTP/2 (qua TLS/mTLS nội bộ) giữa Reverse Proxy biên và Backend, loại bỏ hoàn toàn bước hạ cấp sang HTTP/1.1 trên đường truyền nội bộ.
2. **Tắt Tái sử dụng Kết nối khi Không thể Bỏ HTTP/1.1 cho Điểm nhạy cảm hoặc Dùng Proxy Chuẩn hóa Nghiêm ngặt:** Các Reverse Proxy hiện đại như Envoy, Nginx (bản mới) và HAProxy cung cấp cờ từ chối cứng mọi yêu cầu vi phạm RFC 9112 (nhiều tiêu đề `Content-Length`, tồn tại song song `CL` + `TE`, ký tự điều khiển trong tên/giá trị header, giá trị `Transfer-Encoding` không hợp lệ).
3. **Vô hiệu hóa Nâng cấp H2C Không Mã hóa (*Cleartext HTTP/2 Upgrade*):** Chặn tiêu đề `Upgrade: h2c` và `HTTP2-Settings` tại biên nhằm ngăn tình huống proxy chuyển tiếp gói nâng cấp đường hầm trực tiếp tới backend bỏ qua chính sách định tuyến.

**Mẫu Cấu hình Cứng hóa Reverse Proxy (Envoy Proxy — HTTP Connection Manager):**

```yaml
# Cấu hình Envoy chuẩn hóa nghiêm ngặt HTTP/2 & chống hạ cấp lệch pha
http_filters:
  - name: envoy.filters.http.router
    typed_config:
      "@type": type.googleapis.com/envoy.extensions.filters.http.router.v3.Router
# Bật bộ phân tích cú pháp Balsa nghiêm ngặt và bác bỏ tiêu đề sai chuẩn RFC 9112/9113
http_protocol_options:
  accept_http_10: false
  override_stream_error_on_invalid_http_message: false
http2_protocol_options:
  # Bác bỏ ngay lập tức mọi ký tự bất hợp lệ hoặc tiêu đề hop-by-hop (Transfer-Encoding)
  allow_connect: false
headers_with_underscores_action: REJECT_REQUEST
strip_any_host_port: true
merge_slashes: true
# Luôn dùng HTTP/2 (h2 qua mTLS) tới cụm Upstream để loại bỏ bước downgrade về HTTP/1.1
```

**Mẫu Cấu hình Bổ trợ cho Nginx ở Tầng Biên:**

```nginx
# Chặn tiêu đề không hợp lệ và loại bỏ khả năng chuyển tiếp H2C Upgrade trái phép
underscores_in_headers off;
ignore_invalid_headers on;
merge_slashes on;

server {
    listen 443 ssl;
    http2 on;

    # Đọc toàn bộ phần thân hoặc ngắt kết nối khi phát sinh lỗi phân tích
    client_max_body_size 10m;
    keepalive_timeout 30s;

    location / {
        # Cố định phiên bản giao thức chuẩn và xóa các tiêu đề hop-by-hop gây mơ hồ
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Upgrade "";
        # Bắt buộc xác thực lại tiêu đề chuyển tiếp từ mạng biên tin cậy
        proxy_pass https://backend_upstream;
    }
}
```

---

## 5.3. Giải phẫu Trình phân tích XML, DTD & Phòng chống XXE (`WSTG-INJT-06`)

### Cơ chế Vận hành của DTD và Thực thể Ngoại bộ (*External Entities*)

XML (*Extensible Markup Language*) không chỉ là định dạng trao đổi dữ liệu thụ động như JSON; đặc tả XML 1.0 tích hợp sẵn cơ chế **DTD (*Document Type Definition*)** cho phép tài liệu tự khai báo các thực thể (*entities*) hoạt động như các macro thay thế văn bản ở thời điểm phân tích cú pháp:

- **Thực thể Nội bộ (*Internal Entities*):** Ánh xạ một tên định danh sang một chuỗi tĩnh ngay trong khối DTD. Nếu trình phân tích không giới hạn độ sâu và tổng dung lượng mở rộng, các thực thể lồng nhau theo cấp số nhân sẽ gây cạn kiệt bộ nhớ và CPU (**XML Bomb / Billion Laughs — Exponential Entity Expansion**).
- **Thực thể Ngoại bộ (*External Entities*):** Khai báo tham chiếu tới một tài nguyên bên ngoài thông qua từ khóa `SYSTEM` hoặc `PUBLIC` gắn với một URI (`file://`, `http://`, `https://`, `jar://`, v.v.). Khi trình phân tích XML được cấu hình mặc định cho phép phân giải thực thể ngoại bộ, nó sẽ chủ động mở tệp cục bộ hoặc phát sinh yêu cầu mạng từ phía máy chủ để nạp nội dung thay thế vào cây DOM.
- **Thực thể Tham số (*Parameter Entities*):** Được dùng bên trong chính định nghĩa DTD, có thể tải một DTD bên ngoài và kích hoạt luồng đọc/truyền dữ liệu ngoài băng (*Out-of-Band / Blind XXE*) ngay cả khi ứng dụng không hiển thị lại kết quả phân tích XML trong phản hồi HTTP.

### Các Bề mặt XML Thường bị Bỏ sót trong Kiểm thử Phòng thủ

Một sai lầm phổ biến trong đánh giá `WSTG-INJT-06` là chỉ kiểm tra các API SOAP hoặc điểm cuối có `Content-Type: application/xml`. Trong thực tế, trình phân tích XML hiện diện ẩn dưới rất nhiều định dạng tài liệu quen thuộc:

- **Tệp Văn phòng Nén ZIP:** `DOCX`, `XLSX`, `PPTX`, `ODT` bản chất là gói nén chứa các tệp cấu trúc XML (`word/document.xml`, `[Content_Types].xml`).
- **Đồ họa Vector & Phông chữ:** Tệp ảnh **`SVG`** (xử lý qua bộ chuyển đổi hình ảnh phía máy chủ như Batik, ImageMagick/librsvg) và tệp cấu hình đa phương tiện.
- **Giao thức Xác thực & Doanh nghiệp:** Thông điệp **SAML 2.0** (đăng nhập SSO), tệp nguồn cấp **RSS/Atom**, tệp bản đồ **KML/GPX**, tệp cấu hình **Maven/Spring** hoặc chuyển đổi `Content-Type` từ `application/json` sang `application/xml` khi framework tự động hỗ trợ nhiều bộ chuyển đổi nội dung (*content negotiation*).

### Mẫu Cấu hình Cứng hóa Trình phân tích XML Đa Ngôn ngữ

Nguyên tắc phòng thủ tuyệt đối của OWASP đối với XXE là **vô hiệu hóa hoàn toàn DOCTYPE/DTD** tại lớp cấu hình bộ phân tích; nếu đặc tả nghiệp vụ (như SAML hoặc tiêu chuẩn trao đổi dữ liệu ngành) bắt buộc phải đọc cấu trúc có DTD thì phải tắt tuyệt đối mọi thực thể ngoại bộ (`external-general-entities`, `external-parameter-entities`, `load-external-dtd`), vô hiệu hóa XInclude và thiết lập giới hạn mở rộng thực thể.

**1. Java (JAXP `DocumentBuilderFactory` — Phòng thủ Chuẩn):**

```java
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;

public final class SecureXmlFactory {
    public static DocumentBuilder createHardenedBuilder() throws ParserConfigurationException {
        DocumentBuilderFactory dbf = DocumentBuilderFactory.newInstance();

        // Kích hoạt chế độ xử lý an toàn chuẩn JAXP (giới hạn entity expansion)
        dbf.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        // Cấm hoàn toàn khai báo DOCTYPE (biện pháp triệt để nhất chống XXE & XML Bomb)
        dbf.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        // Phòng thủ chiều sâu: vô hiệu hóa thực thể ngoại bộ và DTD ngoài
        dbf.setFeature("http://xml.org/sax/features/external-general-entities", false);
        dbf.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
        dbf.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false);

        // Chặn mọi truy cập giao thức mạng/tệp bên ngoài cho DTD và Schema
        dbf.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
        dbf.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");

        dbf.setXIncludeAware(false);
        dbf.setExpandEntityReferences(false);
        return dbf.newDocumentBuilder();
    }
}
```

**2. Python (Sử dụng `defusedxml` thay cho thư viện chuẩn `xml.etree` / `xml.dom`):**

```python
import defusedxml.ElementTree as SafeET
from defusedxml import EntitiesForbidden, ExternalReferenceForbidden, DTDForbidden

def parse_untrusted_xml(raw_bytes: bytes):
    try:
        # defusedxml mặc định cấm DTD, thực thể nội bộ lồng sâu và thực thể ngoại bộ
        return SafeET.fromstring(
            raw_bytes,
            forbid_dtd=True,
            forbid_entities=True,
            forbid_external=True,
        )
    except (DTDForbidden, EntitiesForbidden, ExternalReferenceForbidden) as exc:
        raise ValueError("Tài liệu XML vi phạm chính sách bảo mật (chứa DTD/Entity bị cấm)") from exc
```

**3. .NET (C# `XmlReaderSettings` — Chặn DTD & Vô hiệu hóa `XmlResolver`):**

```csharp
using System.IO;
using System.Xml;

public static XmlReader CreateSafeXmlReader(Stream xmlStream)
{
    var settings = new XmlReaderSettings
    {
        DtdProcessing = DtdProcessing.Prohibit, // Cấm hoàn toàn DTD
        XmlResolver = null,                     // Không phân giải bất kỳ URI ngoại bộ nào
        MaxCharactersFromEntities = 1024,       // Giới hạn mở rộng thực thể chống DoS
        MaxCharactersInDocument = 1_000_000     // Giới hạn kích thước tài liệu tối đa
    };
    return XmlReader.Create(xmlStream, settings);
}
```

**4. PHP (Vô hiệu hóa Nạp Thực thể Ngoại bộ trên `libxml`):**

```php
<?php
declare(strict_types=1);

function parseSafeXml(string $xmlContent): SimpleXMLElement {
    // Từ PHP 8.0+, libxml không còn nạp thực thể ngoại bộ theo mặc định,
    // nhưng tuyệt đối KHÔNG truyền cờ LIBXML_NOENT và nên kiểm tra cấm DOCTYPE tường minh.
    if (stripos($xmlContent, '<!DOCTYPE') !== false || stripos($xmlContent, '<!ENTITY') !== false) {
        throw new InvalidArgumentException('Khai báo DOCTYPE/ENTITY không được phép.');
    }

    libxml_use_internal_errors(true);
    // LIBXML_NONET ngăn mọi truy cập mạng ở tầng libxml; không bật LIBXML_NOENT
    $doc = simplexml_load_string($xmlContent, SimpleXMLElement::class, LIBXML_NONET | LIBXML_NOCDATA);
    if ($doc === false) {
        libxml_clear_errors();
        throw new InvalidArgumentException('Cấu trúc XML không hợp lệ.');
    }
    return $doc;
}
```

---

## 5.4. Kiến trúc Bảo mật Giải tuần tự hóa Đối tượng (`WSTG-INJT-22`)

### Bản chất Nguy hiểm của Native Object Deserialization và Gadget Chains

Tuần tự hóa (*Serialization*) chuyển đổi trạng thái bộ nhớ của một đối tượng lập trình thành luồng byte để lưu trữ (trong Redis, cơ sở dữ liệu, cookie) hoặc truyền qua mạng. Giải tuần tự hóa (*Deserialization*) khôi phục lại đồ thị đối tượng đó trong bộ nhớ.

Sự khác biệt chí mạng nằm giữa **định dạng trao đổi dữ liệu thuần túy (*Data-Only Formats*)** như JSON, Protocol Buffers, MessagePack, CBOR và **định dạng tuần tự hóa đối tượng bản địa (*Polymorphic / Native Object Serialization*)** như Java `ObjectInputStream`, PHP `unserialize()`, Python `pickle`, Ruby `Marshal` hay .NET `BinaryFormatter`. Trong định dạng đối tượng bản địa, chính luồng dữ liệu đầu vào nắm quyền chỉ định **tên lớp (*class/type*)** sẽ được khởi tạo trong bộ nhớ!

```mermaid
flowchart TB
    Stream["Luồng Byte Đầu vào\n(Chỉ định tên lớp & trạng thái thuộc tính)"] --> Deser["Bộ Giải tuần tự hóa Bản địa\n(ObjectInputStream / unserialize / pickle)"]
    Deser -->|"1. Khởi tạo lớp nằm trên Classpath"| Hook["Phương thức Vòng đời Tự động\n(readObject / __wakeup / __destruct / __reduce__)"]
    Hook -->|"2. Gọi nối tiếp qua các lớp thư viện sẵn có"| Gadget["Chuỗi Gadget (Gadget Chain)\nTổ hợp lớp hợp lệ có sẵn trong ứng dụng"]
    Gadget -->|"3. Chạm tới hành động nhạy cảm"| Sink["Hành vi Ngoài Ý muốn\n(Thực thi lệnh · Thao tác tệp · SSRF · DoS)"]
```

**Cơ chế Chuỗi Gadget (*Gadget Chain*):** Khi một lớp có sẵn trên *classpath* hoặc trong các thư viện phụ thuộc của ứng dụng cài đặt các phương thức vòng đời tự động chạy trong lúc giải tuần tự hóa hoặc hủy đối tượng, bộ giải tuần tự hóa sẽ tự động thực thi các phương thức đó **trước cả khi** mã ứng dụng kịp ép kiểu hay kiểm tra logic nghiệp vụ:

| Hệ sinh thái | API Rủi ro Cao | Phương thức Vòng đời / Điểm kích hoạt Kiến trúc | Lựa chọn Thay thế An toàn Chuẩn |
|---|---|---|---|
| **Java / JVM** | `ObjectInputStream`, `XMLDecoder`, Jackson bật `enableDefaultTyping()`, Fastjson chế độ `autoType` | `readObject()`, `readResolve()`, `finalize()`, `InvocationHandler.invoke()`, `Comparator.compare()` trên các thư viện phụ thuộc. | **JSON (Jackson không bật Polymorphic Typing toàn cục)**, **Protobuf**, hoặc bắt buộc cài **`ObjectInputFilter` (JEP 290 / JEP 415)** theo danh sách cho phép tĩnh. |
| **PHP** | `unserialize()` trên dữ liệu không tin cậy, hoặc trình bao bọc giao thức `phar://` kích hoạt siêu dữ liệu | Các phương thức ma thuật (*Magic Methods*): `__wakeup()`, `__destruct()`, `__toString()`, `__call()`. | **`json_decode()`** kèm kiểm định lược đồ chặt; nếu bắt buộc tương thích hệ cũ phải dùng `unserialize($data, ['allowed_classes' => false])`. |
| **Python** | `pickle.loads()`, `cPickle`, `shelve`, `yaml.load()` (không dùng `SafeLoader`), `marshal` | Giao thức máy ảo ngăn xếp của `pickle` gọi trực tiếp `__reduce__()` và nạp tùy ý callable từ bất kỳ mô-đun nào; mô hình AI dạng `.pkl`/`.pt` cũ cũng dùng `pickle`. | **JSON + Pydantic Schema**, **MessagePack**, **`yaml.safe_load()`**, và định dạng **`safetensors`** (chỉ lưu tensor thuần, không chứa bytecode) cho trọng số mô hình AI/ML. |
| **.NET / C#** | `BinaryFormatter` (đã chính thức bị Microsoft khai tử từ .NET 8/9), `SoapFormatter`, `LosFormatter`, `NetDataContractSerializer`, `Json.NET` với `TypeNameHandling != None` | Callback giải tuần tự hóa `ISerializable`, `OnDeserialized`, các loại ủy quyền và hàm tạo của lớp trong `System.*`. | **`System.Text.Json`** (an toàn theo mặc định, không hỗ trợ kiểu đa hình tùy ý), **Protobuf-net**, hoặc **`DataContractSerializer`** với danh sách `KnownTypes` đóng kín. |

### Mẫu Phòng thủ Chuẩn hóa cho Java (`ObjectInputFilter` — JEP 290/415)

Trong trường hợp hệ thống doanh nghiệp kế thừa (như giao tiếp RMI/JMS nội bộ) chưa thể chuyển đổi ngay sang JSON/Protobuf, Java 9+ (và mở rộng mạnh ở Java 17+ với **JEP 415 — Context-Specific Deserialization Filters**) cung cấp cơ chế lọc danh sách cho phép (*allowlist*) chạy **trước khi** lớp được nạp và khởi tạo:

```java
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.ObjectInputFilter;
import java.io.ObjectInputStream;

public final class HardenedJavaDeserializer {
    // Chính sách danh sách cho phép đóng kín (Default-Deny với "!*")
    // Giới hạn độ sâu đồ thị đối tượng (maxdepth), tổng số tham chiếu (maxrefs) và kích thước mảng
    private static final String STRICT_FILTER_PATTERN =
        "maxdepth=5;maxrefs=100;maxbytes=65536;maxarray=100;" +
        "com.company.billing.dto.InvoiceSummary;" +
        "java.lang.String;java.math.BigDecimal;java.time.Instant;!*";

    public static <T> T deserializeStrictly(byte[] payload, Class<T> expectedType)
            throws IOException, ClassNotFoundException {
        ObjectInputFilter allowlistFilter = ObjectInputFilter.Config.createFilter(STRICT_FILTER_PATTERN);

        try (ByteArrayInputStream bais = new ByteArrayInputStream(payload);
             ObjectInputStream ois = new ObjectInputStream(bais)) {
            ois.setObjectInputFilter(allowlistFilter);
            Object obj = ois.readObject();
            if (!expectedType.isInstance(obj)) {
                throw new SecurityException("Kiểu đối tượng giải tuần tự không khớp kỳ vọng.");
            }
            return expectedType.cast(obj);
        }
    }
}
```

### Bảo vệ Toàn vẹn Dữ liệu Tuần tự hóa và Chống Lệch Cú pháp JSON (`WSTG-INJT-25`)

Ngay cả khi hệ thống chuyển sang định dạng chỉ chứa dữ liệu như JSON hoặc chuỗi trạng thái lưu phía trình khách (cookie, hidden state token):
1. **Bảo vệ Toàn vẹn Mật mã (*Authenticated Integrity*):** Không bao giờ tin tưởng dữ liệu trạng thái lưu ở phía trình khách nếu không được xác thực bằng **HMAC-SHA256** hoặc mã hóa có xác thực **AEAD (AES-GCM / JWE)** với khóa bí mật quản lý tập trung trên máy chủ.
2. **Tránh Lệch Bộ phân tích JSON (`WSTG-INJT-25` — *JSON Parser Differentials*):** Khi kiến trúc sử dụng nhiều ngôn ngữ khác nhau (ví dụ API Gateway bằng Go kiểm tra chính sách và dịch vụ phía sau bằng Python/Node.js xử lý nghiệp vụ), các khóa JSON trùng lặp (`{"role":"user","role":"admin"}`), số nguyên vượt giới hạn 53-bit IEEE 754, hay chuỗi thoát Unicode có thể bị hai parser đọc khác nhau (bên chọn khóa đầu, bên chọn khóa cuối). Giải pháp phòng thủ là cấu hình tầng biên **bác bỏ JSON chứa khóa trùng lặp** và **tái tuần tự hóa (*canonical re-serialization*)** payload đã xác thực trước khi chuyển tiếp xuống dịch vụ phía sau.

---

## 5.5. SSRF trên Hạ tầng Cloud-Native & Kiến trúc Bảo vệ IMDSv2 (`WSTG-INJT-18`)

Các lỗ hổng ở Chương 5 thường kết nối trực tiếp với **Server-Side Request Forgery (`WSTG-INJT-18`)**: một trình phân tích XML cấu hình lỏng lẻo (XXE), một trình kết xuất tài liệu HTML-to-PDF, một tính năng kiểm tra Webhook hay một chuỗi giải tuần tự hóa đều có thể biến máy chủ ứng dụng thành điểm phát động yêu cầu HTTP đi ra (*egress*) tới mạng nội bộ hoặc dịch vụ siêu dữ liệu đám mây (*Instance Metadata Service — IMDS*).

### Giải phẫu Giao thức Phòng thủ AWS IMDSv2 (Session-Oriented Protocol)

Trên nền tảng AWS EC2, địa chỉ link-local `169.254.169.254` cung cấp chứng chỉ IAM tạm thời cho các ứng dụng chạy trên máy ảo. Ở thế hệ **IMDSv1** cũ, bất kỳ yêu cầu `GET` đơn giản nào không cần tiêu đề tùy chỉnh đều lấy được siêu dữ liệu — khiến mọi điểm SSRF `GET` đơn giản (hoặc chuyển hướng HTTP 302) đều dẫn tới rò rỉ chứng chỉ IAM tức thì.

**IMDSv2** tái thiết kế hoàn toàn luồng xác thực nội bộ bằng **bốn rào cản giao thức sâu** bảo vệ chống lại cả SSRF thông thường, lỗi Reverse Proxy mở, DNS Rebinding lẫn thoát ranh giới container:

```mermaid
sequenceDiagram
    participant App as Ứng dụng trên EC2 Host
    participant IMDS as AWS IMDSv2 (169.254.169.254)
    Note over App,IMDS: Bước 1: Tạo phiên bằng PUT kèm TTL (Chặn SSRF chỉ hỗ trợ GET)
    App->>IMDS: PUT /latest/api/token<br/>X-aws-ec2-metadata-token-ttl-seconds: 21600
    Note over IMDS: Kiểm tra 1: Từ chối nếu có tiêu đề X-Forwarded-For (chặn Open Proxy)<br/>Kiểm tra 2: Gắn IP packet TTL = 1 (HttpPutResponseHopLimit=1)
    IMDS-->>App: 200 OK (Trả về Session Token trong body, chỉ đi tối đa 1 hop)
    Note over App,IMDS: Bước 2: Dùng Token qua tiêu đề tùy chỉnh để đọc siêu dữ liệu
    App->>IMDS: GET /latest/meta-data/iam/security-credentials/<role><br/>X-aws-ec2-metadata-token: <SessionToken>
    IMDS-->>App: 200 OK (Chứng chỉ tạm thời giới hạn theo IAM Role tối thiểu)
```

Bốn cơ chế phòng thủ then chốt của IMDSv2 mà kỹ sư hạ tầng cần kiểm chứng:
1. **Bắt buộc Yêu cầu `PUT` Khởi tạo Phiên:** Khác với `GET`, phần lớn lỗi SSRF cơ bản (tải ảnh qua URL, bộ chuyển hướng 302, XXE đơn giản) không thể tự ý phát sinh phương thức `PUT` đi kèm tiêu đề tùy chỉnh `X-aws-ec2-metadata-token-ttl-seconds`.
2. **Bác bỏ Yêu cầu Đi qua Proxy (`X-Forwarded-For` Check):** IMDSv2 tự động từ chối yêu cầu `PUT` nếu phát hiện tiêu đề `X-Forwarded-For`, ngăn chặn việc lợi dụng Reverse Proxy cấu hình sai để truy vấn metadata.
3. **Giới hạn Bước nhảy IP ở Tầng Mạng (`HttpPutResponseHopLimit = 1`):** Mặc định ở mức `1`, gói phản hồi chứa token từ IMDSv2 có giá trị **IP TTL = 1**. Khi gói tin đi qua cầu nối mạng ảo (*bridge/NAT*) để vào một Container Docker hoặc Pod Kubernetes, TTL giảm về `0` và bị nhân Linux hủy bỏ trước khi chạm tới ứng dụng bên trong container — ngăn triệt để container bị thỏa hiệp đánh cắp quyền IAM của máy chủ Node EC2.
4. **Không Lưu trữ Token trên Đĩa và Yêu cầu Tiêu đề Xác thực ở Mọi Truy vấn Sau:** Token chỉ nằm trong bộ nhớ ứng dụng, không được truyền qua URL query string (tránh lộ qua log) và hết hạn tự động theo cấu hình TTL.

### Thực thi Chính sách Cứng hóa IMDSv2 & Mạng Đi ra bằng IaC (Terraform & AWS SCP)

Để đảm bảo không một máy chủ nào trong tổ chức vô tình bật lại IMDSv1, đội ngũ Cloud Security thực thi đồng thời ở cấp độ **Tài nguyên (Terraform)** và **Cấp Tổ chức (AWS Organizations SCP)**:

```hcl
# Terraform: Bắt buộc IMDSv2 và giới hạn 1 hop trên mọi Launch Template EC2
resource "aws_launch_template" "hardened_web_node" {
  name_prefix   = "web-app-hardened-"
  image_id      = var.ami_id
  instance_type = "m7i.large"

  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required" # Bắt buộc 100% IMDSv2, tắt hoàn toàn IMDSv1
    http_put_response_hop_limit = 1          # Chặn container/proxy lấy token của EC2 Node
    instance_metadata_tags      = "disabled" # Không phơi bày thẻ tài nguyên qua metadata
  }
}
```

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DenyEC2LaunchWithoutIMDSv2",
      "Effect": "Deny",
      "Action": "ec2:RunInstances",
      "Resource": "arn:aws:ec2:*:*:instance/*",
      "Condition": {
        "StringNotEquals": {
          "ec2:MetadataHttpTokens": "required"
        }
      }
    },
    {
      "Sid": "DenyIMDSv2HopLimitGreaterThanOne",
      "Effect": "Deny",
      "Action": "ec2:RunInstances",
      "Resource": "arn:aws:ec2:*:*:instance/*",
      "Condition": {
        "NumericGreaterThan": {
          "ec2:MetadataHttpPutResponseHopLimit": "1"
        }
      }
    }
  ]
}
```

Song song với IMDSv2, kiến trúc Zero-Trust Cloud-Native kết hợp thêm **Kubernetes `NetworkPolicy`** (hoặc Cilium L3/L7 Policy) chặn hoàn toàn lưu lượng đi ra tới `169.254.169.254/32` và các dải RFC 1918 nội bộ từ những pod đảm nhiệm việc phân tích đầu vào từ người dùng (như dịch vụ webhook, trình xuất PDF, trình xử lý XML/SVG), đồng thời cấp quyền đám mây riêng rẽ ở cấp Pod qua **EKS Pod Identity / GKE Workload Identity / Azure Entra Workload ID** với chính sách đặc quyền tối thiểu.

---

## 5.6. Góc nhìn Hiện đại Năm 2026 về Giao thức, Parser & Cô lập Ranh giới

:::modern2026 Đánh giá năm 2026: HTTP/3 QUIC, Chấm dứt Native Serialization, Safetensors & Cưỡng bức IMDSv2 Toàn cục | status=evolved
So với thời điểm các kịch bản CL.TE, XXE và Java/PHP Deserialization đạt đỉnh điểm giai đoạn 2016–2022, mặt bằng phòng thủ kiến trúc năm 2026 đã chuyển dịch rõ rệt từ "vá từng bộ phân tích" sang **loại bỏ hoàn toàn bề mặt rủi ro ở tầng giao thức và tầng định dạng**:

1. **HTTP/2 Đầu-cuối và HTTP/3 (QUIC) Thu hẹp Mạnh HTTP Request Smuggling:** Việc các nhà cung cấp CDN/Cloud (Cloudflare, AWS ALB, Envoy Gateway) áp dụng mặc định bộ phân tích RFC 9112 nghiêm ngặt và hỗ trợ HTTP/2 đầu-cuối (cùng HTTP/3 ở tầng biên) đã làm giảm đáng kể các lỗi CL.TE/TE.CL cổ điển. Tuy nhiên, rủi ro vẫn tồn tại ở các **chuỗi proxy lai** (tự vận hành WAF/Proxy nội bộ hạ cấp sang HTTP/1.1 hoặc xử lý sai `Expect: 100-continue` và `CL.0`), đòi hỏi kiểm thử định kỳ bằng bộ kiểm định tuân thủ RFC mỗi khi nâng cấp tầng mạng biên.
2. **Khai tử Dứt điểm Native Binary Deserialization & Chuẩn hóa `safetensors` cho AI:** Microsoft đã loại bỏ hoàn toàn `BinaryFormatter` khỏi runtime .NET 9+; cộng đồng Java mặc định hóa mô hình lọc ngữ cảnh JEP 415 và chuyển dịch mạnh sang gRPC/Protobuf/JSON lược đồ chặt; PHP 8+ tắt thực thể ngoại bộ `libxml` mặc định. Đặc biệt trong hệ sinh thái AI/ML năm 2026, bài học đắt giá từ lỗi thực thi mã của tệp `pickle` (`.pkl`/`.pt`) đã thúc đẩy toàn ngành chuẩn hóa định dạng **`safetensors`** và **GGUF** cùng quy trình quét mô hình (*Model Serialization Scanning*) trong chuỗi cung ứng MLSecOps.
3. **An toàn theo Thiết kế cho Trình phân tích Tài liệu Phức tạp:** Thay vì cố cấu hình hàng chục cờ tắt XXE/SSRF trên các thư viện xử lý XML, SVG, PDF hay Office cũ viết bằng C/C++, các hệ thống có yêu cầu bảo mật cao năm 2026 chạy toàn bộ tác vụ phân tích tài liệu không tin cậy trong các **hộp cát không mạng (*network-isolated sandboxes*)** dùng WebAssembly (WASI), gVisor hoặc Firecracker MicroVM.
4. **IMDSv2 và Workload Identity Trở thành Đường cơ sở Không Thỏa hiệp:** Cả AWS (IMDSv2 mặc định trên dòng AMI mới), GCP (bắt buộc `Metadata-Flavor: Google` + GKE Workload Identity) và Azure (Entra Workload ID) đều đã tích hợp sẵn bộ kiểm soát chống SSRF cấp nền tảng. Mọi hạ tầng đạt chuẩn bảo mật năm 2026 đều áp đặt chính sách Policy-as-Code (SCP/OPA/Kyverno) chặn ngay từ lúc cấp phát tài nguyên nếu thiếu `IMDSv2` hoặc thiếu chính sách giới hạn mạng đi ra (*egress control*).
:::

---

## 5.7. Danh mục Kiểm chứng Phòng thủ Chương 5

- [ ] **Chống HTTP Request Smuggling (`WSTG-INJT-15`):** Kích hoạt HTTP/2 đầu-cuối giữa tầng biên và backend khi khả thi; cấu hình proxy từ chối cứng (`400 Bad Request` + đóng kết nối) mọi thông điệp chứa đồng thời `Content-Length` và `Transfer-Encoding`, tiêu đề trùng lặp hoặc ký tự điều khiển; vô hiệu hóa chuyển tiếp `Upgrade: h2c`; kiểm tra các điểm cuối tĩnh đảm bảo không tồn tại trạng thái `CL.0`.
- [ ] **Chống XXE & XML Bomb (`WSTG-INJT-06`):** Rà soát toàn bộ điểm chấp nhận XML (kể cả SOAP, SAML, SVG, DOCX/XLSX, RSS và Content-Type negotiation); cấm hoàn toàn `DOCTYPE`/DTD (`disallow-doctype-decl`, `DtdProcessing.Prohibit`, `defusedxml`); tắt phân giải thực thể ngoại bộ, XInclude và truy cập mạng của parser; đặt giới hạn dung lượng mở rộng thực thể.
- [ ] **Bảo mật Giải tuần tự hóa (`WSTG-INJT-22`, `25`):** Loại bỏ hoàn toàn `ObjectInputStream` không lọc, PHP `unserialize()`, Python `pickle`, `yaml.load()` và .NET `BinaryFormatter` trên dữ liệu không tin cậy; chuyển sang JSON/Protobuf kèm kiểm định lược đồ nghiêm ngặt; nếu bắt buộc giữ Java Serialization nội bộ, áp đặt `ObjectInputFilter` danh sách cho phép đóng kín (`!*`); ký toàn vẹn HMAC/AEAD mọi trạng thái lưu phía client; chống trùng lặp khóa JSON giữa các tầng proxy và ứng dụng.
- [ ] **Cứng hóa SSRF & Cloud Metadata (`WSTG-INJT-18`):** Cưỡng bức AWS `IMDSv2` (`HttpTokens=required`, `HttpPutResponseHopLimit=1`) qua Terraform và AWS Organizations SCP; tắt legacy endpoints trên GCP và áp dụng Workload Identity tách biệt theo từng Pod/ServiceAccount; kết hợp Egress Proxy + DNS pinning và Kubernetes `NetworkPolicy` chặn kết nối tới `169.254.169.254/32` và các dải IP nội bộ.
