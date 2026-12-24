import AVFoundation
import AVKit
import CallKit
import CoreMedia
import UIKit

// PiP 창 상태 · 델리게이트 · 신호 · 소리 · 소스 보기 · 틱(설계 2026-12-20 §5.3 동작 규칙 표).
// 「신호 X」 = onState { state: "X", at }. 판정하지 않는다 — 누름 · 전화도 그대로 올리고 그림은 JS가 보낸다. 스스로 하는 것은 둘뿐: ‖에 초침 세우기 · 앱이 앞에 오면 창 닫기.

/// 창 값(Record에서 옮긴 것 — 컨트롤러는 Record를 들고 다니지 않는다)
struct PipValues {
  let mode: String
  let title: String
  let footer: String
  let goalLabel: String
  let running: Bool
  let startMs: Double
  let baseSeconds: Double
  let originMs: Double
  let capMs: Double
  let goalSeconds: Double

  init(_ f: PipFrame) {
    mode = f.mode
    title = f.title
    footer = f.footer
    goalLabel = f.goalLabel
    running = f.running
    startMs = f.startMs
    baseSeconds = f.baseSeconds
    originMs = f.originMs
    capMs = f.capMs
    goalSeconds = f.goalSeconds
  }

  /// 큰 시계 = 이번 측정 시간(REQ-30). JS pipClock과 같은 셈
  func clock(at t: Double) -> Int {
    max(0, Int(((min(t, capMs) - startMs) / 1000).rounded(.down)))
  }

  /// 오늘 합계 — 「오늘 N분」 · 막대. JS pipSeconds와 같은 셈 — base + max(0, floor((min(t, cap) − origin) / 1000))
  func seconds(at t: Double) -> Int {
    Int(baseSeconds) + max(0, Int(((min(t, capMs) - originMs) / 1000).rounded(.down)))
  }
}

/// 실험 설정(JS pipOptions가 이미 범위로 자른 값)
struct PipSettings {
  var back = true
  var size: Double = 40
  var alpha: Double = 1
  var mix = true
  var silent = false
  var linear = true
  var live = false
  var tb = true
  var prohibit = false

  init() {}

  init(_ o: PipOptions) {
    back = o.back
    size = o.size
    alpha = o.alpha
    mix = o.mix
    silent = o.silent
    linear = o.linear
    live = o.live
    tb = o.tb
    prohibit = o.prohibit
  }
}

enum PipSupport {
  static func isSupported() -> Bool { AVPictureInPictureController.isPictureInPictureSupported() }
}

@MainActor
final class PipController: NSObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate, CXCallObserverDelegate {
  static let shared = PipController()
  /// 시스템 막대의 길이(초) — 실제 시간이 아니라 비율의 자다(REQ-29)
  private static let span = 1e7

  private weak var module: PipModule?
  private var settings = PipSettings()
  private var frame: PipValues?
  private var source: UIView?
  private var display: AVSampleBufferDisplayLayer?
  private var pip: AVPictureInPictureController?
  private var observations: [NSKeyValueObservation] = []
  private var tokens: [NSObjectProtocol] = []
  private var timer: DispatchSourceTimer?
  private var shownSecond = -1
  private var audioHeld = false
  private var silentPlayer: AVAudioPlayer?
  private var prohibitAsked = false
  private let calls = CXCallObserver()
  private var knownCalls: Set<UUID> = []
  private let renderer = PipRenderer()

  // MARK: JS에서

  func configure(_ s: PipSettings, module: PipModule) {
    self.module = module
    settings = s
    pip?.requiresLinearPlayback = s.linear
  }

  func update(_ f: PipValues?, module: PipModule) {
    self.module = module
    // 신뢰 경계 — Int(Double)는 NaN · 무한대 · 범위 밖에서 앱을 죽인다(JS도 거르지만 한 번 더). 깨진 판은 닫는다
    guard let f, [f.startMs, f.baseSeconds, f.originMs, f.capMs, f.goalSeconds].allSatisfy(\.isFinite),
          abs(f.startMs) < 1e15, abs(f.baseSeconds) < 1e12, abs(f.originMs) < 1e15, abs(f.capMs) < 1e15 else {
      close()
      return
    }
    if pip == nil { prepare() }
    guard let pip else { return } // 지원 안 됨 · 창 없음
    let wasRunning = frame?.running ?? false
    frame = f
    draw(force: true)
    if let tb = display?.controlTimebase { CMTimebaseSetRate(tb, rate: f.running ? 1 : 0) }
    pip.invalidatePlaybackState()
    pip.canStartPictureInPictureAutomaticallyFromInline = f.running
    // 꺼짐 → 켜짐으로 넘어갈 때만 잡는다 — 매 판 잡으면 말로 쓰기가 쥔 세션을 빼앗는다
    if f.running && !wasRunning { holdAudio() }
    if !f.running && !pip.isPictureInPictureActive { releaseAudio() }
    if pip.isPictureInPictureActive { startTick() }
  }

  /// 말로 쓰기가 세션을 놓은 직후에만 불린다 — 카테고리를 묻지 않는다
  func reassertAudio() {
    if frame?.running == true { holdAudio() }
  }

  func teardown() {
    close()
    tokens.forEach { NotificationCenter.default.removeObserver($0) }
    tokens = []
    calls.setDelegate(nil, queue: nil)
    observations.forEach { $0.invalidate() }
    observations = []
    pip?.delegate = nil
    pip = nil
    display = nil
    source?.removeFromSuperview()
    source = nil
    module = nil
  }

  // MARK: 준비 · 닫기

  private func prepare() {
    guard AVPictureInPictureController.isPictureInPictureSupported(), let window = Self.keyWindow() else { return }
    let side = CGFloat(settings.size)
    let view = UIView(frame: CGRect(x: 0, y: 0, width: side, height: side))
    view.isUserInteractionEnabled = false
    view.alpha = CGFloat(settings.alpha)
    let layer = AVSampleBufferDisplayLayer()
    layer.videoGravity = .resizeAspect
    layer.frame = view.bounds
    if settings.tb {
      var tb: CMTimebase?
      CMTimebaseCreateWithSourceClock(allocator: kCFAllocatorDefault, sourceClock: CMClockGetHostTimeClock(), timebaseOut: &tb)
      if let tb {
        // span만큼 앞 — 켠 지 얼마 안 된 기기에서도 시간 범위의 시작이 0 아래로 내려가지 않는다. 표본은 곧바로 보이는 것(DisplayImmediately)이라 이 시계를 안 본다
        CMTimebaseSetTime(tb, time: CMClockGetTime(CMClockGetHostTimeClock()) + CMTime(seconds: Self.span, preferredTimescale: 1))
        CMTimebaseSetRate(tb, rate: 0)
        layer.controlTimebase = tb
      }
    }
    view.layer.addSublayer(layer)
    // back = RN 루트 뒤(안 보인다) · 아니면 맨 앞 왼쪽 위 — 어느 쪽이 자동 시작되는지는 U-598이 쟀다(back = 뜬다)
    if settings.back { window.insertSubview(view, at: 0) } else { window.addSubview(view) }

    display = layer // 컨트롤러보다 먼저 — 만드는 순간 시간 범위를 물어도 끝이 있는 답을 준다(REQ-29)
    let controller = AVPictureInPictureController(contentSource: .init(sampleBufferDisplayLayer: layer, playbackDelegate: self))
    controller.delegate = self
    controller.requiresLinearPlayback = settings.linear
    observations = [
      controller.observe(\.isPictureInPicturePossible, options: [.initial, .new]) { [weak self] c, _ in
        let on = c.isPictureInPicturePossible
        Self.onMain { self?.signal(on ? "possible-on" : "possible-off") }
      },
      controller.observe(\.isPictureInPictureSuspended, options: [.new]) { [weak self] c, _ in
        let on = c.isPictureInPictureSuspended
        Self.onMain { self?.signal(on ? "suspended-on" : "suspended-off") }
      },
    ]
    listen()
    source = view
    pip = controller
  }

  private func close() {
    closeNow()
    pip?.canStartPictureInPictureAutomaticallyFromInline = false
    stopTick()
    stopSilent()
    releaseAudio()
    frame = nil
    shownSecond = -1
  }

  /// 우리가 창을 닫는 자리는 여기 하나 — 늘 stop-call을 먼저 남긴다(로그에서 iOS · 사람이 닫은 것과 가른다)
  private func closeNow() {
    guard let pip, pip.isPictureInPictureActive else { return }
    signal("stop-call")
    pip.stopPictureInPicture()
  }

  private func listen() {
    let center = NotificationCenter.default
    func on(_ name: Notification.Name, _ body: @escaping @MainActor () -> Void) {
      tokens.append(center.addObserver(forName: name, object: nil, queue: .main) { _ in MainActor.assumeIsolated { body() } })
    }
    on(UIApplication.didBecomeActiveNotification) { [weak self] in
      guard let self else { return }
      signal("active")
      closeNow()
    }
    on(UIApplication.willResignActiveNotification) { [weak self] in self?.signal("resign") }
    on(UIApplication.didEnterBackgroundNotification) { [weak self] in
      guard let self else { return }
      signal("background")
      self.prohibitAsked = false // 나갈 때마다 다시 찍는다 — 잠근 시각 뒤의 prohibit-asked가 U-605의 증거
    }
    on(UIApplication.willEnterForegroundNotification) { [weak self] in self?.signal("foreground") }
    on(UIApplication.protectedDataWillBecomeUnavailableNotification) { [weak self] in self?.signal("protected-off") }
    on(UIApplication.protectedDataDidBecomeAvailableNotification) { [weak self] in self?.signal("protected-on") }
    tokens.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] n in
      let info = n.userInfo ?? [:]
      let type = info[AVAudioSessionInterruptionTypeKey] as? UInt
      let reason = info[AVAudioSessionInterruptionReasonKey] as? UInt
      let options = info[AVAudioSessionInterruptionOptionKey] as? UInt
      let detail = "reason=\(reason.map(String.init) ?? "-") options=\(options.map(String.init) ?? "-")"
      let began = type == AVAudioSession.InterruptionType.began.rawValue
      // 앱이 잠들었다 깨어날 때 오는 began은 끝(ended)이 오지 않는다 — 신호로 올리면 JS가 그 뒤 누름을 버린다(리뷰 #1524). 로그만
      // (podspec 최소 iOS 17이라 14.5 미만의 WasSuspendedKey 갈래는 없다)
      if began, reason == AVAudioSession.InterruptionReason.appWasSuspended.rawValue {
        NSLog("[pip] interrupt-began skipped (appWasSuspended) %@", detail)
        return
      }
      MainActor.assumeIsolated { self?.signal(began ? "interrupt-began" : "interrupt-ended", detail) }
    })
    knownCalls = Set(calls.calls.map(\.uuid)) // 이미 하던 통화는 벨이 아니다
    calls.setDelegate(self, queue: .main)
  }

  // 전화 = 처음 본 통화에 한 번만(받음 · 보류로 바뀌는 것은 올리지 않는다). hasConnected로 벨을 가르지 않는다 — iOS 18은 거절한 전화도 참이다(REQ-25)
  nonisolated func callObserver(_ callObserver: CXCallObserver, callChanged call: CXCall) {
    let (id, out, conn, ended) = (call.uuid, call.isOutgoing, call.hasConnected, call.hasEnded)
    MainActor.assumeIsolated {
      if ended {
        signal("call-ended")
      } else if knownCalls.insert(id).inserted {
        signal("call-began", "out=\(out ? 1 : 0) conn=\(conn ? 1 : 0)")
      }
    }
  }

  // MARK: 신호

  private func signal(_ state: String, _ detail: String? = nil) {
    var body: [String: Any] = ["state": state, "at": Self.nowMs()]
    if let detail { body["detail"] = detail }
    module?.sendEvent("onState", body)
  }

  nonisolated private static func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }

  nonisolated private static func onMain(_ body: @escaping @MainActor () -> Void) {
    DispatchQueue.main.async { MainActor.assumeIsolated { body() } }
  }

  private static func keyWindow() -> UIWindow? {
    UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
      .first { $0.isKeyWindow }
  }

  // MARK: 소리 — 측정 중에만 섞는 설정으로 잡는다. 앱은 소리를 틀지 않는다(silent=1일 때 창이 떠 있는 동안 무음만)

  private func holdAudio() {
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playback, mode: .default, options: settings.mix ? [.mixWithOthers] : [])
      try session.setActive(true)
      audioHeld = true
    } catch {
      signal("audio-failed", error.localizedDescription)
    }
  }

  private func releaseAudio() {
    guard audioHeld else { return }
    audioHeld = false
    let session = AVAudioSession.sharedInstance()
    // 다른 쪽(말로 쓰기)이 카테고리를 바꿨으면 그쪽 세션이다 — 놓지 않는다
    guard session.category == .playback else { return }
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func startSilent() {
    guard settings.silent, silentPlayer == nil, let player = try? AVAudioPlayer(data: Self.silentWav()) else { return }
    player.numberOfLoops = -1
    player.play()
    silentPlayer = player
  }

  private func stopSilent() {
    silentPlayer?.stop()
    silentPlayer = nil
  }

  /// 메모리에서 만든 1초 무음(8kHz · 16비트 · 모노 WAV)
  private static func silentWav() -> Data {
    let rate: UInt32 = 8000
    let bytes = rate * 2
    var d = Data()
    func put(_ s: String) { d.append(contentsOf: Array(s.utf8)) }
    func u32(_ v: UInt32) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
    func u16(_ v: UInt16) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
    put("RIFF"); u32(36 + bytes); put("WAVE")
    put("fmt "); u32(16); u16(1); u16(1); u32(rate); u32(rate * 2); u16(2); u16(16)
    put("data"); u32(bytes)
    d.append(Data(count: Int(bytes)))
    return d
  }

  // MARK: 그림 · 틱

  private func draw(force: Bool) {
    guard let f = frame, let display else { return }
    let now = Self.nowMs()
    let s = f.clock(at: now)
    if !force && s == shownSecond { return }
    shownSecond = s
    guard let buffer = renderer.render(f, clock: s, today: f.seconds(at: now)) else { return }
    let r = display.sampleBufferRenderer
    if r.status == .failed || r.requiresFlushToResumeDecoding { r.flush() }
    r.enqueue(buffer)
  }

  /// 측정 시작 기준 다음 초 경계 + 15ms에 한 번(secondTickDelay와 같은 규칙) — 매 틱 벽시계로 다시 셈한다(useSecondTick과 같은 꼴).
  /// 고정 1초 반복은 첫 마감이 경계 직전이면 매초 한 박자 늦게 그리고, 잠든 뒤 단조 시계와 벽시계가 어긋난다(리뷰 #1524). 흐르는 창이 떠 있을 때만
  private func startTick() {
    stopTick()
    guard let f = frame, f.running, pip?.isPictureInPictureActive == true else { return }
    let elapsed = Self.nowMs() - f.startMs
    let delay = 1000 - ((elapsed.truncatingRemainder(dividingBy: 1000)) + 1000).truncatingRemainder(dividingBy: 1000)
    let t = DispatchSource.makeTimerSource(queue: .main)
    t.schedule(deadline: .now() + .milliseconds(Int(delay.rounded(.up)) + 15))
    t.setEventHandler { [weak self] in MainActor.assumeIsolated { self?.tick() } }
    t.resume()
    timer = t
  }

  private func tick() {
    guard let f = frame else {
      stopTick()
      return
    }
    let minute = shownSecond / 60
    draw(force: false)
    if shownSecond / 60 != minute { pip?.invalidatePlaybackState() } // 시스템 막대를 옮긴다 — 시간 범위는 다시 물을 때만 바뀐다(REQ-29)
    if f.running && Self.nowMs() < f.capMs { startTick() } else { stopTick() } // cap에 닿으면 마지막으로 그리고 멈춤
  }

  private func stopTick() {
    timer?.cancel()
    timer = nil
  }

  // MARK: AVPictureInPictureControllerDelegate

  func pictureInPictureControllerWillStartPictureInPicture(_ pictureInPictureController: AVPictureInPictureController) {
    signal("will-start")
  }

  func pictureInPictureControllerDidStartPictureInPicture(_ pictureInPictureController: AVPictureInPictureController) {
    signal("started")
    draw(force: true)
    startTick()
    startSilent()
    // 창이 다 뜨기 전에 앱으로 돌아왔다 — active 때는 닫을 창이 없었다. 델리게이트 안에서 닫지 않고 한 박자 넘긴다
    if UIApplication.shared.applicationState == .active { Self.onMain { [weak self] in self?.closeNow() } }
  }

  func pictureInPictureController(_ pictureInPictureController: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
    signal("failed", error.localizedDescription)
  }

  func pictureInPictureControllerWillStopPictureInPicture(_ pictureInPictureController: AVPictureInPictureController) {
    signal("will-stop")
  }

  func pictureInPictureControllerDidStopPictureInPicture(_ pictureInPictureController: AVPictureInPictureController) {
    signal("stopped")
    stopTick()
    stopSilent()
    if !(frame?.running ?? false) { releaseAudio() }
  }

  // 되살릴 화면이 없다 — 앱은 나가기 전 화면 그대로다(REQ-27)
  func pictureInPictureController(_ pictureInPictureController: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void) {
    signal("restore")
    completionHandler(true)
  }

  // MARK: AVPictureInPictureSampleBufferPlaybackDelegate

  // 판정 없음 — 사람이 누른 것인지(잠금 · ✕ 같은 시스템 정지가 아닌지)는 JS가 앞뒤 신호로 가른다(REQ-12). 그림 · 단추도 JS가 곧 보낸다(REQ-20)
  func pictureInPictureController(_ pictureInPictureController: AVPictureInPictureController, setPlaying playing: Bool) {
    signal(playing ? "set-playing-on" : "set-playing-off")
    if !playing { stopTick() } // 누른 초에서 세운다 — JS 그림이 오기 전에 1초 갔다가 되돌아가지 않게(REQ-21). JS는 버린 누름에도 update를 보내 다시 돌린다
    module?.sendEvent("onToggle", ["playing": playing, "at": Self.nowMs()])
  }

  // 시스템 막대 = 오늘 읽은 시간 / 목표(REQ-29). 길이 span짜리 영상의 그 비율 자리에 서 있는 것처럼 시작을 뒤로 물린다.
  // 진짜 초(길이 = 목표)로 주면 목표를 채울 때 재생 위치가 끝에 닿아 iOS가 다 본 것으로 볼 수 있다 — 이 자는 99%에서도 27시간이 남아 앱이 잠들어도 안 닿는다. 목표 없음 · 공부 · 아직 판이 없음 = 빈 막대
  func pictureInPictureControllerTimeRangeForPlayback(_ pictureInPictureController: AVPictureInPictureController) -> CMTimeRange {
    // live=1(되돌리기) · tb=0 — 끝이 없으면 iOS가 「실시간」 배지를 그린다. 음의 무한 시작은 CPU 과다 보고가 있어 쓰지 않는다
    guard !settings.live, let tb = display?.controlTimebase else { return CMTimeRange(start: .zero, duration: .positiveInfinity) }
    var ratio = 0.0
    if let f = frame, f.goalSeconds > 0 { ratio = Double(f.seconds(at: Self.nowMs())) / f.goalSeconds }
    let done = min(0.99, max(1e-6, ratio)) // 바닥 = 10초 — 범위는 지금 시각을 담아야 한다. 시작이 지금과 정확히 겹치면 iOS가 먼저 읽은 시각이 밖으로 나간다
    return CMTimeRange(
      start: CMTimebaseGetTime(tb) - CMTime(seconds: done * Self.span, preferredTimescale: 1),
      duration: CMTime(seconds: Self.span, preferredTimescale: 1))
  }

  func pictureInPictureControllerIsPlaybackPaused(_ pictureInPictureController: AVPictureInPictureController) -> Bool {
    !(frame?.running ?? false)
  }

  func pictureInPictureController(_ pictureInPictureController: AVPictureInPictureController, didTransitionToRenderSize newRenderSize: CMVideoDimensions) {
    // 고정 해상도 — 시스템이 줄인다
  }

  func pictureInPictureController(_ pictureInPictureController: AVPictureInPictureController, skipByInterval skipInterval: CMTime, completion completionHandler: @escaping () -> Void) {
    completionHandler() // 10초 단추에는 기능이 없다(비목표)
  }

  // 창이 숨거나 잠겨 뒤에 있을 때 재생을 막을지 — false면 시스템이 멈출 까닭이 없다(REQ-12 · U-605)
  func pictureInPictureControllerShouldProhibitBackgroundAudioPlayback(_ pictureInPictureController: AVPictureInPictureController) -> Bool {
    if !prohibitAsked {
      prohibitAsked = true
      signal("prohibit-asked", settings.prohibit ? "1" : "0")
    }
    return settings.prohibit
  }
}
