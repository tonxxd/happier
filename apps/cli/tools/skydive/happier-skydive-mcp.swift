import AppKit
import ApplicationServices
import Foundation
import SQLite3

private let skydiveBundleIdentifier = "com.openai.sky.dive"
private let skydiveTeamIdentifier = "2DC432GLL2"
private let maxPromptCharacters = 1_200
private let maxWaitSeconds = 45.0
private let taskStoreRoot = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Application Support/com.openai.sky.dive/Tasks", isDirectory: true)

private struct RPCRequest: Decodable {
    let jsonrpc: String?
    let id: AnyJSON?
    let method: String
    let params: AnyJSON?
}

private enum AnyJSON: Codable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case object([String: AnyJSON])
    case array([AnyJSON])
    case null

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() { self = .null }
        else if let value = try? container.decode(Bool.self) { self = .bool(value) }
        else if let value = try? container.decode(Double.self) { self = .number(value) }
        else if let value = try? container.decode(String.self) { self = .string(value) }
        else if let value = try? container.decode([String: AnyJSON].self) { self = .object(value) }
        else if let value = try? container.decode([AnyJSON].self) { self = .array(value) }
        else { throw DecodingError.dataCorruptedError(in: container, debugDescription: "Unsupported JSON value") }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .null: try container.encodeNil()
        }
    }

    var stringValue: String? {
        if case .string(let value) = self { return value }
        return nil
    }

    var objectValue: [String: AnyJSON]? {
        if case .object(let value) = self { return value }
        return nil
    }

    var doubleValue: Double? {
        if case .number(let value) = self { return value }
        return nil
    }
}

private struct SkydiveTaskRecord: Decodable {
    let id: Int
    let state: String
    let request: String?
    let title: String?
    let reason: String?
    let source: String?
    let created: Double?
    let changed: Double?
}

private func jsonData(_ object: Any) -> Data {
    (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data("{}".utf8)
}

private func writeLine(_ object: Any) {
    var data = jsonData(object)
    data.append(0x0a)
    FileHandle.standardOutput.write(data)
}

private func rpcResult(id: Any?, result: Any) {
    writeLine(["jsonrpc": "2.0", "id": id ?? NSNull(), "result": result])
}

private func rpcError(id: Any?, code: Int, message: String) {
    writeLine(["jsonrpc": "2.0", "id": id ?? NSNull(), "error": ["code": code, "message": message]])
}

private func toolTextResult(_ text: String, isError: Bool = false) -> [String: Any] {
    [
        "content": [["type": "text", "text": text]],
        "isError": isError,
    ]
}

private func pause(_ seconds: Double) {
    RunLoop.current.run(until: Date().addingTimeInterval(seconds))
}

private func until(_ seconds: Double, _ check: () -> Bool) -> Bool {
    let deadline = ProcessInfo.processInfo.systemUptime + seconds
    while !check() {
        if ProcessInfo.processInfo.systemUptime >= deadline { return false }
        pause(0.05)
    }
    return true
}

private func axValue(_ element: AXUIElement, _ key: String) -> Any? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &value) == .success else { return nil }
    return value
}

private func axString(_ element: AXUIElement, _ key: String) -> String {
    (axValue(element, key) as? String) ?? ""
}

private func axChildren(_ element: AXUIElement, _ key: String = "AXChildren") -> [AXUIElement] {
    (axValue(element, key) as? [AXUIElement]) ?? []
}

private func findAX(_ root: AXUIElement, maxDepth: Int = 12, _ predicate: (AXUIElement) -> Bool) -> AXUIElement? {
    var stack: [(AXUIElement, Int)] = [(root, 0)]
    while let (element, depth) = stack.popLast() {
        if predicate(element) { return element }
        guard depth < maxDepth else { continue }
        for child in axChildren(element).reversed() {
            stack.append((child, depth + 1))
        }
    }
    return nil
}

private func trustedSkydiveApplication() -> NSRunningApplication? {
    let candidates = NSRunningApplication.runningApplications(withBundleIdentifier: skydiveBundleIdentifier)
    guard candidates.count == 1, let app = candidates.first, let url = app.bundleURL else { return nil }
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/bin/codesign")
    process.arguments = ["-dvvv", url.path]
    let pipe = Pipe()
    process.standardError = pipe
    process.standardOutput = pipe
    do {
        try process.run()
        process.waitUntilExit()
    } catch {
        return nil
    }
    guard process.terminationStatus == 0 else { return nil }
    let output = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
    guard output.contains("Identifier=\(skydiveBundleIdentifier)"),
          output.contains("TeamIdentifier=\(skydiveTeamIdentifier)") else { return nil }
    return app
}

private func launchSkydiveIfNeeded() -> NSRunningApplication? {
    if let app = trustedSkydiveApplication() { return app }
    let candidates = [
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".codex/skydive/Skydive.app"),
        URL(fileURLWithPath: "/Applications/ChatGPT.app/Contents/Resources/Skydive.app"),
    ]
    guard let appURL = candidates.first(where: { FileManager.default.fileExists(atPath: $0.path) }) else {
        return nil
    }
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.activates = false
    let semaphore = DispatchSemaphore(value: 0)
    var launched: NSRunningApplication?
    NSWorkspace.shared.openApplication(at: appURL, configuration: configuration) { app, _ in
        launched = app
        semaphore.signal()
    }
    _ = semaphore.wait(timeout: .now() + 10)
    if let launched { return launched }
    return trustedSkydiveApplication()
}

private func applicationElement(_ app: NSRunningApplication) -> AXUIElement {
    let element = AXUIElementCreateApplication(app.processIdentifier)
    AXUIElementSetMessagingTimeout(element, 2.0)
    return element
}

private func launcherWindow(_ appElement: AXUIElement) -> AXUIElement? {
    let windows = axChildren(appElement, "AXWindows")
    return windows.first { axString($0, "AXTitle") == "Skydive Launcher" }
        ?? windows.first { findAX($0) { axString($0, "AXRole") == "AXTextArea" && axString($0, "AXDescription") == "Instructions" } != nil }
}

private func instructionsField(_ appElement: AXUIElement) -> AXUIElement? {
    guard let window = launcherWindow(appElement) else { return nil }
    return findAX(window) { axString($0, "AXRole") == "AXTextArea" && axString($0, "AXDescription") == "Instructions" }
}

private func menuItem(_ appElement: AXUIElement, title: String) -> AXUIElement? {
    guard let menuBar = axValue(appElement, "AXMenuBar") as! AXUIElement? else { return nil }
    let topItems = axChildren(menuBar)
    guard let sessionMenu = topItems.first(where: { axString($0, "AXTitle") == "Session" }) else { return nil }
    return findAX(sessionMenu) { axString($0, "AXRole") == "AXMenuItem" && axString($0, "AXTitle") == title }
}

private func isWorking(_ appElement: AXUIElement) -> Bool? {
    guard let stop = menuItem(appElement, title: "Stop Skydive") else { return nil }
    return (axValue(stop, "AXEnabled") as? Bool) ?? false
}

private func isVoiceOn(_ appElement: AXUIElement) -> Bool {
    menuItem(appElement, title: "Stop Voice") != nil
}

private func silence(_ appElement: AXUIElement) -> Bool {
    var quietSince: TimeInterval?
    return until(12) {
        let now = ProcessInfo.processInfo.systemUptime
        if let stop = menuItem(appElement, title: "Stop Voice") {
            _ = AXUIElementPerformAction(stop, "AXPress" as CFString)
            quietSince = nil
            pause(0.2)
            return false
        }
        guard menuItem(appElement, title: "Start Voice") != nil else {
            quietSince = nil
            return false
        }
        if quietSince == nil { quietSince = now }
        return now - (quietSince ?? now) > 2
    }
}

private func showComposer(_ appElement: AXUIElement) -> Bool {
    if instructionsField(appElement) != nil { return true }
    guard until(3, { menuItem(appElement, title: "Show Composer") != nil || instructionsField(appElement) != nil }) else { return false }
    if instructionsField(appElement) == nil, let show = menuItem(appElement, title: "Show Composer") {
        _ = AXUIElementPerformAction(show, "AXPress" as CFString)
    }
    return until(4, { instructionsField(appElement) != nil })
}

private func openComposerByVoice(_ appElement: AXUIElement) -> Bool {
    for _ in 0..<3 {
        guard let field = instructionsField(appElement), axString(field, "AXValue").isEmpty else { return false }
        if let hide = menuItem(appElement, title: "Hide Composer") {
            _ = AXUIElementPerformAction(hide, "AXPress" as CFString)
        }
        if until(1.5, { instructionsField(appElement) == nil }) { break }
    }
    guard instructionsField(appElement) == nil,
          until(3, { menuItem(appElement, title: "Start Voice") != nil }),
          let start = menuItem(appElement, title: "Start Voice") else { return false }
    _ = AXUIElementPerformAction(start, "AXPress" as CFString)
    let connected = until(15, { isVoiceOn(appElement) })
    guard silence(appElement), connected else { return false }
    _ = until(8) { instructionsField(appElement) != nil && isWorking(appElement) == false }
    return instructionsField(appElement) != nil
}

private func focusField(_ appElement: AXUIElement, _ field: AXUIElement, app: NSRunningApplication) -> Bool {
    func isFocused() -> Bool { (axValue(field, "AXFocused") as? Bool) == true }
    if isFocused() { return true }
    _ = AXUIElementSetAttributeValue(field, "AXFocused" as CFString, kCFBooleanTrue)
    if until(0.4, isFocused) { return true }
    _ = app.activate(options: [])
    for _ in 0..<2 {
        if let window = launcherWindow(appElement) {
            _ = AXUIElementPerformAction(window, "AXRaise" as CFString)
        }
        _ = AXUIElementSetAttributeValue(field, "AXFocused" as CFString, kCFBooleanTrue)
        if until(0.5, isFocused) { return true }
    }
    return false
}

private func typeUnicode(_ text: String, into pid: pid_t) {
    var chunk = ""
    for character in text {
        if chunk.utf16.count + String(character).utf16.count > 20 {
            postUnicodeChunk(chunk, pid: pid)
            chunk = ""
        }
        chunk.append(character)
    }
    if !chunk.isEmpty { postUnicodeChunk(chunk, pid: pid) }
}

private func postUnicodeChunk(_ chunk: String, pid: pid_t) {
    let units = Array(chunk.utf16)
    for keyDown in [true, false] {
        guard let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: keyDown) else { return }
        event.flags = []
        if keyDown && !units.isEmpty {
            event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
        }
        event.postToPid(pid)
    }
    pause(0.02)
}

private func postKey(_ keyCode: CGKeyCode, pid: pid_t) {
    for keyDown in [true, false] {
        guard let event = CGEvent(keyboardEventSource: nil, virtualKey: keyCode, keyDown: keyDown) else { return }
        event.flags = []
        event.postToPid(pid)
    }
}

private func tasksDirectory() -> URL {
    if let override = ProcessInfo.processInfo.environment["HAPPIER_SKYDIVE_TASKS_DIR"], !override.isEmpty {
        return URL(fileURLWithPath: override, isDirectory: true)
    }
    return taskStoreRoot
}

private func readTasks() -> [SkydiveTaskRecord] {
    let directory = tasksDirectory()
    guard let profiles = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) else {
        return []
    }
    var records: [SkydiveTaskRecord] = []
    for profile in profiles {
        let databaseURL = profile.appendingPathComponent("primary.sqlite3")
        guard FileManager.default.fileExists(atPath: databaseURL.path) else { continue }
        var db: OpaquePointer?
        guard sqlite3_open_v2(databaseURL.path, &db, SQLITE_OPEN_READONLY | SQLITE_OPEN_NOMUTEX, nil) == SQLITE_OK else { continue }
        defer { sqlite3_close(db) }
        sqlite3_busy_timeout(db, 500)
        let query = "SELECT record FROM tasks ORDER BY id DESC LIMIT 200;"
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, query, -1, &statement, nil) == SQLITE_OK else { continue }
        defer { sqlite3_finalize(statement) }
        while sqlite3_step(statement) == SQLITE_ROW {
            guard let bytes = sqlite3_column_blob(statement, 0) else { continue }
            let count = Int(sqlite3_column_bytes(statement, 0))
            let data = Data(bytes: bytes, count: count)
            if let record = try? JSONDecoder().decode(SkydiveTaskRecord.self, from: data) {
                records.append(record)
            }
        }
    }
    return records
}

private func taskStateSummary() -> String {
    let records = readTasks().prefix(12)
    guard !records.isEmpty else { return "No Skydive task records found." }
    let summaries = records.map { record -> [String: Any] in
        [
            "id": record.id,
            "state": record.state,
            "title": record.title ?? "",
            "reason": record.reason ?? "",
            "request": String((record.request ?? "").prefix(240)),
        ]
    }
    return String(decoding: jsonData(["tasks": summaries]), as: UTF8.self)
}

private func parsedAnswer(from title: String, marker: String) -> [String: Any]? {
    let suffix = " " + marker
    guard !title.isEmpty, title.utf8.count <= 32_768, title.hasSuffix(suffix) else { return nil }
    let prefix = String(title.dropLast(suffix.count))
    guard let space = prefix.firstIndex(of: " ") else { return nil }
    let kind = String(prefix[..<space])
    let body = String(prefix[prefix.index(after: space)...])
    guard !body.isEmpty, body == body.trimmingCharacters(in: .whitespacesAndNewlines),
          !body.contains(marker), !body.hasSuffix("..."), !body.hasSuffix("…")
    else { return nil }
    if kind == "OK" {
        guard !["<answer>", "<reason>", "<question>"].contains(body) else { return nil }
        return ["ok": true, "answer": body]
    }
    if kind == "NO" {
        guard !["<answer>", "<reason>", "<question>"].contains(body) else { return nil }
        return ["ok": false, "reason": body]
    }
    if kind == "ASK" {
        guard !["<answer>", "<reason>", "<question>"].contains(body) else { return nil }
        return ["ok": false, "question": body]
    }
    return nil
}

private func waitForSubmission(_ marker: String, timeout: Double) -> [String: Any] {
    let deadline = ProcessInfo.processInfo.systemUptime + max(0.1, timeout)
    var lastRecord: SkydiveTaskRecord?
    while ProcessInfo.processInfo.systemUptime < deadline {
        if let record = readTasks().first(where: { ($0.request ?? "").contains(marker) }) {
            lastRecord = record
            let isTerminal = record.state == "done"
                || record.state == "failed"
                || record.state == "cancelled"
                || record.state == "canceled"
                || record.reason == "success"
                || (record.reason ?? "").isEmpty == false
            if isTerminal {
                var result: [String: Any] = [
                    "submitted": true,
                    "state": record.state,
                    "id": record.id,
                    "title": record.title ?? "",
                    "reason": record.reason ?? "",
                ]
                if record.state == "done" {
                    result["done"] = true
                    if let answer = parsedAnswer(from: record.title ?? "", marker: marker) {
                        result["answer"] = answer["answer"] ?? ""
                        if answer["ok"] as? Bool == false {
                            result["failed"] = true
                            if let reason = answer["reason"] { result["failure_reason"] = reason }
                            if let question = answer["question"] { result["question"] = question }
                        }
                    }
                }
                return result
            }
            // Keep waiting inside the caller's budget for the terminal state.
        }
        pause(0.25)
    }
    if let record = lastRecord {
        return [
            "submitted": true,
            "state": record.state,
            "id": record.id,
            "title": record.title ?? "",
            "reason": record.reason ?? "",
            "timed_out": true,
        ]
    }
    return ["submitted": false, "state": "unobserved"]
}

private func statusPayload() -> [String: Any] {
    guard AXIsProcessTrusted() else {
        return ["state": "accessibility_required", "ready": false, "detail": "Allow the terminal app running Happier to use Accessibility."]
    }
    guard let app = trustedSkydiveApplication(), let appElement = Optional(applicationElement(app)) else {
        return ["state": "not_running", "ready": false, "detail": "Skydive is not running."]
    }
    let field = instructionsField(appElement)
    let busy = isWorking(appElement)
    let voice = isVoiceOn(appElement)
    let draft = field.map { !axString($0, "AXValue").isEmpty } ?? false
    let composerHidden = field == nil
    let canShowComposer = menuItem(appElement, title: "Show Composer") != nil
    return [
        "state": busy == true ? "working" : (draft ? "draft" : (composerHidden && canShowComposer ? "idle" : (field == nil ? "launcher_unavailable" : "idle"))),
        "ready": busy == false && !draft && (field != nil || canShowComposer),
        "composerHidden": composerHidden,
        "working": busy ?? false,
        "readable": busy != nil,
        "voice": voice,
        "draft": draft,
        "bundleIdentifier": app.bundleIdentifier ?? skydiveBundleIdentifier,
    ]
}

private func submitTask(prompt: String, appName: String?, waitSeconds: Double) throws -> [String: Any] {
    guard AXIsProcessTrusted() else {
        throw NSError(domain: "happier-skydive", code: 1, userInfo: [NSLocalizedDescriptionKey: "accessibility_required"])
    }
    guard !prompt.isEmpty, prompt.rangeOfCharacter(from: .newlines.union(.controlCharacters)) == nil else {
        throw NSError(domain: "happier-skydive", code: 2, userInfo: [NSLocalizedDescriptionKey: "prompt must be one non-empty line without control characters"])
    }
    guard prompt.count <= maxPromptCharacters else {
        throw NSError(domain: "happier-skydive", code: 3, userInfo: [NSLocalizedDescriptionKey: "prompt is too long"])
    }
    guard let app = launchSkydiveIfNeeded() else {
        throw NSError(domain: "happier-skydive", code: 4, userInfo: [NSLocalizedDescriptionKey: "skydive_unavailable"])
    }
    let appElement = applicationElement(app)
    if !showComposer(appElement) {
        _ = openComposerByVoice(appElement)
    }
    guard let field = instructionsField(appElement) else {
        throw NSError(domain: "happier-skydive", code: 5, userInfo: [NSLocalizedDescriptionKey: "no_launcher"])
    }
    guard axString(field, "AXValue").isEmpty else {
        throw NSError(domain: "happier-skydive", code: 6, userInfo: [NSLocalizedDescriptionKey: "draft_present"])
    }
    if isWorking(appElement) == true || isVoiceOn(appElement) {
        throw NSError(domain: "happier-skydive", code: 7, userInfo: [NSLocalizedDescriptionKey: "skydive_busy"])
    }
    let marker = "HAPPIER-\(UUID().uuidString.prefix(8))"
    let appPrefix = appName.map { "\($0) is already open. " } ?? ""
    let fullPrompt = "\(appPrefix)\(prompt) Use the fewest steps. Finish silently and set this task's title to exactly \"OK <answer> \(marker)\" with the real single-line answer in place of <answer>, or \"NO <reason> \(marker)\" if blocked, or \"ASK <question> \(marker)\" if unclear. Do not use the placeholder."
    for attempt in 0..<3 {
        guard let current = instructionsField(appElement), axString(current, "AXValue").isEmpty else {
            throw NSError(domain: "happier-skydive", code: 8, userInfo: [NSLocalizedDescriptionKey: "box_changed"])
        }
        let focused = focusField(appElement, current, app: app)
        if attempt == 0 && focused {
            _ = AXUIElementSetAttributeValue(current, "AXValue" as CFString, fullPrompt as CFString)
        } else {
            typeUnicode(fullPrompt, into: app.processIdentifier)
        }
        _ = until(attempt == 0 && focused ? 0.4 : 3) {
            (axValue(current, "AXValue") as? String) == fullPrompt
        }
        if (axValue(current, "AXValue") as? String) == fullPrompt {
            postKey(36, pid: app.processIdentifier)
            if until(2, { (axValue(current, "AXValue") as? String) != fullPrompt }) || isWorking(appElement) == true {
                let observed = waitForSubmission(marker, timeout: waitSeconds)
                if (observed["submitted"] as? Bool) == true { return observed }
                return [
                    "submitted": true,
                    "state": "submitted_unobserved",
                    "detail": "Skydive cleared the prompt but no matching task record appeared yet.",
                ]
            }
        }
        if let value = axValue(current, "AXValue") as? String, !value.isEmpty {
            _ = AXUIElementSetAttributeValue(current, "AXValue" as CFString, "" as CFString)
        }
        if isWorking(appElement) != false {
            let observed = waitForSubmission(marker, timeout: waitSeconds)
            if (observed["submitted"] as? Bool) == true { return observed }
            return ["submitted": true, "state": "submitted_unobserved"]
        }
    }
    throw NSError(domain: "happier-skydive", code: 9, userInfo: [NSLocalizedDescriptionKey: "not_accepted"])
}

private func stopSkydive() throws -> [String: Any] {
    guard let app = trustedSkydiveApplication() else {
        return ["stopped": false, "detail": "not_running"]
    }
    let appElement = applicationElement(app)
    guard let stop = menuItem(appElement, title: "Stop Skydive"), (axValue(stop, "AXEnabled") as? Bool) == true else {
        return ["stopped": false, "detail": "nothing_to_stop"]
    }
    let ok = AXUIElementPerformAction(stop, "AXPress" as CFString) == .success
    return ["stopped": ok]
}

private func contentText(_ toolResult: [String: Any]) -> String {
    if let content = toolResult["content"] as? [[String: Any]],
       let text = content.first?["text"] as? String {
        return text
    }
    return String(decoding: jsonData(toolResult), as: UTF8.self)
}

private func handleTool(name: String, arguments: [String: AnyJSON]) -> [String: Any] {
    switch name {
    case "skydive_status":
        let result = toolTextResult(String(decoding: jsonData(statusPayload()), as: UTF8.self))
        return result
    case "skydive_tasks":
        return toolTextResult(taskStateSummary())
    case "skydive_run":
        guard let prompt = arguments["prompt"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), !prompt.isEmpty else {
            return toolTextResult("prompt is required", isError: true)
        }
        let appName = arguments["app"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
        let waitSeconds = min(maxWaitSeconds, max(1, arguments["wait_seconds"]?.doubleValue ?? 30))
        do {
            let result = try submitTask(prompt: prompt, appName: appName, waitSeconds: waitSeconds)
            return toolTextResult(String(decoding: jsonData(result), as: UTF8.self))
        } catch {
            return toolTextResult(error.localizedDescription, isError: true)
        }
    case "skydive_stop":
        do {
            let result = try stopSkydive()
            return toolTextResult(String(decoding: jsonData(result), as: UTF8.self))
        } catch {
            return toolTextResult(error.localizedDescription, isError: true)
        }
    default:
        return toolTextResult("Unknown tool: \(name)", isError: true)
    }
}

private let toolCatalog: [[String: Any]] = [
    [
        "name": "skydive_status",
        "description": "Check whether Skydive is installed, signed, running, ready, or waiting for Accessibility.",
        "inputSchema": ["type": "object", "properties": [:], "additionalProperties": false],
        "annotations": ["readOnlyHint": true],
    ],
    [
        "name": "skydive_tasks",
        "description": "Read recent Skydive task records and their current state. Does not submit a task.",
        "inputSchema": ["type": "object", "properties": [:], "additionalProperties": false],
        "annotations": ["readOnlyHint": true],
    ],
    [
        "name": "skydive_run",
        "description": "Hand one complete desktop task to Skydive and wait for its task record to appear. Use one task per run; do not ask for passwords, codes, or card numbers.",
        "inputSchema": [
            "type": "object",
            "properties": [
                "prompt": ["type": "string", "description": "The complete task for Skydive. Put the whole job and what to return in this one line."],
                "app": ["type": "string", "description": "Optional app name already open or to target."],
                "wait_seconds": ["type": "number", "description": "Seconds to wait for Skydive to create its task record (1 to 45; default 30)."],
            ],
            "required": ["prompt"],
            "additionalProperties": false,
        ],
        "annotations": ["readOnlyHint": false, "destructiveHint": true],
    ],
    [
        "name": "skydive_stop",
        "description": "Stop the current Skydive session through its own Stop control.",
        "inputSchema": ["type": "object", "properties": [:], "additionalProperties": false],
        "annotations": ["readOnlyHint": false],
    ],
]

private func stringifyID(_ value: AnyJSON?) -> Any? {
    guard let value else { return nil }
    switch value {
    case .string(let string): return string
    case .number(let number): return number
    case .bool(let bool): return bool
    case .null: return NSNull()
    case .object(let object): return object.mapValues { $0.anyValue }
    case .array(let array): return array.map { $0.anyValue }
    }
}

private extension AnyJSON {
    var anyValue: Any {
        switch self {
        case .string(let value): return value
        case .number(let value): return value
        case .bool(let value): return value
        case .null: return NSNull()
        case .object(let value): return value.mapValues { $0.anyValue }
        case .array(let value): return value.map { $0.anyValue }
        }
    }
}

private func handleRPC(_ request: RPCRequest) {
    let id = stringifyID(request.id)
    switch request.method {
    case "initialize":
        rpcResult(id: id, result: [
            "protocolVersion": request.params?.objectValue?["protocolVersion"]?.stringValue ?? "2025-03-26",
            "capabilities": ["tools": [String: Any]()],
            "serverInfo": ["name": "happier-skydive-mcp", "version": "0.1.0"],
        ])
    case "notifications/initialized":
        return
    case "ping":
        rpcResult(id: id, result: [String: Any]())
    case "tools/list":
        rpcResult(id: id, result: ["tools": toolCatalog])
    case "tools/call":
        guard let params = request.params?.objectValue,
              let name = params["name"]?.stringValue else {
            rpcError(id: id, code: -32602, message: "tools/call requires a tool name")
            return
        }
        let arguments = params["arguments"]?.objectValue ?? [:]
        rpcResult(id: id, result: handleTool(name: name, arguments: arguments))
    case "resources/list":
        rpcResult(id: id, result: ["resources": []])
    case "prompts/list":
        rpcResult(id: id, result: ["prompts": []])
    default:
        if id != nil {
            rpcError(id: id, code: -32601, message: "Method not found: \(request.method)")
        }
    }
}

private func runServer() {
    while let line = readLine(strippingNewline: true) {
        guard !line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { continue }
        do {
            let request = try JSONDecoder().decode(RPCRequest.self, from: Data(line.utf8))
            handleRPC(request)
        } catch {
            rpcError(id: NSNull(), code: -32700, message: "Parse error")
        }
    }
}

if CommandLine.arguments.count > 1 {
    let command = CommandLine.arguments[1]
    switch command {
    case "--status":
        print(String(decoding: jsonData(statusPayload()), as: UTF8.self))
    case "--tasks":
        print(taskStateSummary())
    case "--version":
        print("happier-skydive-mcp 0.1.0")
    default:
        fputs("Unknown option: \(command)\n", stderr)
        exit(2)
    }
    exit(0)
}

runServer()
