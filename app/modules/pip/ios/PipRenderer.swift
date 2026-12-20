import CoreMedia
import CoreVideo
import UIKit

// 창 그림 → CMSampleBuffer(설계 2026-12-20 §5.3 그림 · §5.6 임시 배치 — 시안이 오면 배치 · 글자 크기 · 색만 바꾼다).
// 줄: 제목(비었으면 그 줄 없이 시계를 위로) · 시계(clockLabel과 같은 규칙) · footer · 목표 막대(goal > 0만). 이모지 0.
final class PipRenderer {
  private let width = 1280
  private let height = 720
  private var pool: CVPixelBufferPool?

  // palette.dark(app/src/theme/tokens.ts)
  private let bg = UIColor(red: 0x0E / 255, green: 0x0F / 255, blue: 0x10 / 255, alpha: 1)
  private let ink = UIColor(red: 0xEC / 255, green: 0xEB / 255, blue: 0xE6 / 255, alpha: 1)
  private let text2 = UIColor(red: 0xA3 / 255, green: 0xA0 / 255, blue: 0x99 / 255, alpha: 1)
  private let line = UIColor(red: 0x2A / 255, green: 0x2C / 255, blue: 0x2F / 255, alpha: 1)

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

  private func paint(_ f: PipValues, seconds: Int, ctx: CGContext) {
    let w = CGFloat(width)
    let h = CGFloat(height)
    ctx.setFillColor(bg.cgColor)
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    let pad = h * 0.06
    let inner = w - pad * 2
    var y = pad
    if !f.title.isEmpty {
      draw(f.title, font: Self.font("IBMPlexSansKR-Medm", h * 0.13 * 0.72, .medium), color: ink, rect: CGRect(x: pad, y: y, width: inner, height: h * 0.13))
      y += h * 0.13
    }
    draw(Self.clock(seconds), font: Self.font("IBMPlexMono-Medm", h * 0.38 * 0.78, .medium, mono: true), color: ink, rect: CGRect(x: pad, y: y, width: inner, height: h * 0.38))
    y += h * 0.38
    draw(f.footer, font: Self.font("IBMPlexSansKR", h * 0.11 * 0.72, .regular), color: text2, rect: CGRect(x: pad, y: y, width: inner, height: h * 0.11))
    if f.goalSeconds > 0 {
      let barH = h * 0.03
      let bar = CGRect(x: pad, y: h - pad - barH, width: inner, height: barH)
      ctx.setFillColor(line.cgColor)
      ctx.fill(bar)
      let ratio = min(1, CGFloat(seconds) / CGFloat(f.goalSeconds))
      ctx.setFillColor(ink.cgColor)
      ctx.fill(CGRect(x: bar.minX, y: bar.minY, width: bar.width * ratio, height: barH))
    }
  }

  private func draw(_ text: String, font: UIFont, color: UIColor, rect: CGRect) {
    let style = NSMutableParagraphStyle()
    style.lineBreakMode = .byTruncatingTail
    NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: style])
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
