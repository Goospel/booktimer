import ExpoModulesCore
import ObjectiveC
import UIKit

// RN 0.88 Fabric 어댑터는 maxLength로 글을 자르면 칸 글의 사본에 자른 글을 끼워 setAttributedText:로 직접 넣는다
// (RCTBackedTextInputDelegateAdapter.mm :316-318). 칸이 비어 있으면 끼운 글에 속성이 0개 → 검정 · 작은 기본 글꼴(M2).
// RN 0.59 #24989가 고쳤던 갈래(빈 칸이면 칸 서식을 입힌다)가 Fabric으로 옮기며 빠졌다 — 그 setter 앞에서 되살린다.
public final class MaxLengthStyleModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MaxLengthStyle")
    // OnCreate는 main이 아닐 수 있다. 런타임 교체와 플래그는 main에서만 만진다(key-commands OnDestroy와 같은 홉)
    OnCreate {
      DispatchQueue.main.async { MainActor.assumeIsolated { MaxLengthStyle.installOnce() } }
    }
  }
}

@MainActor
enum MaxLengthStyle {
  private static var installed = false

  static func installOnce() {
    guard !installed else { return }  // 개발 앱을 reload해서 OnCreate가 다시 와도 한 번만 감싼다
    installed = true
    // 여러 줄 칸만 감싼다. 한 줄 칸에서 M2가 나는 곳은 로그인 전 연결 코드 칸뿐이라 건드리지 않는다
    guard let cls = NSClassFromString("RCTUITextView") else { return }  // RN이 이름을 바꾸면 아무것도 안 한다
    wrapSetAttributedText(of: cls)
  }

  nonisolated private static func wrapSetAttributedText(of cls: AnyClass) {
    let sel = NSSelectorFromString("setAttributedText:")
    guard let method = class_getInstanceMethod(cls, sel) else { return }
    typealias Setter = @convention(c) (AnyObject, Selector, NSAttributedString?) -> Void
    // void setter라 돌려받는 객체가 없다 — IMP를 C 함수로 부르는 표준 꼴(소유권 함정 없음)
    let original = unsafeBitCast(method_getImplementation(method), to: Setter.self)
    let wrapped: @convention(block) (AnyObject, NSAttributedString?) -> Void = { view, value in
      original(view, sel, repaired(value, for: view))
    }
    let imp = imp_implementationWithBlock(wrapped)
    // 클래스에 자기 구현이 없으면 그 클래스에만 더한다 — 부모(UITextView)의 IMP를 바꾸면 앱의 모든 글 칸이 바뀐다
    if !class_addMethod(cls, sel, imp, method_getTypeEncoding(method)) {
      method_setImplementation(method, imp)
    }
  }

  /// 첫 글자에 속성이 하나도 없는 글(= 빈 칸에 RN이 잘라 넣은 글)만 칸 서식으로 바꾼다. 나머지는 그대로 넘긴다
  nonisolated static func repaired(_ value: NSAttributedString?, for view: AnyObject) -> NSAttributedString? {
    guard let value, value.length > 0,
          value.attributes(at: 0, effectiveRange: nil).isEmpty,
          let attrs = defaultAttributes(of: view), !attrs.isEmpty
    else { return value }
    return NSAttributedString(string: value.string, attributes: attrs)
  }

  /// RN이 props로 만든 칸 서식. 이름이 없으면 nil(KVC 예외 대신)
  nonisolated private static func defaultAttributes(of view: AnyObject) -> [NSAttributedString.Key: Any]? {
    guard let object = view as? NSObject else { return nil }
    let key = "defaultTextAttributes"
    guard object.responds(to: NSSelectorFromString(key)) else { return nil }
    return object.value(forKey: key) as? [NSAttributedString.Key: Any]
  }
}
