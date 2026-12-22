import { beforeEach, describe, expect, it } from 'vitest';
import { claimKeyboard, receivesKeyboard, releaseKeyboard } from './keyboardFocus';

function mount(html: string): HTMLElement {
  const element = document.createElement('div');
  element.innerHTML = html;
  document.body.append(element);
  return element;
}

let left: HTMLElement;
let right: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '';
  left = mount('<button>pen</button><textarea></textarea>');
  right = mount('');
  claimKeyboard(left);
  claimKeyboard(right);
  return () => {
    releaseKeyboard(left);
    releaseKeyboard(right);
  };
});

describe('receivesKeyboard', () => {
  it('goes to the canvas that contains the focus', () => {
    const button = left.querySelector('button');
    expect(receivesKeyboard(left, button)).toBe(true);
    expect(receivesKeyboard(right, button)).toBe(false);
  });

  it('goes to the canvas used last when nothing has focus', () => {
    expect(receivesKeyboard(right, document.body)).toBe(true);
    claimKeyboard(left);
    expect(receivesKeyboard(left, document.body)).toBe(true);
    expect(receivesKeyboard(right, document.body)).toBe(false);
  });

  it('falls back to the remaining canvas when one closes', () => {
    releaseKeyboard(right);
    expect(receivesKeyboard(left, document.body)).toBe(true);
  });

  it('stays out of text fields and other parts of the app', () => {
    const sidebarItem = mount('<button>Draft</button>').querySelector('button');
    expect(receivesKeyboard(left, left.querySelector('textarea'))).toBe(false);
    expect(receivesKeyboard(right, sidebarItem)).toBe(false);
  });
});
