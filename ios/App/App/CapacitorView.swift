import SwiftUI
import Capacitor
import Security
import Vision

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController { FolioBridge() }
    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

final class FolioBridge: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(FolioLocalPlugin())
    }
}

@objc(FolioLocalPlugin)
final class FolioLocalPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "FolioLocalPlugin"
    let jsName = "FolioLocal"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "loadToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recognize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "lookup", returnType: CAPPluginReturnPromise)
    ]

    private var key: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "com.folio.notes.onedrive",
         kSecAttrAccount as String: "refresh-token"]
    }

    private func isLocalPage() -> Bool {
        let url = bridge?.webView?.url
        return url?.scheme == "capacitor" && url?.host == "localhost"
    }

    @objc func loadToken(_ call: CAPPluginCall) {
        guard isLocalPage() else { call.reject("Untrusted origin"); return }
        var query = key
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { call.resolve(["token": ""]); return }
        guard status == errSecSuccess, let data = result as? Data,
              let token = String(data: data, encoding: .utf8) else {
            call.reject("OneDrive 钥匙串读取失败"); return
        }
        call.resolve(["token": token])
    }

    @objc func saveToken(_ call: CAPPluginCall) {
        guard isLocalPage() else { call.reject("Untrusted origin"); return }
        guard let token = call.getString("token") else { call.reject("Token missing"); return }
        if token.isEmpty {
            let status = SecItemDelete(key as CFDictionary)
            if status == errSecSuccess || status == errSecItemNotFound { call.resolve() }
            else { call.reject("无法清除 OneDrive 登录") }
            return
        }
        let data = Data(token.utf8)
        var status = SecItemUpdate(key as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var item = key
            item[kSecValueData as String] = data
            item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(item as CFDictionary, nil)
        }
        if status == errSecSuccess { call.resolve() } else { call.reject("OneDrive 登录保存失败") }
    }

    @objc func recognize(_ call: CAPPluginCall) {
        guard let encoded = call.getString("image"), let data = Data(base64Encoded: encoded) else {
            call.reject("无法读取页面图像"); return
        }
        let preferred = call.getString("language") == "ja" ? ["ja-JP","en-US"] : ["zh-Hans","ja-JP","en-US"]
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                let supported = try request.supportedRecognitionLanguages()
                let languages = preferred.filter { supported.contains($0) }
                if !languages.isEmpty { request.recognitionLanguages = languages }
                try VNImageRequestHandler(data: data).perform([request])
                let text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
                call.resolve(["text": text])
            } catch { call.reject("本机未能识别该页面") }
        }
    }

    @objc func lookup(_ call: CAPPluginCall) {
        guard let term = call.getString("term"), !term.isEmpty else { call.reject("请输入词语"); return }
        DispatchQueue.main.async { [weak self] in
            guard UIReferenceLibraryViewController.dictionaryHasDefinition(forTerm: term),
                  let presenter = self?.bridge?.viewController else { call.resolve(["found": false]); return }
            presenter.present(UIReferenceLibraryViewController(term: term), animated: true)
            call.resolve(["found": true])
        }
    }
}
