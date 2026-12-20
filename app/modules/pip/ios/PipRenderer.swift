import CoreMedia
import CoreVideo
import UIKit

// 창 그림 → CMSampleBuffer(설계 2026-12-20 §5.3 그림 · 창 시안 12-21 사양 — 메인 세션 확정).
// 시스템 단추가 덮는 위 띠 · 가운데는 비우고, 시계는 아래 띠(자리 · 크기 고정), 상태 · 제목은 가운데 원 왼쪽, 목표 글은 오른쪽,
// 폭 전체 목표 막대는 아래 끝. 글 조립은 JS 몫(footer · goalLabel) — 여기는 그리기만. 이모지 0.
final class PipRenderer {
  private let width = 1280
  private let height = 720
  private var pool: CVPixelBufferPool?

  // palette.dark(app/src/theme/tokens.ts)
  private let bg = UIColor(red: 0x0E / 255, green: 0x0F / 255, blue: 0x10 / 255, alpha: 1)
  private let ink = UIColor(red: 0xEC / 255, green: 0xEB / 255, blue: 0xE6 / 255, alpha: 1)
  private let text2 = UIColor(red: 0xA3 / 255, green: 0xA0 / 255, blue: 0x99 / 255, alpha: 1)
  private let line = UIColor(red: 0x2A / 255, green: 0x2C / 255, blue: 0x2F / 255, alpha: 1)
  private let mark = UIColor(red: 0x6F / 255, green: 0x6C / 255, blue: 0x66 / 255, alpha: 1)
  private let signal = UIColor(red: 0xF1 / 255, green: 0x83 / 255, blue: 0x36 / 255, alpha: 1)
  private let lampOff = UIColor(red: 0x8A / 255, green: 0x87 / 255, blue: 0x7F / 255, alpha: 1)

  func render(_ f: PipValues, seconds: Int) -> CMSampleBuffer? {
    guard let pixel = makePixelBuffer() else { return nil }
    CVPixelBufferLockBaseAddress(pixel, [])
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let ctx = CGContext(
            data: CVPixelBufferGetBaseAddress(pixel),
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(pixel),
            space: space,
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
    else {
      CVPixelBufferUnlockBaseAddress(pixel, [])
      return nil
    }
    // Quartz 원점은 왼쪽 아래 — UIKit 그리기(NSAttributedString.draw)는 왼쪽 위를 가정한다. 뒤집지 않으면 글이 거꾸로 선다
    ctx.translateBy(x: 0, y: CGFloat(height))
    ctx.scaleBy(x: 1, y: -1)
    UIGraphicsPushContext(ctx)
    paint(f, seconds: seconds, ctx: ctx)
    UIGraphicsPopContext()
    CVPixelBufferUnlockBaseAddress(pixel, [])
    return sample(pixel)
  }

  /// 좌표는 1280×720 기준 px · 왼쪽 위 원점(위에서 뒤집어 둠). y는 기준선 — 사양 §4
  private func paint(_ f: PipValues, seconds: Int, ctx: CGContext) {
    ctx.setFillColor(bg.cgColor)
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
    let sans = Self.font("IBMPlexSansKR-Medm", 58, .medium)
    // 램프(재는 중에만 주황) + 상태
    ctx.setFillColor((f.running ? signal : lampOff).cgColor)
    ctx.fillEllipse(in: CGRect(x: 72, y: 283, width: 28, height: 28))
    drawLine(f.footer, font: sans, color: text2, x: 120, baseline: 318, maxRight: 480)
    // 제목 · 목표(같은 기준선) — 비면 그리지 않고 다른 요소는 안 움직인다
    if !f.title.isEmpty { drawLine(f.title, font: Self.font("IBMPlexSansKR-Medm", 64, .medium), color: ink, x: 72, baseline: 420, maxRight: 480) }
    if !f.goalLabel.isEmpty { drawLine(f.goalLabel, font: sans, color: text2, x: 1208 - 600, baseline: 420, maxRight: 1208, alignRight: true) }
    // 시계 — 상태와 무관하게 자리 · 크기 고정, 멈추면 mark
    drawLine(Self.clock(seconds), font: Self.font("IBMPlexMono-Medm", 243, .medium, mono: true), color: f.running ? ink : mark,
             x: 60, baseline: 664, maxRight: 1208, kern: -6)
    // 막대 — 폭 전체 · 아래 끝(영상 진행 막대 자리)
    if f.goalSeconds > 0 {
      ctx.setFillColor(line.cgColor)
      ctx.fill(CGRect(x: 0, y: 700, width: 1280, height: 20))
      let ratio = min(1, CGFloat(seconds) / CGFloat(f.goalSeconds))
      ctx.setFillColor((f.running ? ink : mark).cgColor)
      ctx.fill(CGRect(x: 0, y: 700, width: 1280 * ratio, height: 20))
    }
  }

  /// 한 줄 · 꼬리 말줄임. draw(with:)는 줄 상자 윗변에 그리므로 기준선 − ascender(런타임 값)
  private func drawLine(_ text: String, font: UIFont, color: UIColor, x: CGFloat, baseline: CGFloat, maxRight: CGFloat, alignRight: Bool = false, kern: CGFloat = 0) {
    let style = NSMutableParagraphStyle()
    style.lineBreakMode = .byTruncatingTail
    style.alignment = alignRight ? .right : .left
    let rect = CGRect(x: x, y: baseline - font.ascender, width: maxRight - x, height: font.lineHeight)
    NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: style, .kern: kern])
      .draw(with: rect, options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], context: nil)
  }

  /// 앱 글꼴(expo-font가 싣는 Plex) — 못 읽으면 시스템 글꼴(숫자 고정폭)
  private static func font(_ name: String, _ size: CGFloat, _ weight: UIFont.Weight, mono: Bool = false) -> UIFont {
    if let f = UIFont(name: name, size: size) { return f }
    return mono ? .monospacedDigitSystemFont(ofSize: size, weight: weight) : .systemFont(ofSize: size, weight: weight)
  }

  /// clockLabel(app/src/lib/format.ts)과 같은 규칙 — 1시간 전 M:SS, 뒤 H:MM:SS
  private static func clock(_ seconds: Int) -> String {
    let s = max(0, seconds)
    let h = s / 3600
    let m = (s % 3600) / 60
    return h > 0 ? String(format: "%d:%02d:%02d", h, m, s % 60) : String(format: "%d:%02d", m, s % 60)
  }

  private func makePixelBuffer() -> CVPixelBuffer? {
    if pool == nil {
      let attrs: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: width,
        kCVPixelBufferHeightKey as String: height,
        kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
        kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
      ]
      CVPixelBufferPoolCreate(kCFAllocatorDefault, nil, attrs as CFDictionary, &pool)
    }
    guard let pool else { return nil }
    var out: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &out)
    return out
  }

  private func sample(_ pixel: CVPixelBuffer) -> CMSampleBuffer? {
    var format: CMVideoFormatDescription?
    CMVideoFormatDescriptionCreateForImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: pixel, formatDescriptionOut: &format)
    guard let format else { return nil }
    var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
    var out: CMSampleBuffer?
    CMSampleBufferCreateReadyWithImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: pixel, formatDescription: format, sampleTiming: &timing, sampleBufferOut: &out)
    guard let out else { return nil }
    if let attachments = CMSampleBufferGetSampleAttachmentsArray(out, createIfNecessary: true), CFArrayGetCount(attachments) > 0 {
      let dict = unsafeBitCast(CFArrayGetValueAtIndex(attachments, 0), to: CFMutableDictionary.self)
      CFDictionarySetValue(dict, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(), Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
    }
    return out
  }
}
