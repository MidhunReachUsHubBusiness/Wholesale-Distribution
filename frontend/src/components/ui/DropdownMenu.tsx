import * as React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/utils/cn';

export interface DropdownItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
}

export interface DropdownMenuProps {
  trigger: React.ReactNode;
  items?: DropdownItem[];
  children?: React.ReactNode;
  align?: 'left' | 'right';
  menuClassName?: string;
}

interface MenuCoords {
  top: number;
  left: number;
  maxHeight?: number;
  maxWidth?: number;
  ready: boolean;
}

const MENU_OFFSET = 6;
const VIEWPORT_PADDING = 8;

type FocusTarget = 'first' | 'last' | null;

export const DropdownMenu: React.FC<DropdownMenuProps> = ({
  trigger,
  items,
  children,
  align = 'right',
  menuClassName,
}) => {
  const [open, setOpen] = React.useState(false);
  const [coords, setCoords] = React.useState<MenuCoords>({
    top: 0,
    left: 0,
    ready: false,
  });

  const triggerWrapperRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const pendingFocusRef = React.useRef<FocusTarget>(null);

  const generatedId = React.useId();
  const triggerId = `dropdown-trigger-${generatedId}`;
  const menuId = `dropdown-menu-${generatedId}`;

  const getTriggerElement = React.useCallback((): HTMLElement | null => {
    const wrapper = triggerWrapperRef.current;
    if (!wrapper) return null;
    return (
      wrapper.querySelector<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ) ??
      (wrapper.firstElementChild as HTMLElement | null) ??
      wrapper
    );
  }, []);

  const focusTrigger = React.useCallback(() => {
    const el = getTriggerElement();
    if (el && el.isConnected) {
      el.focus();
    }
  }, [getTriggerElement]);

  const getFocusableItems = React.useCallback((): HTMLElement[] => {
    const menuEl = menuRef.current;
    if (!menuEl) return [];
    const candidates = menuEl.querySelectorAll<HTMLElement>(
      '[role="menuitem"]:not([disabled]):not([aria-disabled="true"]), button:not([disabled]), a[href]',
    );
    return Array.from(candidates).filter((el) => {
      const style = window.getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden';
    });
  }, []);

  const focusItem = React.useCallback(
    (target: 'first' | 'last' | number) => {
      const focusables = getFocusableItems();
      if (focusables.length === 0) return;
      if (target === 'first') {
        focusables[0]?.focus();
      } else if (target === 'last') {
        focusables[focusables.length - 1]?.focus();
      } else {
        const clamped = ((target % focusables.length) + focusables.length) % focusables.length;
        focusables[clamped]?.focus();
      }
    },
    [getFocusableItems],
  );

  const closeMenu = React.useCallback(
    (options?: { restoreFocus?: boolean }) => {
      setOpen(false);
      if (options?.restoreFocus) {
        focusTrigger();
      }
    },
    [focusTrigger],
  );

  const updatePosition = React.useCallback(() => {
    const triggerEl = getTriggerElement();
    const menuEl = menuRef.current;
    if (!triggerEl || !menuEl) return;

    const triggerRect = triggerEl.getBoundingClientRect();
    const rect = menuEl.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;

    const availableMaxWidth = Math.max(120, vw - VIEWPORT_PADDING * 2);
    const borderY = menuEl.offsetHeight - menuEl.clientHeight;
    const naturalHeight = Math.max(menuEl.scrollHeight + borderY, rect.height);
    const effectiveWidth = Math.min(rect.width || menuEl.offsetWidth, availableMaxWidth);

    const preferredLeft =
      align === 'right' ? triggerRect.right - effectiveWidth : triggerRect.left;
    const maxLeft = Math.max(VIEWPORT_PADDING, vw - effectiveWidth - VIEWPORT_PADDING);
    const left = Math.round(Math.min(Math.max(preferredLeft, VIEWPORT_PADDING), maxLeft));

    const spaceBelow = Math.max(0, vh - triggerRect.bottom - MENU_OFFSET - VIEWPORT_PADDING);
    const spaceAbove = Math.max(0, triggerRect.top - MENU_OFFSET - VIEWPORT_PADDING);

    let top: number;
    let maxHeight: number | undefined;

    if (naturalHeight <= spaceBelow) {
      top = triggerRect.bottom + MENU_OFFSET;
    } else if (naturalHeight <= spaceAbove) {
      top = triggerRect.top - naturalHeight - MENU_OFFSET;
    } else if (spaceAbove > spaceBelow) {
      maxHeight = Math.max(80, spaceAbove);
      top = Math.max(
        VIEWPORT_PADDING,
        triggerRect.top - Math.min(naturalHeight, maxHeight) - MENU_OFFSET,
      );
    } else {
      maxHeight = Math.max(80, spaceBelow);
      top = Math.min(
        triggerRect.bottom + MENU_OFFSET,
        Math.max(VIEWPORT_PADDING, vh - Math.min(naturalHeight, maxHeight) - VIEWPORT_PADDING),
      );
    }

    setCoords((prev) => {
      const nextTop = Math.round(top);
      const nextMaxHeight = maxHeight !== undefined ? Math.floor(maxHeight) : undefined;
      const nextMaxWidth = Math.floor(availableMaxWidth);
      if (
        prev.ready &&
        prev.top === nextTop &&
        prev.left === left &&
        prev.maxHeight === nextMaxHeight &&
        prev.maxWidth === nextMaxWidth
      ) {
        return prev;
      }
      return {
        top: nextTop,
        left,
        maxHeight: nextMaxHeight,
        maxWidth: nextMaxWidth,
        ready: true,
      };
    });
  }, [align, getTriggerElement]);

  React.useLayoutEffect(() => {
    if (!open) {
      setCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      pendingFocusRef.current = null;
      return;
    }

    updatePosition();

    if (pendingFocusRef.current) {
      const target = pendingFocusRef.current;
      pendingFocusRef.current = null;
      focusItem(target);
    }
  }, [open, updatePosition, focusItem, items, children]);

  React.useEffect(() => {
    if (!open) return;

    const handleReposition = () => {
      updatePosition();
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined' && menuRef.current) {
      resizeObserver = new ResizeObserver(handleReposition);
      resizeObserver.observe(menuRef.current);
    }

    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      resizeObserver?.disconnect();
    };
  }, [open, updatePosition]);

  React.useEffect(() => {
    if (!open) return;

    const handleOutsideMouseDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      const inTrigger = Boolean(target && triggerWrapperRef.current?.contains(target));
      const inMenu = Boolean(target && menuRef.current?.contains(target));
      if (!inTrigger && !inMenu) {
        closeMenu({ restoreFocus: false });
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target as Node | null;
      const inTrigger = Boolean(target && triggerWrapperRef.current?.contains(target));
      const inMenu = Boolean(target && menuRef.current?.contains(target));
      if (!inTrigger && !inMenu) {
        closeMenu({ restoreFocus: false });
      }
    };

    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu({ restoreFocus: true });
      }
    };

    document.addEventListener('mousedown', handleOutsideMouseDown);
    document.addEventListener('touchstart', handleOutsideMouseDown, { passive: true });
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('keydown', handleDocumentKeyDown, true);

    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown);
      document.removeEventListener('touchstart', handleOutsideMouseDown);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('keydown', handleDocumentKeyDown, true);
    };
  }, [open, closeMenu]);

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const focusables = getFocusableItems();
    const activeIndex = focusables.indexOf(document.activeElement as HTMLElement);

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        event.stopPropagation();
        focusItem(activeIndex < 0 ? 0 : activeIndex + 1);
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        event.stopPropagation();
        focusItem(activeIndex < 0 ? 'last' : activeIndex - 1);
        break;
      }
      case 'Home': {
        event.preventDefault();
        event.stopPropagation();
        focusItem('first');
        break;
      }
      case 'End': {
        event.preventDefault();
        event.stopPropagation();
        focusItem('last');
        break;
      }
      case 'Tab': {
        if (focusables.length === 0) {
          closeMenu({ restoreFocus: false });
          break;
        }
        if (event.shiftKey) {
          if (activeIndex <= 0) {
            event.preventDefault();
            closeMenu({ restoreFocus: true });
          } else {
            event.preventDefault();
            focusItem(activeIndex - 1);
          }
        } else if (activeIndex >= focusables.length - 1) {
          focusTrigger();
          setOpen(false);
        } else {
          event.preventDefault();
          focusItem(activeIndex + 1);
        }
        break;
      }
      default:
        break;
    }
  };

  const renderTrigger = () => {
    if (React.isValidElement(trigger)) {
      const triggerElement = trigger as React.ReactElement<{
        id?: string;
        disabled?: boolean;
        onClick?: (event: React.MouseEvent<HTMLElement>) => void;
        onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
      }>;
      const existingProps = triggerElement.props;
      const resolvedId = existingProps.id ?? triggerId;

      return React.cloneElement(triggerElement, {
        id: resolvedId,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? menuId : undefined,
        onClick: (event: React.MouseEvent<HTMLElement>) => {
          event.stopPropagation();
          existingProps.onClick?.(event);
          if (event.defaultPrevented || existingProps.disabled) return;
          if (!open && event.detail === 0) {
            pendingFocusRef.current = 'first';
          }
          setOpen((prev) => !prev);
        },
        onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
          existingProps.onKeyDown?.(event);
          if (event.defaultPrevented || existingProps.disabled) return;

          if (event.key === 'ArrowDown') {
            event.preventDefault();
            event.stopPropagation();
            if (!open) {
              pendingFocusRef.current = 'first';
              setOpen(true);
            } else {
              focusItem('first');
            }
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();
            if (!open) {
              pendingFocusRef.current = 'last';
              setOpen(true);
            } else {
              focusItem('last');
            }
          } else if (open && event.key === 'Tab' && !event.shiftKey) {
            const focusables = getFocusableItems();
            if (focusables.length > 0) {
              event.preventDefault();
              focusItem('first');
            }
          } else if (
            (event.key === 'Enter' || event.key === ' ') &&
            event.currentTarget.tagName !== 'BUTTON' &&
            event.currentTarget.tagName !== 'A'
          ) {
            event.preventDefault();
            event.stopPropagation();
            if (!open) {
              pendingFocusRef.current = 'first';
            }
            setOpen((prev) => !prev);
          }
        },
      } as Partial<typeof existingProps> & React.AriaAttributes);
    }

    return (
      <button
        id={triggerId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(event) => {
          event.stopPropagation();
          if (!open && event.detail === 0) {
            pendingFocusRef.current = 'first';
          }
          setOpen((prev) => !prev);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            event.stopPropagation();
            if (!open) {
              pendingFocusRef.current = 'first';
              setOpen(true);
            } else {
              focusItem('first');
            }
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();
            if (!open) {
              pendingFocusRef.current = 'last';
              setOpen(true);
            } else {
              focusItem('last');
            }
          }
        }}
        className="inline-flex items-center cursor-pointer"
      >
        {trigger}
      </button>
    );
  };

  const resolvedTriggerLabelId =
    React.isValidElement<{ id?: string }>(trigger) && trigger.props.id
      ? trigger.props.id
      : triggerId;

  const menuContent =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-labelledby={resolvedTriggerLabelId}
            aria-orientation="vertical"
            onKeyDown={handleMenuKeyDown}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              maxHeight: coords.maxHeight !== undefined ? `${coords.maxHeight}px` : undefined,
              maxWidth: coords.maxWidth !== undefined ? `${coords.maxWidth}px` : undefined,
              visibility: coords.ready ? 'visible' : 'hidden',
            }}
            className={cn(
              'fixed z-[60] min-w-48 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg',
              'dark:border-zinc-800 dark:bg-zinc-900',
              menuClassName,
            )}
          >
            {items
              ? items.map((item) => (
                  <React.Fragment key={item.id}>
                    {item.dividerBefore && (
                      <div
                        role="separator"
                        className="my-1 border-t border-slate-100 dark:border-zinc-800"
                      />
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (item.disabled) return;
                        closeMenu({ restoreFocus: true });
                        item.onClick();
                      }}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer',
                        'focus-visible:outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-zinc-800',
                        'disabled:opacity-50 disabled:cursor-not-allowed',
                        item.danger
                          ? 'text-rose-600 hover:bg-rose-50 focus-visible:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 dark:focus-visible:bg-rose-950/40'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800',
                      )}
                    >
                      {item.icon && <span className="shrink-0">{item.icon}</span>}
                      <span className="truncate">{item.label}</span>
                    </button>
                  </React.Fragment>
                ))
              : typeof children === 'function'
                ? null
                : (
                    <div
                      onClick={(event) => {
                        const target = event.target as HTMLElement | null;
                        if (target?.closest('[disabled], [aria-disabled="true"]')) {
                          return;
                        }
                        const restore = event.detail === 0;
                        closeMenu({ restoreFocus: restore });
                      }}
                    >
                      {children}
                    </div>
                  )}
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={triggerWrapperRef} className="relative inline-block text-left">
      <div className="inline-flex">{renderTrigger()}</div>
      {menuContent}
    </div>
  );
};
