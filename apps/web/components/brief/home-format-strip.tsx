'use client'

import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { StudioArt } from '@/components/ui/studio-art.tsx'
import { sizeText, STUDIO_FORMATS, type StudioFormatId } from '@/lib/brief.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function HomeFormatStrip({
  selectedId,
  onSelect,
}: {
  selectedId: StudioFormatId | 'custom'
  onSelect: (id: StudioFormatId) => void
}) {
  const s = useMessages().home.studio
  return (
    <RadioGroup
      label={s.sizeHeading}
      value={selectedId === 'custom' ? undefined : selectedId}
      options={STUDIO_FORMATS.map(({ id }) => id)}
      onPick={onSelect}
      className="format-strip mt-9 grid w-full grid-cols-4 gap-2"
    >
      {STUDIO_FORMATS.map(({ id, width, height }) => (
        <Radio
          key={id}
          value={id}
          data-testid={`studio-format-${id}`}
          className="format-stamp flex cursor-pointer flex-col items-center gap-1 py-4 text-text"
        >
          <StudioArt kind={id} className="mb-1 size-16" />
          <span className="text-body font-semibold">{s.formats[id]}</span>
          <span dir="ltr" className="font-mono text-[0.78rem] text-muted">
            {id === 'print' ? s.printMeta : sizeText(width, height)}
          </span>
        </Radio>
      ))}
    </RadioGroup>
  )
}
