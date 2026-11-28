import UIKit

/// The terminal's text-selection menu, in the system's own style (UIEditMenuInteraction).
/// The selection itself (highlight, drag handles) is drawn by the terminal page: a terminal is a
/// grid of painted cells, not a text view, so UIKit cannot select it. Only the menu is native.
/// Actions go back to the nsh app (`selection.action`), which forwards them to the page.
@MainActor
final class SelectionMenu: NSObject, @preconcurrency UIEditMenuInteractionDelegate {
  /// `copy` / `all` / `open`, and `dismissed` when the menu closes (the page then asks again on its next change).
  var onAction: (String) -> Void = { _ in }

  private var interaction: UIEditMenuInteraction?
  private var targetRect: CGRect = .zero
  private var hasUrl = false
  /// Between the system's willPresent and willDismiss: a visible menu is moved, never presented again
  /// (presenting again dismisses it first, so it blinks and a tap in between hits nothing).
  private var visible = false

  func show(in view: UIView, rect: CGRect, url: Bool) {
    let urlChanged = url != hasUrl
    targetRect = rect
    hasUrl = url
    if interaction == nil {
      let it = UIEditMenuInteraction(delegate: self)
      view.addInteraction(it)
      interaction = it
    }
    if visible, let it = interaction {
      if urlChanged { it.reloadVisibleMenu() }
      it.updateVisibleMenuPosition(animated: false)
      return
    }
    let point = CGPoint(x: rect.midX, y: rect.minY)
    interaction?.presentEditMenu(with: UIEditMenuConfiguration(identifier: "term-selection", sourcePoint: point))
  }

  func editMenuInteraction(_ interaction: UIEditMenuInteraction, willPresentMenuFor configuration: UIEditMenuConfiguration, animator: any UIEditMenuInteractionAnimating) {
    visible = true
  }

  func editMenuInteraction(_ interaction: UIEditMenuInteraction, willDismissMenuFor configuration: UIEditMenuConfiguration, animator: any UIEditMenuInteractionAnimating) {
    guard visible else { return }
    visible = false
    onAction("dismissed")
  }

  func hide() {
    // Closed now, not when UIKit says so: a show right after must present, not move a closing menu.
    visible = false
    interaction?.dismissMenu()
  }

  func editMenuInteraction(_ interaction: UIEditMenuInteraction, targetRectFor configuration: UIEditMenuConfiguration) -> CGRect {
    targetRect
  }

  func editMenuInteraction(_ interaction: UIEditMenuInteraction, menuFor configuration: UIEditMenuConfiguration, suggestedActions: [UIMenuElement]) -> UIMenu? {
    var actions: [UIMenuElement] = [
      UIAction(title: "Copy", image: UIImage(systemName: "doc.on.doc")) { [weak self] _ in self?.onAction("copy") },
      UIAction(title: "Select All", image: UIImage(systemName: "checkmark.rectangle.stack")) { [weak self] _ in self?.onAction("all") },
    ]
    if hasUrl {
      actions.append(UIAction(title: "Open Link", image: UIImage(systemName: "safari")) { [weak self] _ in self?.onAction("open") })
    }
    return UIMenu(children: actions)
  }
}
