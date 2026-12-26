const MIN_KEYBOARD_HEIGHT = 120;

export function followVisibleViewport(): void {
  const { visualViewport } = window;
  if (!visualViewport) return;

  const update = () => {
    const { offsetTop, height, scale } = visualViewport;
    const { style, clientHeight } = document.documentElement;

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
