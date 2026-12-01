// UGO.app: installs Ugo on first launch, then starts it and opens the browser.
// Ugo writes its state next to its code (.venv, .ugo), so the code is copied out of the
// read-only bundle into Application Support and runs from there.
import AppKit

let bundleVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0"
let resources = Bundle.main.resourceURL!
let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("UGO")
let appDir = support.appendingPathComponent("app")
let marker = support.appendingPathComponent("installed-version")
let logURL = support.appendingPathComponent("install.log")
let home = FileManager.default.homeDirectoryForCurrentUser.path
// The folder the agent works in: its own, never the whole home folder.
let workspace = "\(home)/UGO"
// A Finder-launched app gets a bare PATH; Ugo needs the user's agent CLIs (nvm, bun, Homebrew…),
// so it asks the user's own shell for its PATH and keeps the usual places as a fallback.
let searchPath = (loginPath() + ["\(home)/.local/bin", "/opt/homebrew/bin", "/usr/local/bin",
                                 "/usr/bin", "/bin", "/usr/sbin", "/sbin"]).joined(separator: ":")

func loginPath() -> [String] {
    let shell = Process()
    shell.executableURL = URL(fileURLWithPath: ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh")
    shell.arguments = ["-ilc", "printf '\\n__UGO_PATH__%s' \"$PATH\""]
    let pipe = Pipe()
    shell.standardOutput = pipe
    shell.standardError = FileHandle.nullDevice
    shell.standardInput = FileHandle.nullDevice
    guard (try? shell.run()) != nil else { return [] }
    // A shell that hangs on its startup files must not block the app.
    let deadline = Date().addingTimeInterval(5)
    while shell.isRunning && Date() < deadline { Thread.sleep(forTimeInterval: 0.05) }
    if shell.isRunning { shell.terminate(); return [] }
    let output = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
    guard let line = output.components(separatedBy: "__UGO_PATH__").last else { return [] }
    return line.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ":").map(String.init)
}

final class Controller: NSObject, NSApplicationDelegate {
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 460, height: 190),
                          styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
    let title = NSTextField(labelWithString: "Sto preparando UGO…")
    let detail = NSTextField(labelWithString: "")
    let bar = NSProgressIndicator()
    let button = NSButton(title: "Apri UGO", target: nil, action: nil)

    func applicationDidFinishLaunching(_ note: Notification) {
        buildWindow()
        try? FileManager.default.createDirectory(at: support, withIntermediateDirectories: true)
        if !hasAgent() {
            let alert = NSAlert()
            alert.messageText = "UGO usa la tua AI"
            alert.informativeText = "Non trovo Codex, Claude Code o Copilot su questo Mac. Installane uno e fai l'accesso, poi riapri UGO. Puoi comunque continuare l'installazione."
            alert.addButton(withTitle: "Continua")
            alert.addButton(withTitle: "Esci")
            if alert.runModal() == .alertSecondButtonReturn { NSApp.terminate(nil); return }
        }
        let installed = (try? String(contentsOf: marker, encoding: .utf8)) ?? ""
        if installed == bundleVersion { start() } else { install() }
    }

    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
        window.makeKeyAndOrderFront(nil)
        return true
    }

    // Quitting the app stops the server and its audio models.
    func applicationWillTerminate(_ note: Notification) { stopServer() }

    /// Stops a server (and its audio workers) started from this installation, if one runs.
    func stopServer() {
        let kill = Process()
        kill.executableURL = URL(fileURLWithPath: "/usr/bin/pkill")
        kill.arguments = ["-f", "\(appDir.path)/.venv/bin/python -m ugo"]
        guard (try? kill.run()) != nil else { return }
        kill.waitUntilExit()
        // The server needs a few seconds to stop its audio workers; the port must be free before a restart.
        for _ in 0..<50 {
            let check = Process()
            check.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep")
            check.arguments = ["-f", "\(appDir.path)/.venv/bin/python -m ugo"]
            check.standardOutput = FileHandle.nullDevice
            guard (try? check.run()) != nil else { return }
            check.waitUntilExit()
            if check.terminationStatus != 0 { return }
            Thread.sleep(forTimeInterval: 0.2)
        }
    }

    func buildWindow() {
        window.title = "UGO"
        title.font = .systemFont(ofSize: 17, weight: .semibold)
        detail.textColor = .secondaryLabelColor
        detail.lineBreakMode = .byTruncatingTail
        bar.style = .bar
        bar.isIndeterminate = true
        button.target = self
        button.action = #selector(openBrowser)
        button.bezelStyle = .rounded
        button.isHidden = true
        let stack = NSStackView(views: [title, detail, bar, button])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.edgeInsets = NSEdgeInsets(top: 24, left: 24, bottom: 24, right: 24)
        stack.translatesAutoresizingMaskIntoConstraints = false
        window.contentView = NSView()
        window.contentView!.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: window.contentView!.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: window.contentView!.trailingAnchor),
            stack.topAnchor.constraint(equalTo: window.contentView!.topAnchor),
            bar.widthAnchor.constraint(equalTo: stack.widthAnchor, constant: -48),
            detail.widthAnchor.constraint(equalTo: bar.widthAnchor),
        ])
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func hasAgent() -> Bool {
        ["codex", "claude", "copilot"].contains { name in
            searchPath.split(separator: ":").contains {
                FileManager.default.isExecutableFile(atPath: "\($0)/\(name)")
            }
        }
    }

    func show(_ heading: String, _ line: String = "") {
        DispatchQueue.main.async {
            self.title.stringValue = heading
            self.detail.stringValue = line
        }
    }

    /// Runs one step, appending its output to the log and showing its latest line.
    func run(_ tool: String, _ args: [String], cwd: URL, extra: [String: String] = [:]) throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: tool)
        process.arguments = args
        process.currentDirectoryURL = cwd
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = searchPath
        env["PYTHONUNBUFFERED"] = "1"
        env["UV_PYTHON_PREFERENCE"] = "only-managed"
        // Compiled at install, so the first start does not outlast launch.py's wait.
        env["UV_COMPILE_BYTECODE"] = "1"
        env.merge(extra) { _, new in new }
        process.environment = env
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = pipe
        if !FileManager.default.fileExists(atPath: logURL.path) {
            FileManager.default.createFile(atPath: logURL.path, contents: nil)
        }
        let log = try FileHandle(forWritingTo: logURL)
        defer { try? log.close() }
        log.seekToEndOfFile()
        pipe.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            guard !data.isEmpty else { return }
            log.write(data)
            let text = String(decoding: data, as: UTF8.self)
            let last = text.split(whereSeparator: { $0 == "\n" || $0 == "\r" })
                .last.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
            if !last.isEmpty { DispatchQueue.main.async { self.detail.stringValue = last } }
        }
        try process.run()
        process.waitUntilExit()
        pipe.fileHandleForReading.readabilityHandler = nil
        if process.terminationStatus != 0 {
            throw NSError(domain: "UGO", code: Int(process.terminationStatus),
                          userInfo: [NSLocalizedDescriptionKey: "\(URL(fileURLWithPath: tool).lastPathComponent) \(args.joined(separator: " "))"])
        }
    }

    func install() {
        bar.startAnimation(nil)
        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        DispatchQueue.global().async {
            do {
                let uv = resources.appendingPathComponent("bin/uv").path
                let python = appDir.appendingPathComponent(".venv/bin/python").path
                self.show("Copio UGO sul tuo Mac…")
                self.stopServer()
                try FileManager.default.createDirectory(at: appDir, withIntermediateDirectories: true)
                // Code is replaced on every update; .venv and .ugo (voices, chats, settings) stay.
                try self.run("/usr/bin/rsync", ["-a", "--delete", "--exclude", ".venv", "--exclude", ".ugo",
                                                 resources.appendingPathComponent("app").path + "/", appDir.path + "/"],
                             cwd: support)
                self.show("Scarico Python e le librerie…", "Qualche minuto, serve la connessione.")
                try self.online { try self.run(uv, ["sync", "--locked", "--no-dev"], cwd: appDir) }
                self.show("Scarico la voce e l'ascolto di UGO…", "Alcuni GB, solo la prima volta.")
                try self.online { try self.run(python, ["-m", "scripts.models"], cwd: appDir) }
                self.show("Preparo le voci…")
                try self.run(python, ["-m", "scripts.install_voices"], cwd: appDir)
                try bundleVersion.write(to: marker, atomically: true, encoding: .utf8)
                DispatchQueue.main.async { self.start() }
            } catch {
                DispatchQueue.main.async { self.fail(error) }
            }
        }
    }

    func start() {
        bar.isHidden = false
        bar.startAnimation(nil)
        show("Avvio UGO…")
        DispatchQueue.global().async {
            do {
                let python = appDir.appendingPathComponent(".venv/bin/python").path
                try FileManager.default.createDirectory(atPath: workspace, withIntermediateDirectories: true)
                try self.run(python, ["scripts/launch.py"], cwd: appDir, extra: ["UGO_WORKSPACE": workspace])
                DispatchQueue.main.async {
                    self.bar.stopAnimation(nil)
                    self.bar.isHidden = true
                    self.title.stringValue = "UGO è aperto nel browser"
                    self.detail.stringValue = "Lascia aperta questa app finché lo usi. Chiudendola, UGO si ferma."
                    self.button.isHidden = false
                }
            } catch {
                DispatchQueue.main.async { self.fail(error) }
            }
        }
    }

    /// A download step: when it fails, say the likely reason in plain words.
    func online(_ step: () throws -> Void) throws {
        do { try step() } catch {
            throw NSError(domain: "UGO", code: 1, userInfo: [NSLocalizedDescriptionKey:
                "download non riuscito. Controlla la connessione a internet e riapri UGO: riprende da dove si era fermato."])
        }
    }

    func fail(_ error: Error) {
        bar.stopAnimation(nil)
        let alert = NSAlert()
        alert.messageText = "UGO non è riuscito a partire"
        alert.informativeText = "Passaggio fallito: \(error.localizedDescription)\nDettagli in \(logURL.path) e in \(appDir.path)/.ugo/server.log"
        alert.addButton(withTitle: "Esci")
        alert.runModal()
        NSApp.terminate(nil)
    }

    @objc func openBrowser() {
        NSWorkspace.shared.open(URL(string: "http://127.0.0.1:8792")!)
    }
}

let app = NSApplication.shared
let controller = Controller()
app.delegate = controller
app.setActivationPolicy(.regular)
app.run()
