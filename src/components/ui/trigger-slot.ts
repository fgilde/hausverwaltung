/**
 * data-slot für Trigger-Wrapper (Dialog, Menü, Tooltip …).
 *
 * Mit `render={<Button …>}` setzen Trigger und Button beide ein data-slot.
 * Welches gewinnt, hing davon ab, ob das render-Element schon das fertige
 * Button-Primitive (data-slot="button") oder noch der Button-Wrapper ist – und
 * das war auf Server und Client verschieden (z. B. Button aus einer
 * Server-Komponente). Folge: Hydration-Fehler. Mit eigenem render-Element setzt
 * daher nur das Element selbst den data-slot.
 */
export function triggerSlot<P extends { render?: unknown }>(props: P, slot: string): P {
  return props.render === undefined ? { "data-slot": slot, ...props } : props
}
