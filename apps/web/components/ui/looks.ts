// Class strings for looks that controls in more than one folder share, such as the dashed button
// that adds something or takes an upload.

/** A field's, a tab's or a button's height on a touch screen: 44 px, a target a finger can hit. */
export const TOUCH_FIELD = '[@media(hover:none)]:h-[44px]'
/** The space between targets and fields on a touch screen, so a finger presses the one it means. */
export const TOUCH_GAP = '[@media(hover:none)]:gap-[8px]'

/** A page's title, as every Library, project and settings page sets it: large, tight and a touch narrow. */
export const PAGE_TITLE =
  'font-display text-[2.75rem] leading-[1.12] font-semibold tracking-[-0.045em] text-text [font-stretch:96%]'

/** A section's title on a page (Designs, Assets, Drafts) and a dialog's title. */
export const SECTION_TITLE = 'text-xl font-semibold tracking-[-0.025em] text-text'

/** The ring a focused control shows when reached by keyboard. */
export const FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent'

/**
 * A row on glass lit by the hover tint under a pointer that hovers there (`hovered:`, not for rows
 * that just showed up under a pointer at rest) and the pressed tint while pressed, its muted and
 * coloured text in the text colour while lit (the lit utility in app/globals.css).
 */
export const LIT_ROW = 'hovered:bg-hover hovered:lit active:bg-pressed active:lit'

/**
 * A row of choices that look as one control, one of them on, in a sunken well: each as wide as its
 * words need, sharing what is left, and TOUCH_GAP apart on a touch screen. Muted text in
 * the well takes the well's shade.
 */
export const SEGMENTS = `grid auto-cols-auto grid-flow-col gap-0.5 ${TOUCH_GAP} rounded-row bg-well p-0.75 [--text-muted:var(--glass-well-muted)] [&>*]:min-w-max`
/**
 * One choice of SEGMENTS, lit by the tints under the pointer and while pressed, and aria-checked (or
 * aria-pressed) while it is the one: on a chip, in the text colour, which the tints leave be. On a
 * touch screen it is 44 px tall, with less room beside its words, so a row of them fits
 * with TOUCH_GAP between.
 */
export const SEGMENT = `h-7 ${TOUCH_FIELD} min-w-0 cursor-pointer truncate rounded-row px-2 [@media(hover:none)]:px-1.5 text-label font-semibold text-muted transition-colors duration-[var(--chrome-fast)] ${LIT_ROW} aria-checked:bg-accent-soft aria-checked:text-accent-text aria-pressed:bg-accent-soft aria-pressed:text-accent-text ${FOCUS_RING}`

/**
 * A button that confirms a delete: solid red under white words, which read whatever lies behind the
 * glass it sits on.
 */
export const DANGER_SOLID =
  'bg-danger-solid text-on-danger hover:bg-danger-solid-hover hover:text-on-danger active:bg-danger-solid-hover active:text-on-danger'

/**
 * A dashed button that adds something or takes an upload: Upload, a kit's Add; 44 px tall on a
 * touch screen.
 */
export const DASHED_BUTTON = `flex h-8 ${TOUCH_FIELD} cursor-pointer items-center justify-center gap-1.5 rounded-row border border-dashed border-line-strong text-tiny font-semibold text-muted transition-colors duration-[var(--chrome-fast)] hover:border-accent hover:text-text focus-within:border-accent focus-within:text-text ${FOCUS_RING}`

/** A disabled control: faded and not clickable. */
export const DISABLED = 'disabled:pointer-events-none disabled:opacity-40'

/**
 * A popover's panel, as the mocks' menus and cards are: solid card, a strong hairline, a small radius and
 * a hard lower edge. Every menu, popover and list over the page takes it: the sidebar's switchers, ⋯ More,
 * the right-click menu, a select's list, the shape menu, the image picker.
 */
export const POPOVER = 'studio-menu pop-in z-50 rounded-card border border-line-strong bg-card text-text'
/** A menu of rows: ⋯ More, the right-click menu, and the menus beside their rows. */
export const MENU = `${POPOVER} flex flex-col p-1.5`

/** A row of a menu: an icon and its words at the start, a shortcut, a value or a tick at the end. */
export const MENU_ITEM = `group flex h-10 w-full shrink-0 cursor-pointer items-center justify-between gap-2.5 rounded-row px-2.5 text-start text-body text-text transition-colors duration-[var(--chrome-fast)] ${LIT_ROW} ${DISABLED} ${FOCUS_RING}`
/** A menu row that stands for what is picked now, as the open brand in the brand switcher. */
export const MENU_ITEM_ON = 'bg-accent-soft text-accent-text'
/**
 * A menu row that applies but has nothing to do: faded and unlit, still reachable by the pointer and
 * the keyboard so its tooltip can say why. It goes on a MENU_ITEM marked aria-disabled.
 */
export const MENU_ITEM_GREYED =
  'aria-disabled:cursor-not-allowed aria-disabled:opacity-55 aria-disabled:text-muted aria-disabled:hover:bg-transparent aria-disabled:active:bg-transparent'
/** A short line over a menu's rows saying what they act on. */
export const MENU_HEADING = 'px-2.5 pt-2 pb-1.5 font-mono text-[0.76rem] uppercase tracking-[0.08em] text-muted'
/** The hairline between a menu's groups of rows. */
export const MENU_DIVIDER = 'mx-1.5 my-1.5 border-t border-line'
/** A short value at the end of a menu row, in a shortcut's look, as a frame's size in Export. */
export const MENU_VALUE = 'font-mono text-micro font-normal text-muted'
/** A shortcut shown in a menu row. */
export const MENU_KEY = MENU_VALUE

/** What a dialog lays over the page behind it: the page fades, as the mocks' New project and Refine do. */
export const DIALOG_BACKDROP = 'bg-bg/72'
