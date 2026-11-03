import Foundation
import UserNotifications

/// 서버를 10초 간격으로 폴링해서 결재 대기 수와 마지막 이벤트 상태를 알려준다.
final class StatusPoller {
    struct Status {
        var pendingCount: Int
        var tooltip: String
    }

    private let baseURL: URL
    private var timer: Timer?
    private var lastPendingCount = 0
    private var firstPoll = true

    var onUpdate: ((Status) -> Void)?

    init(baseURL: URL) {
        self.baseURL = baseURL
    }

    func start() {
        requestNotificationPermission()
        poll()
        timer = Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in
            self?.poll()
        }
    }

    func stop() {
        timer?.invalidate()
        timer = nil
    }

    private func requestNotificationPermission() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    private func poll() {
        fetchApprovals { [weak self] pendingCount, titles in
            guard let self else { return }
            self.fetchLastEvent { event in
                let tooltip = Self.tooltip(forEvent: event, pendingCount: pendingCount)
                self.onUpdate?(Status(pendingCount: pendingCount, tooltip: tooltip))

                if !self.firstPoll && pendingCount > self.lastPendingCount {
                    self.notifyNewApprovals(titles: titles)
                }
                self.lastPendingCount = pendingCount
                self.firstPoll = false
            }
        }
    }

    private static func tooltip(forEvent event: String?, pendingCount: Int) -> String {
        switch event {
        case "Stop": return "결재 대기"
        case "PreToolUse", "PostToolUse": return "작업중"
        case "UserPromptSubmit": return "생각중"
        default: return "대기"
        }
    }

    private func fetchApprovals(completion: @escaping (Int, [String]) -> Void) {
        let url = baseURL.appendingPathComponent("api/approvals")
        URLSession.shared.dataTask(with: url) { data, _, error in
            guard error == nil, let data, let json = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
                DispatchQueue.main.async { completion(0, []) }
                return
            }
            let pending = json.filter { ($0["status"] as? String) == "pending" }
            let titles = pending.compactMap { $0["title"] as? String }
            DispatchQueue.main.async { completion(pending.count, titles) }
        }.resume()
    }

    private func fetchLastEvent(completion: @escaping (String?) -> Void) {
        var components = URLComponents(url: baseURL.appendingPathComponent("api/events"), resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "n", value: "1")]
        guard let url = components.url else { completion(nil); return }
        URLSession.shared.dataTask(with: url) { data, _, error in
            guard error == nil, let data,
                  let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]],
                  let last = array.last,
                  let event = last["event"] as? String else {
                DispatchQueue.main.async { completion(nil) }
                return
            }
            DispatchQueue.main.async { completion(event) }
        }.resume()
    }

    private func notifyNewApprovals(titles: [String]) {
        let title = titles.last ?? "새 결재"
        let content = UNMutableNotificationContent()
        content.title = "결재 요청: \(title)"
        content.sound = .default
        let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request)
    }
}
