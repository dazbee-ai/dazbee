'use client'

// The app's icons, drawn from Iconoir. Each is named for what it shows and takes a size, a weight and
// mirrored: a weight picks the stroke, bold draws thicker, and fill draws Iconoir's solid icon where it
// has one.
import {
  AlignCenter,
  AlignHorizontalCenters,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlignVerticalCenters,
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
  CloudDesync,
  CloudUpload,
  CloudXmark,
  ColorPicker,
  CompAlignBottom,
  CompAlignLeft,
  CompAlignRight,
  CompAlignTop,
  Component,
  Copy,
  Cpu,
  CursorPointer,
  DesignNib,
  DesignNibSolid,
  DotsGrid3x3,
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
  Flip,
  Folder,
  FolderPlus,
  Frame,
  FrameSelect,
  FrameTool,
  FrameToolSolid,
  Globe,
  HalfMoon,
  Hashtag,
  Home,
  InfoCircle,
  InfoCircleSolid,
  Instagram,
  Intersect,
  Italic,
  KeyCommand,
  Keyframe,
  Keyframes,
  Laptop,
  Link as LinkGlyph,
  Linkedin,
  List,
  Lock,
  LockSlash,
  LogOut,
  MagicWand,
  Mail,
  MediaImage,
  MediaImageList,
  MediaVideo,
  Megaphone,
  Menu,
  Message,
  Minus,
  MinusSquareDashed,
  MoreHoriz,
  MultiplePages,
  MultiWindow,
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
  Shuffle,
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
  TableRows,
  Text,
  TextSize,
  Trash,
  TrashSolid,
  Underline,
  Undo,
  Union,
  Upload,
  User,
  ViewColumns3,
  ViewGrid,
  ViewStructureUp,
  WarningCircle,
  WarningCircleSolid,
  WarningTriangle,
  Xmark,
  ZoomIn,
  ZoomOut,
} from 'iconoir-react'
import { type ComponentType, type CSSProperties, forwardRef, type SVGProps } from 'react'

export type IconWeight = 'thin' | 'light' | 'regular' | 'bold' | 'fill' | 'duotone'
export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string
  weight?: IconWeight
  mirrored?: boolean
}
export type Icon = ComponentType<IconProps>

type IconoirIcon = typeof Home

const STROKE: Record<IconWeight, number> = { thin: 1.1, light: 1.3, regular: 1.85, bold: 2.2, fill: 2, duotone: 1.6 }

function make(regular: IconoirIcon, solid?: IconoirIcon, baseStyle?: CSSProperties): Icon {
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
        style={{ ...baseStyle, ...style, ...(mirrored && { transform: 'scaleX(-1)' }) }}
        {...rest}
      />
    )
  })
  return Made as Icon
}

export const AlignLeftIcon = make(CompAlignLeft)
export const AlignCenterHorizontalIcon = make(AlignHorizontalCenters)
export const AlignRightIcon = make(CompAlignRight)
export const AlignTopIcon = make(CompAlignTop)
export const AlignCenterVerticalIcon = make(AlignVerticalCenters)
export const AlignBottomIcon = make(CompAlignBottom)
export const ArchiveIcon = make(Archive)
export const ArrowArcLeftIcon = make(Undo)
export const ArrowArcRightIcon = make(Redo)
export const ArrowDownIcon = make(ArrowDown)
export const ArrowLeftIcon = make(ArrowLeft)
export const ArrowLineDownIcon = make(Download)
export const ArrowLineLeftIcon = make(Download, undefined, { rotate: '90deg' })
export const ArrowLineRightIcon = make(Download, undefined, { rotate: '-90deg' })
export const ArrowLineUpIcon = make(Download, undefined, { rotate: '180deg' })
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
export const CloudWarningIcon = make(CloudDesync)
export const ColumnsIcon = make(ViewColumns3)
export const CopyIcon = make(Copy)
export const ClipboardIcon = make(PasteClipboard)
export const CornersOutIcon = make(ScaleFrameEnlarge)
export const CpuIcon = make(Cpu)
export const CursorIcon = make(CursorPointer)
export const DotsSixVerticalIcon = make(DotsGrid3x3)
export const DotsThreeIcon = make(MoreHoriz)
export const DownloadSimpleIcon = make(Download)
export const ExcludeSquareIcon = make(Exclude)
export const EyeIcon = make(Eye, EyeSolid)
export const EyeSlashIcon = make(EyeClosed)
export const EyedropperIcon = make(ColorPicker)
export const FilesIcon = make(MultiplePages)
export const FlashIcon = make(Flash)
export const FlipHorizontalIcon = make(Flip)
export const FlipVerticalIcon = make(Flip, undefined, { rotate: '90deg' })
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
export const InstagramIcon = make(Instagram)
export const IntersectSquareIcon = make(Intersect)
export const KeyboardIcon = make(KeyCommand)
export const LaptopIcon = make(Laptop)
export const LayoutIcon = make(ViewStructureUp)
export const LineSegmentIcon = make(Minus, undefined, { rotate: '-45deg', scale: '1.5 1' })
export const LinkIcon = make(LinkGlyph)
export const LinkedinIcon = make(Linkedin)
export const OpenLinkIcon = make(OpenNewWindow)
export const ListBulletsIcon = make(List)
export const ListNumbersIcon = make(NumberedListLeft)
export const LockSimpleIcon = make(Lock)
export const LockSimpleOpenIcon = make(LockSlash)
export const MagicWandIcon = make(MagicWand)
export const MailIcon = make(Mail)
export const MegaphoneIcon = make(Megaphone)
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
export const RectangleIcon = make(Square, undefined, { scale: '1 0.7' })
export const RowsIcon = make(TableRows)
export const SelectionAllIcon = make(FrameSelect)
export const SelectionIcon = make(Frame)
export const ShapesIcon = make(Component)
export const ShareFatIcon = make(ShareIos)
export const ShuffleIcon = make(Shuffle)
export const SidebarCollapseIcon = make(SidebarCollapse)
export const SignOutIcon = make(LogOut)
export const SortListIcon = make(Sort)
export const SquareIcon = make(Square)
export const SquaresFourIcon = make(ViewGrid)
export const StackIcon = make(MultiWindow)
export const StarIcon = make(Star, StarSolid)
export const SubtractSquareIcon = make(MinusSquareDashed)
export const TextAaIcon = make(TextSize)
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
// Keep variable binding distinct from both the table and the preview grid.
export const VariableIcon = forwardRef<SVGSVGElement, IconProps>(function VariableIcon(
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
      style={{ ...style, ...(mirrored && { transform: 'scaleX(-1)' }) }}
      {...rest}
    >
      <path d="M7 3C2 3 7 12 2 12C7 12 2 21 7 21M17 3C22 3 17 12 22 12C17 12 22 21 17 21" />
      <path d="m9 9 6 6m0-6-6 6" />
    </svg>
  )
})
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
export const TimelineIcon = make(Keyframes)
export const EaseCurveIcon = make(EaseCurveControlPoints)
export const MediaVideoIcon = make(MediaVideo)
export const MusicNoteIcon = make(MusicDoubleNote)
export const SoundHighIcon = make(SoundHigh)
export const SoundOffIcon = make(SoundOff)
export const ZoomInIcon = make(ZoomIn)
export const ZoomOutIcon = make(ZoomOut)
