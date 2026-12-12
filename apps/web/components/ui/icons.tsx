'use client'

// The app's icons, drawn from Iconoir. Each is named for what it shows and takes a size, a weight and
// mirrored: a weight picks the stroke, bold draws thicker, and fill draws Iconoir's solid icon where it
// has one.
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowSeparate,
  ArrowSeparateVertical,
  ArrowUp,
  ArrowUpRight,
  Attachment,
  Bold,
  Bookmark,
  BookmarkSolid,
  Camera,
  CameraSolid,
  ChatBubble,
  Check,
  Circle,
  Clock,
  ClockSolid,
  CloudCheck,
  CloudUpload,
  CloudXmark,
  ColorPicker,
  Copy,
  CursorPointer,
  DesignNib,
  DesignNibSolid,
  Download,
  Drag,
  DragHandGesture,
  DragSolid,
  EaseCurveControlPoints,
  EditPencil,
  Exclude,
  Eye,
  EyeClosed,
  EyeSolid,
  FastArrowLeft,
  FastArrowRight,
  FillColor,
  FillColorSolid,
  Flash,
  Folder,
  FolderPlus,
  Frame,
  FrameTool,
  FrameToolSolid,
  Globe,
  HalfMoon,
  Hashtag,
  Home,
  InfoCircle,
  InfoCircleSolid,
  Intersect,
  Italic,
  Keyframe,
  Link as LinkGlyph,
  List,
  Lock,
  LogOut,
  MagicWand,
  Mail,
  MediaImage,
  MediaImageList,
  MediaVideo,
  Menu,
  Message,
  Minus,
  MoreHoriz,
  MultiplePages,
  MusicDoubleNote,
  NavArrowDown,
  NavArrowDownSolid,
  NavArrowLeft,
  NavArrowLeftSolid,
  NavArrowRight,
  NavArrowRightSolid,
  NavArrowUp,
  NavArrowUpSolid,
  NumberedListLeft,
  OpenNewWindow,
  Page,
  Palette,
  PasteClipboard,
  Pause,
  PauseSolid,
  Pentagon,
  Play,
  PlaySolid,
  Plus,
  Redo,
  RefreshCircle,
  RefreshCircleSolid,
  RefreshDouble,
  Repeat,
  ScaleFrameEnlarge,
  Search,
  SelectWindow,
  Settings,
  ShareIos,
  SidebarCollapse,
  SkipNext,
  SkipPrev,
  Sort,
  SoundHigh,
  SoundOff,
  Sparks,
  Square,
  Star,
  StarSolid,
  Strikethrough,
  SunLight,
  Text,
  Trash,
  TrashSolid,
  Underline,
  Undo,
  Union,
  Upload,
  User,
  ViewGrid,
  ViewStructureUp,
  WarningCircle,
  WarningCircleSolid,
  WarningTriangle,
  Xmark,
  ZoomIn,
  ZoomOut,
} from 'iconoir-react'
import { type ComponentType, forwardRef, type ReactNode, type SVGProps } from 'react'

export type IconWeight = 'thin' | 'light' | 'regular' | 'bold' | 'fill' | 'duotone'
export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string
  weight?: IconWeight
  mirrored?: boolean
}
export type Icon = ComponentType<IconProps>

type IconoirIcon = typeof Home

const STROKE: Record<IconWeight, number> = { thin: 1.1, light: 1.3, regular: 1.85, bold: 2.2, fill: 2, duotone: 1.6 }

function make(regular: IconoirIcon, solid?: IconoirIcon): Icon {
  const Made = forwardRef<SVGSVGElement, IconProps>(function Made(
    { size = '1em', weight = 'regular', mirrored, style, ...rest },
    ref,
  ) {
    const Drawn = weight === 'fill' && solid ? solid : regular
    return (
      <Drawn
        ref={ref}
        width={size}
        height={size}
        strokeWidth={STROKE[weight]}
        style={mirrored ? { ...style, transform: 'scaleX(-1)' } : style}
        {...rest}
      />
    )
  })
  return Made as Icon
}

function makeSvg(content: ReactNode): Icon {
  const Made = forwardRef<SVGSVGElement, IconProps>(function Made(
    { size = '1em', weight = 'regular', mirrored, style, ...rest },
    ref,
  ) {
    return (
      <svg
        ref={ref}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={STROKE[weight]}
        strokeLinecap="round"
        strokeLinejoin="round"
        style={mirrored ? { ...style, transform: 'scaleX(-1)' } : style}
        {...rest}
      >
        {content}
      </svg>
    )
  })
  return Made as Icon
}

export const AlignLeftIcon = makeSvg(
  <>
    <path d="M4 4v16" />
    <rect x="7.5" y="6" width="12.5" height="4.5" rx="1.25" />
    <rect x="7.5" y="13.5" width="8.5" height="4.5" rx="1.25" />
  </>,
)
export const AlignCenterHorizontalIcon = makeSvg(
  <>
    <path d="M12 3v18" />
    <rect x="5" y="6" width="14" height="4.5" rx="1.25" />
    <rect x="7.5" y="13.5" width="9" height="4.5" rx="1.25" />
  </>,
)
export const AlignRightIcon = makeSvg(
  <>
    <path d="M20 4v16" />
    <rect x="4" y="6" width="12.5" height="4.5" rx="1.25" />
    <rect x="8" y="13.5" width="8.5" height="4.5" rx="1.25" />
  </>,
)
export const AlignTopIcon = makeSvg(
  <>
    <path d="M4 4h16" />
    <rect x="6" y="7.5" width="4.5" height="12.5" rx="1.25" />
    <rect x="13.5" y="7.5" width="4.5" height="8.5" rx="1.25" />
  </>,
)
export const AlignCenterVerticalIcon = makeSvg(
  <>
    <path d="M3 12h18" />
    <rect x="6" y="5" width="4.5" height="14" rx="1.25" />
    <rect x="13.5" y="7.5" width="4.5" height="9" rx="1.25" />
  </>,
)
export const AlignBottomIcon = makeSvg(
  <>
    <path d="M4 20h16" />
    <rect x="6" y="4" width="4.5" height="12.5" rx="1.25" />
    <rect x="13.5" y="8" width="4.5" height="8.5" rx="1.25" />
  </>,
)
export const ArchiveIcon = make(Archive)
export const ArrowArcLeftIcon = make(Undo)
export const ArrowArcRightIcon = make(Redo)
export const ArrowDownIcon = make(ArrowDown)
export const ArrowLeftIcon = make(ArrowLeft)
export const ArrowLineDownIcon = makeSvg(
  <>
    <path d="M5 19h14" />
    <path d="M12 5v10" />
    <path d="M8 11l4 4 4-4" />
  </>,
)
export const ArrowLineLeftIcon = makeSvg(
  <>
    <path d="M5 5v14" />
    <path d="M19 12H9" />
    <path d="M13 8l-4 4 4 4" />
  </>,
)
export const ArrowLineRightIcon = makeSvg(
  <>
    <path d="M19 5v14" />
    <path d="M5 12h10" />
    <path d="M11 8l4 4-4 4" />
  </>,
)
export const ArrowLineUpIcon = makeSvg(
  <>
    <path d="M5 5h14" />
    <path d="M12 19V9" />
    <path d="M8 13l4-4 4 4" />
  </>,
)
export const ArrowRightIcon = make(ArrowRight)
export const ArrowUpIcon = make(ArrowUp)
export const ArrowUpRightIcon = make(ArrowUpRight)
export const ArrowsClockwiseIcon = make(RefreshDouble)
export const ArrowsHorizontalIcon = make(ArrowSeparate)
export const ArrowsOutCardinalIcon = make(Drag, DragSolid)
export const ArrowsVerticalIcon = make(ArrowSeparateVertical)
export const AttachmentIcon = make(Attachment)
export const BookmarkSimpleIcon = make(Bookmark, BookmarkSolid)
export const BoundingBoxIcon = make(SelectWindow)
export const CameraIcon = make(Camera, CameraSolid)
export const CaretDownIcon = make(NavArrowDown, NavArrowDownSolid)
export const CaretLeftIcon = make(NavArrowLeft, NavArrowLeftSolid)
export const CaretRightIcon = make(NavArrowRight, NavArrowRightSolid)
export const CaretUpIcon = make(NavArrowUp, NavArrowUpSolid)
export const ChatBubbleIcon = make(ChatBubble)
export const CheckIcon = make(Check)
export const CircleIcon = make(Circle)
export const CircleNotchIcon = make(RefreshCircle, RefreshCircleSolid)
export const ClockIcon = make(Clock, ClockSolid)
export const CloudArrowUpIcon = make(CloudUpload)
export const CloudCheckIcon = make(CloudCheck)
export const CloudSlashIcon = make(CloudXmark)
export const CloudWarningIcon = makeSvg(
  <path d="M7.5 18H6a4.5 4.5 0 0 1-.4-9A6.6 6.6 0 0 1 18.5 10a4 4 0 1 1-.5 8h-1.5M12 11v4m0 3v.3" />,
)
export const ColumnsIcon = makeSvg(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16M15 4v16" />
  </>,
)
export const CopyIcon = make(Copy)
export const ClipboardIcon = make(PasteClipboard)
export const CornersOutIcon = make(ScaleFrameEnlarge)
export const CursorIcon = make(CursorPointer)
export const DotsSixVerticalIcon = makeSvg(
  <path d="M8 5h.1M16 5h.1M8 12h.1M16 12h.1M8 19h.1M16 19h.1" strokeWidth="3.75" />,
)
export const DotsThreeIcon = make(MoreHoriz)
export const DownloadSimpleIcon = make(Download)
export const ExcludeSquareIcon = make(Exclude)
export const EyeIcon = make(Eye, EyeSolid)
export const EyeSlashIcon = make(EyeClosed)
export const EyedropperIcon = make(ColorPicker)
export const FilesIcon = make(MultiplePages)
export const FlashIcon = make(Flash)
export const FlipHorizontalIcon = makeSvg(
  <>
    <path d="M12 4v16" strokeDasharray="2 2.5" />
    <path d="M9 7L4 17h5V7Z" fill="currentColor" fillOpacity="0.18" />
    <path d="M15 7l5 10h-5V7Z" />
  </>,
)
export const FlipVerticalIcon = makeSvg(
  <>
    <path d="M4 12h16" strokeDasharray="2 2.5" />
    <path d="M7 9L17 4v5H7Z" fill="currentColor" fillOpacity="0.18" />
    <path d="M7 15l10 5v-5H7Z" />
  </>,
)
export const FolderIcon = make(Folder)
export const FolderPlusIcon = make(FolderPlus)
export const FrameCornersIcon = make(FrameTool, FrameToolSolid)
export const GearSixIcon = make(Settings)
export const GlobeIcon = make(Globe)
export const HandIcon = make(DragHandGesture)
export const HashIcon = make(Hashtag)
export const HouseIcon = make(Home)
export const ImageIcon = make(MediaImage)
export const ImageSquareIcon = make(MediaImage)
export const ImagesIcon = make(MediaImageList)
export const InfoIcon = make(InfoCircle, InfoCircleSolid)
export const IntersectSquareIcon = make(Intersect)
export const KeyboardIcon = makeSvg(
  <>
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <path d="M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15.5h8" />
  </>,
)
export const LayoutIcon = make(ViewStructureUp)
export const LineSegmentIcon = makeSvg(<path d="M5 19 19 5M4 19h2M18 5h2" />)
export const LinkIcon = make(LinkGlyph)
export const OpenLinkIcon = make(OpenNewWindow)
export const ListBulletsIcon = make(List)
export const ListNumbersIcon = make(NumberedListLeft)
export const LockSimpleIcon = make(Lock)
export const LockSimpleOpenIcon = makeSvg(
  <>
    <rect x="4" y="10" width="16" height="11" rx="2" />
    <path d="M8 10V7a4 4 0 0 1 8 0m-4 8v2" />
  </>,
)
export const MagicWandIcon = make(MagicWand)
export const MailIcon = make(Mail)
export const MagnifyingGlassIcon = make(Search)
export const MessageIcon = make(Message)
export const MinusIcon = make(Minus)
export const PageIcon = make(Page)
export const PaintBucketIcon = make(FillColor, FillColorSolid)
export const PaletteIcon = make(Palette)
export const PenNibIcon = make(DesignNib, DesignNibSolid)
export const PencilSimpleIcon = make(EditPencil)
export const PentagonIcon = make(Pentagon)
export const PlusIcon = make(Plus)
export const RectangleIcon = makeSvg(<rect x="2.5" y="5.5" width="19" height="13" rx="1.5" />)
export const RowsIcon = makeSvg(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 9.3h18M3 14.7h18" />
  </>,
)
export const SelectionAllIcon = makeSvg(
  <>
    <path d="M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5" />
    <rect x="8" y="8" width="8" height="8" rx="1" />
  </>,
)
export const SelectionIcon = make(Frame)
export const ShapesIcon = makeSvg(
  <>
    <rect x="3" y="3" width="11" height="11" rx="1" />
    <circle cx="15.5" cy="15.5" r="6" fill="var(--card)" />
  </>,
)
export const ShareFatIcon = make(ShareIos)
export const ShuffleIcon = makeSvg(
  <path d="M3 6h3c5 0 7 12 12 12h3m-3-3 3 3-3 3M3 18h3q2 0 4-3.5m4-5Q16 6 18 6h3m-3-3 3 3-3 3" />,
)
export const SidebarCollapseIcon = make(SidebarCollapse)
export const SignOutIcon = make(LogOut)
export const SortListIcon = make(Sort)
export const SquareIcon = make(Square)
export const SquaresFourIcon = make(ViewGrid)
export const StackIcon = makeSvg(<path d="m2 7 10-5 10 5-10 5Zm0 5 10 5 10-5M2 17l10 5 10-5" />)
export const StarIcon = make(Star, StarSolid)
export const SubtractSquareIcon = makeSvg(
  <>
    <path d="M3 3h12v5H8v7H3Z" fill="currentColor" />
    <path d="M9 10v11h12V10Z" strokeDasharray="2 3" />
  </>,
)
export const TextAaIcon = makeSvg(
  <path d="m2 18 5-13 5 13M4 14h6m5-4c2-2 6-1 6 2v6m0-5h-3a2.6 2.6 0 1 0 0 5q2 0 3-2" />,
)
export const TextAlignCenterIcon = make(AlignCenter)
export const TextAlignJustifyIcon = make(AlignJustify)
export const TextAlignLeftIcon = make(AlignLeft)
export const TextAlignRightIcon = make(AlignRight)
export const TextBIcon = make(Bold)
export const TextItalicIcon = make(Italic)
export const TextLinesIcon = make(Menu)
export const TextStrikethroughIcon = make(Strikethrough)
export const TextTIcon = make(Text)
export const TextUnderlineIcon = make(Underline)
export const TrashIcon = make(Trash, TrashSolid)
export const UniteIcon = make(Union)
export const UniteSquareIcon = make(Union)
export const UploadSimpleIcon = make(Upload)
export const UserIcon = make(User)
export const WarningCircleIcon = make(WarningCircle, WarningCircleSolid)
export const WarningTriangleIcon = make(WarningTriangle)
export const MoonIcon = make(HalfMoon)
export const SunIcon = make(SunLight)
export const XIcon = make(Xmark)
export const PlayIcon = make(Play, PlaySolid)
export const PauseIcon = make(Pause, PauseSolid)
export const SkipPrevIcon = make(SkipPrev)
export const SkipNextIcon = make(SkipNext)
export const StepBackIcon = make(FastArrowLeft)
export const StepForwardIcon = make(FastArrowRight)
export const RepeatIcon = make(Repeat)
export const SparksIcon = make(Sparks)
export const KeyframeIcon = make(Keyframe)
export const TimelineIcon = makeSvg(
  <>
    <path d="M3.5 5.5h17" />
    <path d="M11 3.5v4" />
    <rect x="3.5" y="9.5" width="11.5" height="3.5" rx="1.25" />
    <rect x="9" y="15.5" width="11.5" height="3.5" rx="1.25" />
  </>,
)
export const EaseCurveIcon = make(EaseCurveControlPoints)
export const MediaVideoIcon = make(MediaVideo)
export const MusicNoteIcon = make(MusicDoubleNote)
export const SoundHighIcon = make(SoundHigh)
export const SoundOffIcon = make(SoundOff)
export const ZoomInIcon = make(ZoomIn)
export const ZoomOutIcon = make(ZoomOut)
