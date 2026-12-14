import { coverPaths } from '@/lib/cover-art.ts'

import type { ProjectMotif } from './project-motifs.ts'

export function ProjectCover({ motif }: { motif: ProjectMotif }) {
  return (
    <svg
      aria-hidden="true"
      data-art={motif}
      viewBox="0 0 160 96"
      preserveAspectRatio="xMidYMid slice"
      className="size-full"
      fill="none"
      stroke="#171310"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {coverPaths(motif).map((path, i) => (
        <path key={i} {...path} />
      ))}
    </svg>
  )
}
