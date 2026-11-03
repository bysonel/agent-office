import AppKit
import WebKit
import UserNotifications

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, UNUserNotificationCenterDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private let server = ServerProcess()
    private var poller: StatusPoller?
    private var statusItem: NSStatusItem!
    private var alwaysOnTopItems: [NSMenuItem] = []

    private let alwaysOnTopDefaultsKey = "AgentOfficeAlwaysOnTop"

    func applicationDidFinishLaunching(_ notification: Notification) {
        UNUserNotificationCenter.current().delegate = self

        buildWindow()
        buildStatusItem()

        server.ensureStarted { [weak self] _ in
            self?.loadWebViewWithRetry(attempts: 10)
        }

        let poller = StatusPoller(baseURL: server.baseURL)
        poller.onUpdate = { [weak self] status in
            self?.updateStatusItem(status: status)
        }
        poller.start()
        self.poller = poller

        applyAlwaysOnTopFromDefaults()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }

    func applicationWillTerminate(_ notification: Notification) {
        poller?.stop()
        server.stopIfOwned()
    }

    // MARK: - Window

    private func buildWindow() {
        let minSize = NSSize(width: 720, height: 480)
        let defaultSize = NSSize(width: 1120, height: 760)
        let rect = NSRect(origin: .zero, size: defaultSize)

        let window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "Agent Office"
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.minSize = minSize
        window.backgroundColor = NSColor(calibratedRed: CGFloat(0x20) / 255.0, green: CGFloat(0x24) / 255.0, blue: CGFloat(0x2b) / 255.0, alpha: 1)
        window.setFrameAutosaveName("main")
        window.delegate = self
        window.isReleasedWhenClosed = false

        let config = WKWebViewConfiguration()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")

        let webView = WKWebView(frame: rect, configuration: config)
        webView.uiDelegate = self
        window.contentView = webView

        self.window = window
        self.webView = webView

        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func loadWebViewWithRetry(attempts: Int) {
        guard attempts > 0 else { return }
        server.isServerUp { [weak self] up in
            guard let self else { return }
            if up {
                let url = URL(string: "http://localhost:\(ServerProcess.port)/?app=1")!
                self.webView.load(URLRequest(url: url))
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                    self.loadWebViewWithRetry(attempts: attempts - 1)
                }
            }
        }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        sender.orderOut(nil)
        return false
    }

    @objc func showWindow() {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc func reloadPage() {
        webView.reload()
    }

    @objc func restartServer() {
        server.restart { [weak self] _ in
            self?.loadWebViewWithRetry(attempts: 10)
        }
    }

    @objc func toggleAlwaysOnTop() {
        let newValue = window.level != .floating
        window.level = newValue ? .floating : .normal
        UserDefaults.standard.set(newValue, forKey: alwaysOnTopDefaultsKey)
        updateAlwaysOnTopCheckmarks(on: newValue)
    }

    private func applyAlwaysOnTopFromDefaults() {
        let on = UserDefaults.standard.bool(forKey: alwaysOnTopDefaultsKey)
        window.level = on ? .floating : .normal
        updateAlwaysOnTopCheckmarks(on: on)
    }

    private func updateAlwaysOnTopCheckmarks(on: Bool) {
        for item in alwaysOnTopItems { item.state = on ? .on : .off }
    }

    @objc func quitApp() {
        NSApp.terminate(nil)
    }

    // MARK: - Menus

    private func buildMenu() -> NSMenu {
        let menu = NSMenu()

        let open = NSMenuItem(title: "열기", action: #selector(showWindow), keyEquivalent: "")
        open.target = self
        menu.addItem(open)

        let reload = NSMenuItem(title: "새로고침", action: #selector(reloadPage), keyEquivalent: "r")
        reload.keyEquivalentModifierMask = [.command]
        reload.target = self
        menu.addItem(reload)

        let alwaysOnTop = NSMenuItem(title: "항상 위", action: #selector(toggleAlwaysOnTop), keyEquivalent: "t")
        alwaysOnTop.keyEquivalentModifierMask = [.command]
        alwaysOnTop.target = self
        alwaysOnTopItems.append(alwaysOnTop)
        menu.addItem(alwaysOnTop)

        let restart = NSMenuItem(title: "서버 재시작", action: #selector(restartServer), keyEquivalent: "")
        restart.target = self
        menu.addItem(restart)

        menu.addItem(NSMenuItem.separator())

        let quit = NSMenuItem(title: "종료", action: #selector(quitApp), keyEquivalent: "q")
        quit.keyEquivalentModifierMask = [.command]
        quit.target = self
        menu.addItem(quit)

        return menu
    }

    private func buildAppMenu() {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenuItem.submenu = appMenu

        for item in buildMenu().items {
            let copy = item.copyForAppMenu()
            if item.action == #selector(toggleAlwaysOnTop) {
                alwaysOnTopItems.append(copy)
            }
            appMenu.addItem(copy)
        }

        NSApp.mainMenu = mainMenu
    }

    private func buildStatusItem() {
        buildAppMenu()

        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let button = item.button {
            button.image = NSImage(systemSymbolName: "building.2", accessibilityDescription: "Agent Office")
            button.imagePosition = .imageLeading
        }
        item.menu = buildMenu()
        statusItem = item
    }

    private func updateStatusItem(status: StatusPoller.Status) {
        guard let button = statusItem.button else { return }
        button.title = status.pendingCount >= 1 ? " 결재 \(status.pendingCount)" : ""
        statusItem.menu?.items.first?.toolTip = status.tooltip
        button.toolTip = status.tooltip
    }

    // MARK: - UNUserNotificationCenterDelegate

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        showWindow()
        completionHandler()
    }
}

private extension NSMenuItem {
    func copyForAppMenu() -> NSMenuItem {
        // separator 는 그대로 복제, 나머지는 action/target 유지한 채 복제한다.
        if self.isSeparatorItem { return NSMenuItem.separator() }
        let copy = NSMenuItem(title: title, action: action, keyEquivalent: keyEquivalent)
        copy.keyEquivalentModifierMask = keyEquivalentModifierMask
        copy.target = target
        copy.state = state
        return copy
    }
}
