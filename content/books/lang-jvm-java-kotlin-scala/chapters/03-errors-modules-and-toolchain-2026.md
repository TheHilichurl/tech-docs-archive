# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Khi một hệ thống JVM phát triển từ vài lớp tiện ích lên hàng triệu dòng mã phân tán qua hàng trăm thư viện, ba yếu tố quyết định tốc độ vận hành kỹ thuật không còn là cú pháp vòng lặp mà là: cách lỗi được mô hình hóa và lan truyền qua biên dịch vụ, cách ranh giới đóng gói (encapsulation) được thực thi ở cả compile-time lẫn runtime, và hiệu năng của chuỗi công cụ biên dịch – kiểm thử – đóng gói. Chương này phân tích sự tiến hóa của cả ba trụ cột trong bối cảnh chuẩn thực hành năm 2026.

## 1. Xử lý Lỗi: Từ Checked Exceptions đến Algebraic Results

Java là ngôn ngữ chính thống hiếm hoi đưa **Checked Exceptions** vào hệ kiểu phương thức (`throws IOException`). Ý tưởng ban đầu rất hợp lý: buộc người gọi phải xử lý các lỗi có thể phục hồi từ môi trường (mạng, tệp, phân tích cú pháp). Tuy nhiên, sau gần ba thập kỷ thực chiến — đặc biệt khi Java đưa vào Functional Interfaces (`Function<T, R>`, `Stream.map`) không khai báo `throws` — checked exceptions bộc lộ ba khuyết tật kiến trúc: làm ô nhiễm chữ ký mọi lớp trung gian khi đổi cài đặt, khuyến khích phản-mẫu (anti-pattern) `catch (Exception e) { throw new RuntimeException(e); }`, và tốn chi phí lớn nếu dùng cho luồng nghiệp vụ thường xuyên vì `Throwable.fillInStackTrace()` phải duyệt toàn bộ call stack của luồng hiện tại.

Cả **Kotlin** và **Scala 3** đều **loại bỏ hoàn toàn checked exceptions** ở tầng ngôn ngữ (dù Kotlin cung cấp annotation `@Throws` để giữ tương thích khi gọi ngược từ Java hoặc Swift/Objective-C). Thay vào đó, chuẩn mực kỹ thuật năm 2026 trên cả ba ngôn ngữ phân tách rạch ròi hai loại lỗi:
1. **Lỗi hỏng hóc hệ thống / Lỗi lập trình (Defects & Panics)**: dùng unchecked exception (`IllegalStateException`, `Error`, `OutOfMemoryError`) để thất bại nhanh (fail-fast) và để lớp biên (HTTP handler, actor supervisor) ghi log kèm stack trace.
2. **Lỗi nghiệp vụ dự kiến (Expected Domain Failures)**: mô hình hóa trực tiếp vào kiểu trả về bằng **Algebraic Result / Sealed Outcome** (Java 21+ dùng `sealed interface Result<T, E>`, Kotlin dùng `sealed interface` hoặc `Either` của Arrow / `kotlin.Result` có kiểm soát, Scala 3 dùng `Either[E, A]` hoặc Direct-Style `Raise[E]`), nhờ đó luồng lỗi hoàn toàn miễn phí stack trace và được kiểm tra vét cạn tại thời điểm biên dịch.

```java
// Java 21–25: Kết hợp Structured Result (Domain Error) + try-with-resources (Resource Safety)
import java.io.IOException;
import java.nio.file.*;

public sealed interface ConfigOutcome {
    record Loaded(String host, int port) implements ConfigOutcome {}
    record MissingFile(Path path) implements ConfigOutcome {}
    record Malformed(String detail) implements ConfigOutcome {}
}

public final class ConfigLoader {
    public static ConfigOutcome load(Path path) {
        if (!Files.exists(path)) {
            return new ConfigOutcome.MissingFile(path); // 0 chi phí stack trace
        }
        // try-with-resources bảo đảm đóng file descriptor kể cả khi phát sinh lỗi
        try (var reader = Files.newBufferedReader(path)) {
            String line = reader.readLine();
            if (line == null || !line.contains(":")) {
                return new ConfigOutcome.Malformed("Expected host:port");
            }
            String[] parts = line.split(":", 2);
            return new ConfigOutcome.Loaded(parts[0].trim(), Integer.parseInt(parts[1].trim()));
        } catch (NumberFormatException e) {
            return new ConfigOutcome.Malformed("Invalid port number: " + e.getMessage());
        } catch (IOException e) {
            // Lỗi I/O tầng hệ thống không phục hồi cục bộ -> bọc thành UncheckedIOException
            throw new java.io.UncheckedIOException("Fatal I/O reading " + path, e);
        }
    }
}
```

## 2. Hệ thống Module (JPMS), Phạm vi Truy cập & Cuộc Chiến Đóng gói

Một lỗ hổng kinh điển của JVM thời kỳ Java 1–8 là **Classpath Hell** (xung đột phiên bản JAR phẳng trên cùng một classloader, nơi lớp trùng tên xuất hiện trước sẽ âm thầm che khuất lớp sau) và tính đóng gói yếu của từ khóa `public`: bất kỳ lớp `public` nào dùng để chia sẻ giữa hai package nội bộ đều tự động phơi bày ra toàn bộ thế giới bên ngoài.

**Java Platform Module System (JPMS — Project Jigsaw, từ Java 9)** giới thiệu đơn vị đóng gói bậc cao hơn package là **Module** khai báo trong `module-info.java`. Một module chỉ định tường minh:
- `requires` / `requires transitive`: đồ thị phụ thuộc được JVM xác minh ngay lúc khởi động (phát hiện sớm thiếu module hoặc split-package — hai module cùng chứa một package).
- `exports`: chỉ những package được liệt kê mới hiển thị cho người dùng ngoài; các lớp `public` trong package không `exports` hoàn toàn vô hình cả ở compile-time lẫn runtime.
- `opens`: cấp quyền truy cập Deep Reflection (cho Jackson, Hibernate, Spring) mà không cần phơi bày API biên dịch.
- `uses` / `provides ... with ...`: cơ chế `ServiceLoader` chuẩn hóa giúp tách biệt hoàn toàn giao diện và cài đặt.

Bên cạnh JPMS, Kotlin bổ sung modifier `internal` (chỉ hiển thị trong cùng một đơn vị biên dịch — ví dụ một Gradle subproject/module — bằng cách mangling tên phương thức trong bytecode kèm hậu tố tên module như `compute$core_module`), còn Scala 3 cung cấp bộ kiểm soát cực mịn `private[pkgName]` cho phép giới hạn hiển thị chính xác đến một package cha cụ thể.

```java
// module-info.java: Đóng gói chặt chẽ cho thư viện lõi Java 21–25 & hỗ trợ jlink
module com.acme.ledger.core {
    requires java.net.http;
    requires transitive java.sql; // Tự động xuất kiểu java.sql ra API của module này

    exports com.acme.ledger.api;
    // com.acme.ledger.internal KHÔNG được export -> đóng kín tuyệt đối ở runtime

    opens com.acme.ledger.api.dto to com.fasterxml.jackson.databind;

    uses com.acme.ledger.spi.AuditSink;
    provides com.acme.ledger.spi.AuditSink with com.acme.ledger.internal.StdoutAuditSink;
}
```

Trên thực tế công nghiệp, rất nhiều ứng dụng doanh nghiệp vẫn chạy ở chế độ **unnamed module (classpath truyền thống)** vì hàng nghìn thư viện mã nguồn mở lâu năm vẫn có split-packages hoặc chưa có `module-info.java` chuẩn. Tuy nhiên, hiểu JPMS là bắt buộc vào năm 2026 vì hai lý do: (1) kể từ Java 17+, JVM siết chặt **Strong Encapsulation** chặn reflection vào các lớp nội bộ của JDK (`sun.misc.*`, `java.base/java.lang`) trừ khi truyền cờ tường minh `--add-opens`; (2) công cụ **`jlink`** dùng đồ thị module JPMS để cắt tỉa JDK, đóng gói một custom runtime image tối giản chỉ 40–65 MB cho container Docker thay vì mang theo toàn bộ JDK hơn 300 MB.

## 3. Build Toolchain, Quản lý Phụ thuộc, Lint & Kiểm thử Chuẩn 2026

Hệ sinh thái công cụ build của JVM thuộc hàng trưởng thành và nặng ký nhất ngành phần mềm, xoay quanh ba trụ cột chính theo từng ngôn ngữ:

- **Gradle (8.10+ / 9.x với Kotlin DSL & Configuration Cache)**: Là tiêu chuẩn áp đảo cho dự án đa ngôn ngữ (Java + Kotlin), Android và monorepo lớn. Bước tiến lớn nhất của Gradle hiện đại là **Configuration Cache** (lưu đồ thị tác vụ đã giải sau lần cấu hình đầu tiên, cắt giảm thời gian khởi chạy build từ vài chục giây xuống dưới 1 giây) và **Version Catalogs (`libs.versions.toml`)** tập trung quản lý phiên bản phụ thuộc.
- **Apache Maven (3.9.x & Maven 4)**: Vẫn thống trị mạnh ở khối ngân hàng, doanh nghiệp lớn nhờ tính khai báo nghiêm ngặt, dễ dự đoán (`pom.xml`), ít "ma thuật" kịch bản. Maven 4 hiện đại hóa vòng đời build với *Build/Consumer POM separation* (tách POM phát triển và POM công bố gọn nhẹ), cải thiện reactor build song song và hỗ trợ `mvnd` (Maven Daemon giữ JVM ấm trong bộ nhớ, tránh cold-start khi gõ lệnh build liên tục).
- **sbt 2.x, Mill & Scala CLI (Scala 3)**: Với Scala, `sbt` lâu nay bị phàn nàn vì thời gian khởi động chậm và cú pháp DSL phức tạp; đến năm 2026, **Scala CLI** đã trở thành lệnh `scala` chính thức cho dự án nhỏ và scripting (chạy ngay tệp `.scala` chỉ với comment `//> using dep ...`), trong khi **Mill** (do Li Haoyi phát triển) và **sbt 2.x** (dùng Bazel-like remote caching và zinc incremental compiler) giải quyết dứt điểm bài toán build gia tăng tốc độ cao.

```kotlin
// build.gradle.kts (Gradle 8.12+ / 9.x): Toolchain Java 25, Kotlin 2.1 K2, JUnit 5 & Error Prone
plugins {
    java
    kotlin("jvm") version "2.1.20"
    id("net.ltgt.errorprone") version "4.1.0"
}

java {
    // Gradle Foojay Toolchains: tự động tải & ghim đúng phiên bản JDK bất kể máy CI cài gì
    toolchain {
        languageVersion.set(JavaLanguageVersion.of(25))
        vendor.set(JvmVendorSpec.ADOPTIUM)
    }
}

kotlin {
    compilerOptions {
        // Kích hoạt K2 tường minh + kiểm tra chặt các chú thích nullability từ Java (JSpecify)
        freeCompilerArgs.addAll("-Xjsr305=strict", "-Xemit-jvm-type-annotations")
    }
}

dependencies {
    implementation("org.jspecify:jspecify:1.0.0")
    errorprone("com.google.errorprone:error_prone_core:2.36.0")
    errorprone("com.uber.nullaway:nullaway:0.12.3")

    testImplementation(platform("org.junit:junit-bom:5.11.4"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testImplementation("org.testcontainers:junit-jupiter:1.20.4")
}

tasks.test {
    useJUnitPlatform()
    // Bảo đảm kiểm thử chạy với cùng cấu hình bộ nhớ/GC mục tiêu
    jvmArgs("-XX:+UseZGC", "-XX:+EnableDynamicAgentLoading")
}
```

Về phân tích tĩnh (static analysis) và kiểm thử, chuẩn 2026 đã dịch chuyển từ các bộ linter chỉ chạy sau khi build sang **compiler plugins chạy ngay trong quá trình biên dịch**:
- Với **Java**: **Error Prone** (Google) kết hợp **NullAway** (Uber) và chuẩn annotation thống nhất **JSpecify 1.0** (`@NullMarked`, `@Nullable`) đưa khả năng bắt lỗi `NullPointerException` ở compile-time của Java tiến rất gần Kotlin mà không làm chậm build đáng kể; **Spotless** + **Palantir Java Format** chuẩn hóa định dạng tự động; **JUnit 5**, **AssertJ**, **jqwik** (property-based testing) và **Testcontainers** (chạy Postgres/Kafka thật trong container) thay thế dần việc lạm dụng mock tĩnh.
- Với **Kotlin**: **Detekt** và **ktlint** kiểm tra mùi mã nguồn; **Kotest** và `kotlinx-coroutines-test` (`runTest` với đồng hồ ảo `TestDispatcher` cho phép kiểm thử độ trễ hàng giờ chỉ trong vài mili-giây).
- Với **Scala 3**: **Scalafmt**, **Scalafix** và **WartRemover** giữ kỷ luật mã nguồn; **MUnit** hoặc **ScalaTest** kết hợp **ScalaCheck** kiểm thử bất biến đại số.

:::modern2026 Hệ sinh thái Toolchain & Chuẩn Phân phối JVM 2026 | status=evolved
So với thời kỳ Java 8–11 khi lập trình viên phải tự cài JDK thủ công trên CI, vật lộn với xung đột annotation `@Nullable` từ 6 thư viện khác nhau (JSR-305, JetBrains, FindBugs, Lombok, Checker, Android) và chờ Maven/Gradle khởi động lại toàn bộ build: năm 2026 đã chứng kiến sự hội tụ rõ rệt quanh **JSpecify 1.0** (được Spring Framework 7, Kotlin K2, Error Prone và NullAway đồng loạt hỗ trợ), **Gradle Configuration Cache + Foojay Toolchain provisioning**, **Maven Daemon (`mvnd`)**, **JReleaser** và đóng gói container nhẹ bằng **`jlink` + CDS/AOT Cache (Project Leyden, JEP 483)**. Đồng thời, Java 21+ hạn chế việc nạp Java Agent động không cảnh báo (`-XX:+EnableDynamicAgentLoading`), buộc các framework mocking như Mockito phải chuyển sang khai báo agent tường minh trong cấu hình build thay vì tự gắn ngầm lúc chạy.
:::

Sau khi đã khóa chặt cách tổ chức mã nguồn, xử lý lỗi và đóng gói ở tầng công cụ, Chương 4 sẽ đi xuống dưới lớp bytecode để giải phẫu cách HotSpot JVM bố trí từng byte đối tượng trên bộ nhớ, tối ưu hóa bằng trình biên dịch JIT C1/C2 và thu gom rác không dừng bằng Generational ZGC.
