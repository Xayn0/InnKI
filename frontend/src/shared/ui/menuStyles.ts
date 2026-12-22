/** Classes shared by DropdownMenu and ContextMenu, which must look identical. */
export const menuContentClass =
  'z-50 max-w-80 min-w-48 overflow-y-auto overscroll-contain rounded-lg bg-surface-raised p-1 text-sm text-fg shadow-popover outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in';

export const menuItemClass =
  'relative flex min-h-7.5 cursor-default items-center gap-2 rounded-md px-2 py-1 outline-none select-none active:bg-surface-active data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-surface-hover data-[state=open]:bg-surface-hover pointer-coarse:min-h-10 pointer-coarse:px-3';

export const menuItemToneClass = {
  default: '',
  danger: 'text-danger active:bg-danger-soft data-highlighted:bg-danger-soft',
};

export const menuSeparatorClass = 'mx-1 my-1 h-px bg-border';

export const menuLabelClass =
  'px-2 pt-1.5 pb-1 text-xs font-medium text-fg-muted pointer-coarse:px-3';
