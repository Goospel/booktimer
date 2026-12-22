import CoreMedia
import CoreVideo
import UIKit

// 창 그림 → CMSampleBuffer(설계 2026-12-22 전화 · 확대 · 그림 §5). 정사각 188pt 판을 6배(1128px)로 그린다 — 아래 좌표는 모두 188pt 기준이다.
// 시계는 시스템 단추(왼쪽 위 ✕ · 오른쪽 위 확대 · 가운데 ■)가 떠도 안 가려지는 띠에, 나머지는 그 아래 가운데로 모은다.
// 글 조립은 JS 몫(footer · goalLabel) — 여기는 그리기만. 분마다 바뀌는 「오늘 N분」만 여기서 만든다(JS는 초마다 돌지 않는다). 이모지 0.
final class PipRenderer {
  private let side = 1128
  private var pool: CVPixelBufferPool?

  // palette.light(app/src/theme/tokens.ts) — 다크 모드에서도 고정
  private let bg = UIColor(red: 0xE7 / 255, green: 0xE9 / 255, blue: 0xEB / 255, alpha: 1)
  private let ink = UIColor(red: 0x11 / 255, green: 0x13 / 255, blue: 0x15 / 255, alpha: 1)
  private let text2 = UIColor(red: 0x56 / 255, green: 0x5B / 255, blue: 0x61 / 255, alpha: 1)
  private let mark = UIColor(red: 0x7A / 255, green: 0x7F / 255, blue: 0x85 / 255, alpha: 1)
  private let signal = UIColor(red: 0xC2 / 255, green: 0x56 / 255, blue: 0x00 / 255, alpha: 1)
  private let lampOff = UIColor(red: 0x8C / 255, green: 0x91 / 255, blue: 0x96 / 255, alpha: 1)

  func render(_ f: PipValues, clock: Int, today: Int) -> CMSampleBuffer? {
    guard let pixel = makePixelBuffer() else { return nil }
    CVPixelBufferLockBaseAddress(pixel, [])
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          let ctx = CGContext(
            data: CVPixelBufferGetBaseAddress(pixel),
            width: side,
            height: side,
            bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(pixel),
            space: space,
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
    else {
      CVPixelBufferUnlockBaseAddress(pixel, [])
      return nil
    }
    // Quartz 원점은 왼쪽 아래 — UIKit 그리기(NSAttributedString.draw)는 왼쪽 위를 가정한다. 뒤집지 않으면 글이 거꾸로 선다
    ctx.translateBy(x: 0, y: CGFloat(side))
    ctx.scaleBy(x: 6, y: -6)
    UIGraphicsPushContext(ctx)
    paint(f, clock: clock, today: today, ctx: ctx)
    UIGraphicsPopContext()
    CVPixelBufferUnlockBaseAddress(pixel, [])
    return sample(pixel)
  }

  /// 왼쪽 위 원점(위에서 뒤집어 둠) · 좌우 13~175 · y는 기준선 — 자리 표는 설계 §5
  private func paint(_ f: PipValues, clock: Int, today: Int, ctx: CGContext) {
    ctx.setFillColor(bg.cgColor)
    ctx.fill(CGRect(x: 0, y: 0, width: 188, height: 188))
    // 시계 — 1시간부터는 자리가 늘어 32pt(폭 134 · 10시간부터 154). 고정폭이라 초마다 흔들리지 않는다. 멈추면 mark
    drawLine(Self.clock(clock), Self.font("IBMPlexMono-Medm", clock < 3600 ? 36 : 32, .medium, mono: true), f.running ? ink : mark, baseline: 58)
    if !f.title.isEmpty { drawLine(f.title, Self.sans(15), ink, baseline: 85) }
    // 상태 = 점(6) + 틈(5) + 글을 한 묶음으로 가운데 — 그래서 글은 5.5 오른쪽. 제목이 없으면(공부) 제목 자리로 올린다
    let y: CGFloat = f.title.isEmpty ? 85 : 106
    let half = (f.footer as NSString).size(withAttributes: [.font: Self.sans(12)]).width / 2
    ctx.setFillColor((f.running ? signal : lampOff).cgColor) // 주황은 재는 중에만
    ctx.fillEllipse(in: CGRect(x: 88.5 - half, y: y - 7.3, width: 6, height: 6))
    drawLine(f.footer, Self.sans(12), text2, baseline: y, shift: 5.5)
    guard f.mode == "reading" else { return }
    let todayText = "오늘 \(Self.duration(today))"
    guard f.goalSeconds > 0 else {
      drawLine(todayText, Self.sans(11), text2, baseline: 154)
      return
    }
    // 목표 눈금 — 7pt마다 1pt 눈금 24개 위에 읽은 만큼 채운다
    ctx.setFillColor(mark.cgColor)
    for k in 0..<24 { ctx.fill(CGRect(x: 13 + 7 * k, y: 128, width: 1, height: 10)) }
    ctx.setFillColor(ink.cgColor)
    let ratio: CGFloat = min(1, CGFloat(today) / CGFloat(f.goalSeconds))
    ctx.fill(CGRect(x: 13, y: 128, width: 162 * ratio, height: 10))
    drawLine(todayText, Self.sans(11), text2, baseline: 154, align: .left)
    drawLine(f.goalLabel, Self.sans(11), text2, baseline: 154, align: .right)
  }

  /// 한 줄 · 꼬리 말줄임. draw(with:)는 줄 상자 윗변에 그리므로 기준선 − ascender(런타임 값)
  private func drawLine(_ text: String, _ font: UIFont, _ color: UIColor, baseline: CGFloat, align: NSTextAlignment = .center, shift: CGFloat = 0) {
    let style = NSMutableParagraphStyle()
    style.lineBreakMode = .byTruncatingTail
    style.alignment = align
    let rect = CGRect(x: 13 + shift, y: baseline - font.ascender, width: 162, height: font.lineHeight)
    NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: style])
      .draw(with: rect, options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], context: nil)
  }

  private static func sans(_ size: CGFloat) -> UIFont { font("IBMPlexSansKR-Medm", size, .medium) }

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

  /// durationLabel(app/src/lib/format.ts)과 같은 규칙 — 분 아래 버림
  private static func duration(_ seconds: Int) -> String {
    let m = max(0, seconds) / 60
    return m < 60 ? "\(m)분" : m % 60 == 0 ? "\(m / 60)시간" : "\(m / 60)시간 \(m % 60)분"
  }

  private func makePixelBuffer() -> CVPixelBuffer? {
    if pool == nil {
      let attrs: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: side,
        kCVPixelBufferHeightKey as String: side,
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
