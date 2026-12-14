import {
  ClockIcon,
  FolderIcon,
  HouseIcon,
  ImagesIcon,
  PageIcon,
  PaletteIcon,
  SquaresFourIcon,
  StackIcon,
} from './icons.tsx'

const marks = {
  home: HouseIcon,
  projects: FolderIcon,
  templates: SquaresFourIcon,
  assets: ImagesIcon,
  brand: PaletteIcon,
  layers: StackIcon,
  pages: PageIcon,
  versions: ClockIcon,
}
export type NavigationMark = keyof typeof marks

export function NavigationIcon({ name }: { name: NavigationMark }) {
  const Mark = marks[name]
  return <Mark aria-hidden size={22} className="shrink-0" />
}
