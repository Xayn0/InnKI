/**
 * Keeps the app in the part of the screen that the on-screen keyboard leaves free.
 *
 * On Android the browser makes the page smaller by itself (`interactive-widget` in index.html). On
 * iPhones and iPads it puts the keyboard on top of the page and scrolls it. There, this sets the CSS
 * variables `--visible-top` and `--visible-height`, which the layout uses.
 */

/** Less than this is a bar of the browser, or of a keyboard that is attached. */
const MIN_KEYBOARD_HEIGHT = 120;

/** Call once on app boot. */
export function followVisibleViewport(): void {
  const { visualViewport } = window;
  if (!visualViewport) return;

  const update = () => {
    const { offsetTop, height, scale } = visualViewport;
    const { style, clientHeight } = document.documentElement;
    // Zooming into the page with a trackpad also shrinks the visible part, but hides nothing.
    const isKeyboardOpen = scale < 1.01 && clientHeight - height >= MIN_KEYBOARD_HEIGHT;
    if (isKeyboardOpen) {
      style.setProperty('--visible-top', `${offsetTop}px`);
      style.setProperty('--visible-height', `${height}px`);
    } else {
      style.removeProperty('--visible-top');
      style.removeProperty('--visible-height');
    }
  };
  visualViewport.addEventListener('resize', update);
  visualViewport.addEventListener('scroll', update);
}
