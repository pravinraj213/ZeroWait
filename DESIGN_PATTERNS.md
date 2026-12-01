# ZeroWait interface patterns

The results panel owns the extension theme. Replay is a native modal dialog mounted inside that panel so it inherits its typography, color scheme, and CSS custom properties. The canonical values and light/dark selectors live in [styles.css](styles.css).

| Element | Pattern |
| --- | --- |
| Brand | Keep the mark + `ZeroWait_` wordmark (coral underscore via `--zw-accent`) visible in the panel header and replay bar. Use the accent for primary actions, active replay position, and progress while a run is in flight. |
| Panel and replay sheet | Use `--zw-surface`, a one-pixel `--zw-border`, `--zw-panel-radius`, and `--zw-shadow`. Keep a soft accent wash and top hairline on both surfaces. Keep blur on the modal backdrop so source and values remain legible. |
| Titles and detail | Use `--zw-ui-font` and the panel’s brand class for titles. Use `--zw-text` for content and `--zw-muted` for timing, step counts, and line numbers. |
| Code and values | Use `--zw-code-font`. Preserve source indentation, scroll long lines horizontally, and allow long variable values to wrap. |
| Secondary actions | Use `zw-secondary-action` for Replay, Previous, Next, and Back to results. It shares the custom editor’s Clear button styles. Keep the case action compact and separate from the expand button. |
| Location and status | Mark the current line and pointer cells with the accent edge and soft fill. Reserve success, warning, and danger colors for outcomes. Keep keyboard focus on `--zw-focus` for contrast. |

## Replay layout and interaction

Keep Replay visible in a collapsed case header. The dialog names the selected case and keeps playback controls at the bottom of the viewport. On wide screens the source scrolls independently of the inspector, which holds the optional two-pointer walkthrough, local variables, and outputs. At widths of 720px and below, the inspector sits below the source. Disable Previous and Next at the ends of a trace. A click outside the sheet, Escape, or Back to results dismisses the dialog and returns focus to its trigger.

Keep the two-pointer walkthrough collapsible. Give each pointer its own sequence and index selectors under **Choose variables**. Move the pointer markers with the current replay step and respect reduced-motion preferences.

## Checking a theme change

Compare the same case in results and replay in both light and dark themes. Check surface, border, shadow, type, accent, button hover, and keyboard focus against their equivalents in the panel. Try a narrow viewport, a long source line, and a partial trace. With reduced transparency enabled, the backdrop should be opaque.
