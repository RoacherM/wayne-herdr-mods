import UIKit

/// The terminal's text-selection menu, in the system's own style (UIEditMenuInteraction).
/// The selection itself (highlight, drag handles) is drawn by the terminal page: a terminal is a
/// grid of painted cells, not a text view, so UIKit cannot select it. The menu and the magnifier
/// (`Loupe`) are the system's. Actions go back to the nsh app (`selection.action`), which forwards
/// them to the page.
///
/// Paste is the system's own `paste:` command (UIResponderStandardEditActions), so reading the
/// pasteboard in it is the user's paste and iOS does not ask "Allow Paste?". `ShellController`
/// answers it in the responder chain while `pasteArmed` (DESIGN.md「原生 App 的样子」第 2 批).
@MainActor
final class SelectionMenu: NSObject, @preconcurrency UIEditMenuInteractionDelegate {
  /// `copy` / `all` / `open`, and `dismissed` when the menu closes (the page then asks again on its next change).
  var onAction: (String) -> Void = { _ in }

  /// Whether the menu offers Paste: `ShellController.canPerformAction` reads it.
  private(set) var pasteArmed = false

  private var interaction: UIEditMenuInteraction?
  private var targetRect: CGRect = .zero
  private var hasUrl = false
  /// A long-press on blank cells: nothing is selected, the menu is Paste alone.
  private var pasteOnly = false
  /// Between the system's willPresent and willDismiss: a visible menu is moved, never presented again
  /// (presenting again dismisses it first, so it blinks and a tap in between hits nothing).
  private var visible = false

  /// `rect` is in `view`'s points.
  func show(in view: UIView, rect: CGRect, url: Bool, pasteOnly only: Bool) {
    let changed = url != hasUrl || only != pasteOnly
    targetRect = rect
    hasUrl = url
    pasteOnly = only
    pasteArmed = true
    if interaction == nil {
      let it = UIEditMenuInteraction(delegate: self)
      view.addInteraction(it)
      interaction = it
    }
    if visible, let it = interaction {
      if changed { it.reloadVisibleMenu() }
      it.updateVisibleMenuPosition(animated: false)
      return
    }
    let point = CGPoint(x: rect.midX, y: rect.minY)
    interaction?.presentEditMenu(with: UIEditMenuConfiguration(identifier: "term-selection", sourcePoint: point))
  }

  func hide() {
    // Closed now, not when UIKit says so: a show right after must present, not move a closing menu.
    visible = false
    interaction?.dismissMenu()
  }

  func editMenuInteraction(_ interaction: UIEditMenuInteraction, willPresentMenuFor configuration: UIEditMenuConfiguration, animator: any UIEditMenuInteractionAnimating) {
    visible = true
  }

  func editMenuInteraction(_ interaction: UIEditMenuInteraction, willDismissMenuFor configuration: UIEditMenuConfiguration, animator: any UIEditMenuInteractionAnimating) {
    // The command runs after the menu starts closing: keep Paste armed until it has.
    DispatchQueue.main.async { [weak self] in self?.pasteArmed = false }
    guard visible else { return }
    visible = false
    onAction("dismissed")
  }

  func editMenuInteraction(_ interaction: UIEditMenuInteraction, targetRectFor configuration: UIEditMenuConfiguration) -> CGRect {
    targetRect
  }

  func editMenuInteraction(_ interaction: UIEditMenuInteraction, menuFor configuration: UIEditMenuConfiguration, suggestedActions: [UIMenuElement]) -> UIMenu? {
    // The system's Paste from the suggested actions (the responder chain offers it); one of our own
    // with the same standard action if it is not there.
    let paste = Self.findPaste(suggestedActions)
      ?? UICommand(title: "Paste", image: UIImage(systemName: "doc.on.clipboard"), action: #selector(UIResponderStandardEditActions.paste(_:)))
    if pasteOnly { return UIMenu(children: [paste]) }
    var actions: [UIMenuElement] = [
      UIAction(title: "Copy", image: UIImage(systemName: "doc.on.doc")) { [weak self] _ in self?.onAction("copy") },
      paste,
      UIAction(title: "Select All", image: UIImage(systemName: "checkmark.rectangle.stack")) { [weak self] _ in self?.onAction("all") },
    ]
    if hasUrl {
      actions.append(UIAction(title: "Open Link", image: UIImage(systemName: "safari")) { [weak self] _ in self?.onAction("open") })
    }
    return UIMenu(children: actions)
  }

  private static func findPaste(_ elements: [UIMenuElement]) -> UIMenuElement? {
    for e in elements {
      if let c = e as? UICommand, c.action == #selector(UIResponderStandardEditActions.paste(_:)) { return c }
      if let m = e as? UIMenu, let found = findPaste(m.children) { return found }
    }
    return nil
  }
}

/// The system's text magnifier (UITextLoupeSession, iOS 17) over the terminal while a finger drags a
/// selection: the page says where the finger and the moving edge are.
@MainActor
final class Loupe {
  private var session: UITextLoupeSession?

  /// `point`: the finger; `caret`: the selection's moving edge, both in `view`'s points.
  func update(_ phase: String, point: CGPoint, caret: CGRect, in view: UIView) {
    switch phase {
    case "begin":
      session?.invalidate()
      session = UITextLoupeSession.begin(at: point, fromSelectionWidgetView: nil, in: view)
      session?.move(to: point, withCaretRect: caret, trackingCaret: true)
    case "move":
      if session == nil { session = UITextLoupeSession.begin(at: point, fromSelectionWidgetView: nil, in: view) }
      session?.move(to: point, withCaretRect: caret, trackingCaret: true)
    default:
      session?.invalidate()
      session = nil
    }
  }

  var active: Bool { session != nil }
}
