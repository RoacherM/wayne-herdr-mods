import NativeShell
import UIKit
import UniformTypeIdentifiers

/// The system's own controls the nsh app shows as native components (DESIGN.md「原生 App 的样子」第 2 批):
/// `herdr.paste` (UIPasteControl: pastes without the "Allow Paste" prompt) and `herdr.spinner`
/// (UIActivityIndicatorView). The app learns which ones this host has from `app.params["components"]`;
/// an older host, the nsh dev host and the headless tests keep the app's drawn ones.
enum NativeParts {
  static let names = ["herdr.paste", "herdr.spinner"]

  @MainActor static func register(on app: NshAppView) {
    app.register(component: "herdr.paste") { context in PasteButton(context) }
    app.register(component: "herdr.spinner") { context in SystemSpinner(context) }
  }
}

/// What a paste brings, as the app's event: `{text}`, or `{image, mime}` (base64), or nothing.
enum Pasted {
  /// Images go as JPEG past this many bytes of PNG: the Mac takes 8 MB at most.
  private static let pngMax = 3 * 1024 * 1024

  static func payload(image: UIImage) -> [String: Any]? {
    if let png = image.pngData(), png.count <= pngMax { return ["image": png.base64EncodedString(), "mime": "image/png"] }
    if let jpg = image.jpegData(compressionQuality: 0.85) { return ["image": jpg.base64EncodedString(), "mime": "image/jpeg"] }
    return nil
  }

  /// The general pasteboard, read where the system allows it without asking: inside a paste the user
  /// chose (the edit menu's Paste). An image first, then text, then a link.
  static func fromPasteboard() -> [String: Any]? {
    let pb = UIPasteboard.general
    if pb.hasImages, let img = pb.image, let p = payload(image: img) { return p }
    if pb.hasStrings, let s = pb.string, !s.isEmpty { return ["text": s] }
    if pb.hasURLs, let u = pb.url { return ["text": u.absoluteString] }
    return nil
  }

  /// What a paste control hands over (item providers), read the same way: an image, then text, then a link.
  static func load(_ providers: [NSItemProvider], done: @escaping @Sendable ([String: Any]?) -> Void) {
    guard let p = providers.first else { done(nil); return }
    if p.canLoadObject(ofClass: UIImage.self) {
      p.loadObject(ofClass: UIImage.self) { obj, _ in
        guard let img = obj as? UIImage else { done(nil); return }
        done(payload(image: img))
      }
    } else if p.hasItemConformingToTypeIdentifier(UTType.url.identifier), !p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
      _ = p.loadObject(ofClass: URL.self) { url, _ in done(url.map { ["text": $0.absoluteString] }) }
    } else if p.canLoadObject(ofClass: String.self) {
      _ = p.loadObject(ofClass: String.self) { s, _ in done(s.flatMap { $0.isEmpty ? nil : ["text": $0] }) }
    } else {
      done(nil)
    }
  }
}

extension UIColor {
  /// `#rgb`, `#rrggbb` or `#rrggbbaa`, as the theme's tokens are written; nil for anything else.
  convenience init?(css: String?) {
    guard var hex = css?.trimmingCharacters(in: .whitespaces), hex.hasPrefix("#") else { return nil }
    hex.removeFirst()
    if hex.count == 3 { hex = hex.map { "\($0)\($0)" }.joined() }
    guard hex.count == 6 || hex.count == 8, let v = UInt64(hex, radix: 16) else { return nil }
    let rgba = hex.count == 6 ? (v << 8) | 0xff : v
    self.init(
      red: CGFloat((rgba >> 24) & 0xff) / 255, green: CGFloat((rgba >> 16) & 0xff) / 255,
      blue: CGFloat((rgba >> 8) & 0xff) / 255, alpha: CGFloat(rgba & 0xff) / 255)
  }
}

/// The view a paste control pastes into: takes images, text and links, and hands them on.
final class PasteTarget: UIView {
  var onPaste: ([NSItemProvider]) -> Void = { _ in }

  override init(frame: CGRect) {
    super.init(frame: frame)
    pasteConfiguration = UIPasteConfiguration(acceptableTypeIdentifiers: [
      UTType.image.identifier, UTType.plainText.identifier, UTType.text.identifier, UTType.url.identifier,
    ])
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  override func canPaste(_ itemProviders: [NSItemProvider]) -> Bool { true }
  override func paste(itemProviders: [NSItemProvider]) { onPaste(itemProviders) }
}

/// `herdr.paste`: the system's paste button. Props `fg`, `bg` (theme colours), `label` (true: icon and
/// "Paste"; else the icon alone). The fill is always opaque: the system does not take a clear or
/// see-through one (the simulator drew it black; on the iPhone it became a blue-grey square, 2026-11-27). Emits `paste` with `{text}` or `{image, mime}`, `empty` when the
/// pasteboard held nothing it takes. The system draws it and decides it is the user's paste: no prompt.
final class PasteButton: NshComponent {
  private let target = PasteTarget()
  var view: UIView { target }
  private let context: NshComponentContext
  private var control: UIPasteControl?
  private var fg: UIColor?
  private var bg: UIColor?
  private var label = false

  init(_ context: NshComponentContext) {
    self.context = context
    target.backgroundColor = .clear
    target.onPaste = { [context] providers in
      Pasted.load(providers) { p in
        if let p { context.emit("paste", p) } else { context.emit("empty") }
      }
    }
    rebuild()
  }

  func setProp(_ name: String, _ value: Any?) {
    switch name {
    case "fg": fg = UIColor(css: value as? String)
    case "bg": bg = UIColor(css: value as? String)
    case "label": label = value as? Bool ?? false
    default: return
    }
    rebuild()
  }

  /// The configuration is fixed when a control is made: a change makes a new one.
  private func rebuild() {
    control?.removeFromSuperview()
    let cfg = UIPasteControl.Configuration()
    cfg.displayMode = label ? .iconAndLabel : .iconOnly
    cfg.cornerStyle = .capsule
    cfg.baseForegroundColor = fg ?? .label
    cfg.baseBackgroundColor = (bg ?? .secondarySystemBackground).withAlphaComponent(1)
    let c = UIPasteControl(configuration: cfg)
    c.target = target
    c.frame = target.bounds
    c.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    c.accessibilityLabel = "Paste"
    target.addSubview(c)
    control = c
  }
}

/// `herdr.spinner`: the system's activity indicator. Props `color` (a theme colour) and `side` (points:
/// the medium indicator is scaled to it). The system turns it; VoiceOver hears the container's label.
final class SystemSpinner: NshComponent {
  let view = UIView()
  private let indicator = UIActivityIndicatorView(style: .medium)

  init(_ context: NshComponentContext) {
    view.isUserInteractionEnabled = false
    indicator.hidesWhenStopped = false
    indicator.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(indicator)
    NSLayoutConstraint.activate([
      indicator.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      indicator.centerYAnchor.constraint(equalTo: view.centerYAnchor),
    ])
    indicator.startAnimating()
  }

  func setProp(_ name: String, _ value: Any?) {
    switch name {
    case "color":
      indicator.color = UIColor(css: value as? String) ?? .secondaryLabel
    case "side":
      // The medium indicator is 20 points: scaled, it keeps the system's look at the app's sizes.
      let side = (value as? NSNumber)?.doubleValue ?? 20
      let k = max(0.5, min(2, side / 20))
      indicator.transform = CGAffineTransform(scaleX: k, y: k)
    default:
      break
    }
  }
}
