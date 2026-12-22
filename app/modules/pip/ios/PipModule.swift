import ExpoModulesCore

// PiP 창(설계 2026-12-20 §5.3). 네이티브는 측정을 모르고 판정하지 않는다 — 그리기 · 1초 시계 · 시스템 연결만 하고,
// 누름(onToggle) · 돌아가기(onRestore) · 시스템 신호(onState)를 시각과 함께 올린다. 판정은 JS(app/src/lib/pip.ts · pipSync.ts).

/// JS NativeFrame과 같은 필드
struct PipFrame: Record {
  @Field var mode: String = "reading"
  @Field var title: String = ""
  @Field var footer: String = ""
  @Field var goalLabel: String = ""
  @Field var running: Bool = false
  @Field var baseSeconds: Double = 0
  @Field var originMs: Double = 0
  @Field var capMs: Double = 0
  @Field var goalSeconds: Double = 0
}

/// JS NativeOptions와 같은 필드. 값은 첫 기본값일 뿐 — 굳힌 값은 JS PIP_NATIVE_DEFAULTS가 configure로 보낸다
struct PipOptions: Record {
  @Field var back: Bool = true
  @Field var size: Double = 40
  @Field var alpha: Double = 1
  @Field var mix: Bool = true
  @Field var silent: Bool = false
  @Field var linear: Bool = true
  @Field var live: Bool = true
  @Field var tb: Bool = true
  @Field var prohibit: Bool = false
  @Field var hold: Double = 1000
}

public final class PipModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Pip")
    Events("onToggle", "onRestore", "onState")

    // reload마다 불린다. Hermes finalizer 스레드일 수 있어 main 홉이 먼저다(키 명령 모듈과 같은 꼴 — 홉 없이 assumeIsolated면 트랩)
    OnDestroy {
      DispatchQueue.main.async {
        MainActor.assumeIsolated { PipController.shared.teardown() }
      }
    }

    Function("isSupported") { () -> Bool in
      PipSupport.isSupported()
    }

    AsyncFunction("configure") { (o: PipOptions) in
      let settings = PipSettings(o)
      MainActor.assumeIsolated { PipController.shared.configure(settings, module: self) }
    }.runOnQueue(.main)

    AsyncFunction("update") { (f: PipFrame?) in
      let values = f.map(PipValues.init)
      MainActor.assumeIsolated { PipController.shared.update(values, module: self) }
    }.runOnQueue(.main)

    AsyncFunction("reassertAudio") {
      MainActor.assumeIsolated { PipController.shared.reassertAudio() }
    }.runOnQueue(.main)
  }
}
