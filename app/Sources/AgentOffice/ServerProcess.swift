import Foundation

/// 레포의 node 서버를 띄우고 끈다. 이미 떠 있는 서버가 있으면 그대로 쓰고,
/// 앱이 직접 띄운 프로세스만 종료 시 내린다.
final class ServerProcess {
    static let port = 8765

    private var process: Process?
    private let root: String
    private let logURL: URL

    /// 앱이 직접 서버를 띄웠는지 여부 (true 일 때만 terminate 가 의미 있음)
    private(set) var ownsProcess = false

    init() {
        if let envRoot = ProcessInfo.processInfo.environment["AGENT_OFFICE_ROOT"], !envRoot.isEmpty {
            root = (envRoot as NSString).expandingTildeInPath
        } else {
            root = (("~/dev/personal/agent-office") as NSString).expandingTildeInPath
        }
        let logsDir = (("~/Library/Logs/AgentOffice") as NSString).expandingTildeInPath
        try? FileManager.default.createDirectory(atPath: logsDir, withIntermediateDirectories: true)
        logURL = URL(fileURLWithPath: logsDir).appendingPathComponent("server.log")
    }

    var baseURL: URL { URL(string: "http://localhost:\(Self.port)")! }

    /// 서버가 응답하는지 한 번 확인한다.
    func isServerUp(completion: @escaping (Bool) -> Void) {
        let url = baseURL.appendingPathComponent("api/events").appending(queryItems: [URLQueryItem(name: "n", value: "1")])
        var request = URLRequest(url: url)
        request.timeoutInterval = 2
        let task = URLSession.shared.dataTask(with: request) { _, response, error in
            let ok = error == nil && (response as? HTTPURLResponse)?.statusCode == 200
            DispatchQueue.main.async { completion(ok) }
        }
        task.resume()
    }

    private func resolveNodePath() -> String {
        let candidates = ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
        for candidate in candidates where FileManager.default.isExecutableFile(atPath: candidate) {
            return candidate
        }
        return "node"
    }

    /// 서버가 안 떠 있으면 node 프로세스로 띄운다. 이미 떠 있으면 아무것도 하지 않는다.
    func ensureStarted(completion: @escaping (Bool) -> Void) {
        isServerUp { [weak self] up in
            guard let self else { return }
            if up {
                completion(true)
                return
            }
            self.start()
            // 막 띄운 서버가 응답할 때까지 잠깐 기다렸다가 콜백한다.
            self.waitUntilUp(attempts: 10, completion: completion)
        }
    }

    private func waitUntilUp(attempts: Int, completion: @escaping (Bool) -> Void) {
        guard attempts > 0 else { completion(false); return }
        isServerUp { up in
            if up {
                completion(true)
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                    self.waitUntilUp(attempts: attempts - 1, completion: completion)
                }
            }
        }
    }

    private func start() {
        let nodePath = resolveNodePath()
        let process = Process()
        if nodePath == "node" {
            process.executableURL = URL(fileURLWithPath: "/usr/bin/env")
            process.arguments = ["node", "server/index.js"]
            var env = ProcessInfo.processInfo.environment
            let path = env["PATH"] ?? ""
            env["PATH"] = "/opt/homebrew/bin:" + path
            process.environment = env
        } else {
            process.executableURL = URL(fileURLWithPath: nodePath)
            process.arguments = ["server/index.js"]
        }
        process.currentDirectoryURL = URL(fileURLWithPath: root)

        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        if let handle = FileHandle(forWritingAtPath: logURL.path) {
            handle.seekToEndOfFile()
            process.standardOutput = handle
            process.standardError = handle
        }

        do {
            try process.run()
            self.process = process
            self.ownsProcess = true
        } catch {
            NSLog("AgentOffice: node 서버 시작 실패: \(error)")
        }
    }

    /// 앱이 띄운 서버만 끈다.
    func stopIfOwned() {
        guard ownsProcess, let process, process.isRunning else { return }
        process.terminate()
        process.waitUntilExit()
        self.process = nil
        ownsProcess = false
    }

    /// 서버 재시작: 앱이 띄운 서버면 끄고 다시 띄운다. 외부 서버면 그냥 둔다.
    func restart(completion: @escaping (Bool) -> Void) {
        if ownsProcess {
            stopIfOwned()
            start()
            waitUntilUp(attempts: 10, completion: completion)
        } else {
            ensureStarted(completion: completion)
        }
    }
}

private extension URL {
    func appending(queryItems: [URLQueryItem]) -> URL {
        var components = URLComponents(url: self, resolvingAgainstBaseURL: false)!
        components.queryItems = queryItems
        return components.url ?? self
    }
}
