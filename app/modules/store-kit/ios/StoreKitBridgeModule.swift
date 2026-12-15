import ExpoModulesCore
import StoreKit
import UIKit

// 앱 안 구매(StoreKit 2) 다리 — 1.4.0 응원 · 1.4.1 모임(설계 2026-12-16 §5.2). 네이티브는 판단하지 않는다:
// 끝낼지(finish) 말지는 JS(app/src/lib/iap.ts의 처리기 목록)가 정하고, 끝내기는 JS가 finish(id)를 부를 때만 한다(REQ-07).

/// 끝내지 않은 거래를 id로 쥔다 — finish(id)가 여기서 꺼낸다(갱신 · 구매 · drain이 동시에 닿으니 actor)
actor PendingTransactions {
  private var map: [UInt64: StoreKit.Transaction] = [:]
  func put(_ t: StoreKit.Transaction) { map[t.id] = t }
  func take(_ id: UInt64) -> StoreKit.Transaction? { map.removeValue(forKey: id) }
}

final class NoSceneException: Exception, @unchecked Sendable {
  override var reason: String { "No active window scene" }
}

final class BadTokenException: Exception, @unchecked Sendable {
  override var reason: String { "appAccountToken is not a UUID" }
}

public class StoreKitBridgeModule: Module {
  private let pending = PendingTransactions()
  private var updates: Task<Void, Never>?

  public func definition() -> ModuleDefinition {
    Name("StoreKitBridge")
    Events("onTransaction")

    // 켤 때부터 듣는다(Apple 권장 — 끝내지 않은 거래를 켤 때 한 번 준다). JS가 아직 안 붙어 이벤트가 버려져도 거래는 끝나지 않았으니 drain이 다시 줍는다
    OnCreate {
      self.updates = Task {
        for await r in StoreKit.Transaction.updates {
          self.sendEvent("onTransaction", await self.keep(r))
        }
      }
    }

    OnDestroy {
      self.updates?.cancel()
    }

    AsyncFunction("products") { (ids: [String]) async throws -> [[String: Any]] in
      try await Product.products(for: ids).map { p -> [String: Any] in
        ["id": p.id, "displayName": p.displayName, "displayPrice": p.displayPrice, "type": p.type.rawValue]
      }
    }

    AsyncFunction("purchase") { (id: String, token: String?) async throws -> [String: Any] in
      // 구매 연결값(경계 d · REQ-23) — 응원은 nil. UUID가 아니면 사지 않는다(잘못 이은 구매를 만들지 않는다)
      var options: Set<Product.PurchaseOption> = []
      if let token {
        guard let uuid = UUID(uuidString: token) else { throw BadTokenException() }
        options.insert(.appAccountToken(uuid))
      }
      guard let product = try await Product.products(for: [id]).first else { return ["status": "missing"] }
      switch try await Self.buy(product, options) {
      case .success(let r): return ["status": "success", "tx": await self.keep(r)]
      case .userCancelled: return ["status": "cancelled"]
      case .pending: return ["status": "pending"]
      @unknown default: return ["status": "cancelled"]
      }
    }

    AsyncFunction("unfinished") { () async -> [[String: Any]] in
      var out: [[String: Any]] = []
      for await r in StoreKit.Transaction.unfinished { out.append(await self.keep(r)) }
      return out
    }

    AsyncFunction("finish") { (id: String) async -> Bool in
      guard let n = UInt64(id) else { return false }
      var t = await self.pending.take(n)
      if t == nil {
        for await r in StoreKit.Transaction.unfinished where r.unsafePayloadValue.id == n {
          t = r.unsafePayloadValue
          break
        }
      }
      guard let t else { return false }
      await t.finish() // 이 모듈에서 finish()를 부르는 유일한 곳 — 판단은 JS(lib/iap.ts)가 한다(REQ-07)
      return true
    }

    // 비소모성 복원(경계 a · f) — 1.4.0 JS는 쓰지 않는다. 1.4.1 모임 「참가권 불러오기」가 쓴다(나중에 더하면 네이티브 빌드 · version 올림)
    AsyncFunction("entitlements") { () async -> [[String: Any]] in
      var out: [[String: Any]] = []
      for await r in StoreKit.Transaction.currentEntitlements { out.append(Self.describe(r)) }
      return out
    }

    AsyncFunction("sync") { () async throws in
      try await AppStore.sync()
    }
  }

  /// 장면 찾기와 구매를 메인 액터 한 곳에서 — 장면(UI 객체)을 액터 밖으로 넘기지 않는다. 장면 없는 purchase()는 iPad 여러 창에서 엉뚱한 창에 뜬다
  @MainActor private static func buy(_ product: Product, _ options: Set<Product.PurchaseOption>) async throws -> Product.PurchaseResult {
    let found = UIApplication.shared.connectedScenes.first { $0.activationState == .foregroundActive } as? UIWindowScene
    guard let scene = found else { throw NoSceneException() }
    return try await product.purchase(confirmIn: scene, options: options)
  }

  /// 판단 없이 넘기고, 나중에 finish(id)가 찾도록 쥔다
  private func keep(_ r: VerificationResult<StoreKit.Transaction>) async -> [String: Any] {
    await pending.put(r.unsafePayloadValue)
    return Self.describe(r)
  }

  private static func describe(_ r: VerificationResult<StoreKit.Transaction>) -> [String: Any] {
    let t = r.unsafePayloadValue
    let verified: Bool
    if case .verified = r { verified = true } else { verified = false }
    return ["id": String(t.id), "originalId": String(t.originalID), "productId": t.productID,
            "jws": r.jwsRepresentation, "verified": verified, "revoked": t.revocationDate != nil]
  }
}
