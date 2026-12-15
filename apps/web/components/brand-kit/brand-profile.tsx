'use client'

// The brand profile on the Brand kit page: what the scan learned of the brand, each field the person can correct in
// place. A text field saves when it loses focus; a list adds and removes its items. An edited field shows a reset,
// back to what the latest scan found. The voice isn't here: it has one home, the kit's voice. While the first scan
// runs, the fields' places shimmer; a Reviewer sees the fields with nothing to change.
import { type ReactNode, useState } from 'react'

import {
  type BrandProfile,
  PRODUCT_KINDS,
  type ProductKind,
  PROFILE_LIST_LIMITS,
  PROFILE_TEXT_LIMITS,
  type ProfileFieldName,
  profileValue,
} from '@dazbee/schema'

import { Field } from '@/components/ui/field.tsx'
import { ArrowArcLeftIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { DASHED_BUTTON, FOCUS_RING } from '@/components/ui/looks.ts'
import { Select } from '@/components/ui/select.tsx'
import { Skeleton } from '@/components/ui/skeleton.tsx'
import { Tooltip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { KIT_CARD } from './scan-status.tsx'

/** Stores the person's edit of a field, or drops it with `value` undefined; the reason when it wasn't stored. */
export type EditField = (field: ProfileFieldName, value: unknown) => Promise<string | null>

/** The text fields, the first across the card and the rest in two columns. */
const TEXT_FIELDS = ['oneLine', 'audience', 'positioning', 'look', 'loudness'] as const

/** The list fields, each a row of items. */
const LIST_FIELDS = [
  'pains',
  'productLines',
  'offersSeen',
  'adKinds',
  'dos',
  'donts',
  'devices',
  'finishWords',
] as const

type TextFieldName = (typeof TEXT_FIELDS)[number]
type ListFieldName = (typeof LIST_FIELDS)[number]

/** A list field's items as words, each with what the chip's tooltip says of it. */
function itemsOf(profile: BrandProfile, field: ListFieldName): { text: string; note?: string }[] {
  if (field === 'productLines')
    return profileValue(profile, field).map((line) => ({ text: line.name, note: line.kind }))
  if (field === 'adKinds')
    return profileValue(profile, field).map((kind) => ({
      text: kind.name,
      note: [kind.look, kind.when].filter(Boolean).join(' · '),
    }))
  return profileValue(profile, field).map((text) => ({ text }))
}

export function BrandProfileCard({
  profile,
  edit,
  scanning = false,
}: {
  /** The profile, or null before a scan wrote one. */
  profile: BrandProfile | null
  /** Saves a change; left out for a member who may only view the profile. */
  edit?: EditField | undefined
  /** Whether a scan is running, so a profile still to come shows where it will be. */
  scanning?: boolean
}) {
  const t = useMessages().library.kitPage.profile
  if (!profile) return scanning ? <ProfileShimmer title={t.title} /> : null
  return (
    <section aria-labelledby="kit-profile" data-testid="brand-profile" className={cn(KIT_CARD, 'rise gap-5')}>
      <h3 id="kit-profile" className="text-ctl-lg font-semibold text-text">
        {t.title}
      </h3>
      <TextField profile={profile} field="oneLine" edit={edit} lead />
      <div className="grid gap-x-4 gap-y-5 md:grid-cols-2">
        {TEXT_FIELDS.slice(1).map((field) => (
          <TextField key={field} profile={profile} field={field} edit={edit} />
        ))}
      </div>
      <dl className="flex flex-col divide-y divide-line border-t border-line">
        {LIST_FIELDS.map((field) => (
          <ListField key={field} profile={profile} field={field} edit={edit} />
        ))}
      </dl>
    </section>
  )
}

/** Where the profile will be, its fields shimmering, while the first scan writes it. */
function ProfileShimmer({ title }: { title: string }) {
  return (
    <section aria-busy="true" aria-label={title} className={cn(KIT_CARD, 'gap-5')}>
      <h3 className="text-ctl-lg font-semibold text-subtle">{title}</h3>
      <Skeleton className="h-12 w-full rounded-xl" />
      <div className="grid gap-4 md:grid-cols-2">
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} className="h-24 rounded-xl" />
        ))}
      </div>
    </section>
  )
}

/** A field's label, with a reset beside it when the person edited the field. */
function FieldLabel({
  profile,
  field,
  edit,
  htmlFor,
  children,
}: {
  profile: BrandProfile
  field: ProfileFieldName
  edit: EditField | undefined
  htmlFor?: string | undefined
  children: ReactNode
}) {
  const t = useMessages().library.kitPage.profile
  const edited = profile[field].edited !== undefined
  return (
    <div className="flex h-7 items-center gap-1">
      <label htmlFor={htmlFor} className="text-label text-muted">
        {children}
      </label>
      {edit && edited && (
        <Tooltip label={t.reset}>
          <button
            type="button"
            aria-label={`${t.reset}: ${t.fields[field]}`}
            data-testid={`reset-${field}`}
            onClick={() => void edit(field, undefined)}
            className={cn(
              'grid size-7 cursor-pointer place-items-center rounded-full text-subtle hover:bg-hover hover:text-text',
              FOCUS_RING,
            )}
          >
            <ArrowArcLeftIcon size={14} aria-hidden />
          </button>
        </Tooltip>
      )}
    </div>
  )
}

/** A text field: its words, edited in place and saved as it loses focus. */
function TextField({
  profile,
  field,
  edit,
  lead = false,
}: {
  profile: BrandProfile
  field: TextFieldName
  edit: EditField | undefined
  /** The brand in one line, set larger across the card. */
  lead?: boolean
}) {
  const t = useMessages().library.kitPage.profile
  const value = profileValue(profile, field)
  const [error, setError] = useState<string | null>(null)
  // What the field shows: the stored value, until the person types; a new stored value shows unless they are typing.
  const [draft, setDraft] = useState(value)
  const [typing, setTyping] = useState(false)
  const [shown, setShown] = useState(value)
  if (value !== shown && !typing) {
    setShown(value)
    setDraft(value)
  }
  const id = `profile-${field}`
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <FieldLabel profile={profile} field={field} edit={edit} htmlFor={edit ? id : undefined}>
        {t.fields[field]}
      </FieldLabel>
      {edit ? (
        <textarea
          id={id}
          name={field}
          value={draft}
          maxLength={PROFILE_TEXT_LIMITS[field]}
          rows={lead ? 1 : 3}
          onFocus={() => setTyping(true)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => {
            setTyping(false)
            const next = e.target.value.trim()
            if (next === value) return
            void edit(field, next).then((reason) => setError(reason && format(t.saveFailed, { reason })))
          }}
          className={cn(
            'min-h-0 resize-none rounded-xl border border-line bg-bg px-3.5 py-2.5 leading-relaxed text-text [field-sizing:content] placeholder:text-subtle hover:border-line-strong focus:border-accent focus:outline-none',
            lead ? 'text-lead font-medium' : 'text-body',
          )}
        />
      ) : (
        <p className={cn('leading-relaxed text-text', lead ? 'text-lead font-medium' : 'text-body')}>{value}</p>
      )}
      {error && (
        <p role="alert" className="text-tiny text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

/** A list field: its items as chips, each removable, and an Add that takes a new one in place. */
function ListField({
  profile,
  field,
  edit,
}: {
  profile: BrandProfile
  field: ListFieldName
  edit: EditField | undefined
}) {
  const t = useMessages().library.kitPage.profile
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const items = itemsOf(profile, field)
  const save = (value: unknown) =>
    edit && void edit(field, value).then((reason) => setError(reason && format(t.saveFailed, { reason })))
  const remove = (at: number) => save(profileValue(profile, field).filter((_, i) => i !== at))
  const add = (text: string, kind: ProductKind) => {
    const value = profileValue(profile, field)
    if (field === 'productLines') save([...profileValue(profile, field), { name: text, kind }])
    else if (field === 'adKinds') save([...profileValue(profile, field), { name: text, look: '', when: '' }])
    else save([...(value as string[]), text])
  }
  const full = items.length >= PROFILE_LIST_LIMITS[field]
  if (!edit && items.length === 0) return null
  return (
    <div className="grid gap-x-4 gap-y-2 py-3 md:grid-cols-[11rem_1fr]">
      <dt className="flex min-h-7 items-center">
        <FieldLabel profile={profile} field={field} edit={edit}>
          {t.fields[field]}
        </FieldLabel>
      </dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-1.5">
        {items.map((item, i) => (
          <Chip
            key={`${i}-${item.text}`}
            text={item.text}
            note={field === 'productLines' ? t.kinds[item.note as ProductKind] : item.note}
            onRemove={edit ? () => remove(i) : undefined}
          />
        ))}
        {edit &&
          !full &&
          (adding ? (
            <AddItem
              field={field}
              onAdd={(text, kind) => {
                add(text, kind)
                setAdding(false)
              }}
              onCancel={() => setAdding(false)}
            />
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className={cn(DASHED_BUTTON, 'h-8 rounded-full px-3 text-small')}
            >
              <PlusIcon size={13} aria-hidden />
              {t.add}
            </button>
          ))}
        {error && (
          <p role="alert" className="w-full text-tiny text-danger">
            {error}
          </p>
        )}
      </dd>
    </div>
  )
}

/** One item of a list: its words, what it notes in a tooltip, and a remove. */
function Chip({
  text,
  note,
  onRemove,
}: {
  text: string
  note?: string | undefined
  onRemove?: (() => void) | undefined
}) {
  const t = useMessages().library.kitPage.profile
  const words = (
    <span className="min-w-0 truncate">
      {text}
      {note && <span className="text-muted"> · {note}</span>}
    </span>
  )
  return (
    <span className="inline-flex h-8 max-w-full items-center gap-1 rounded-full border border-line bg-bg ps-3 pe-1 text-small text-text">
      {words}
      {onRemove ? (
        <button
          type="button"
          aria-label={format(t.remove, { item: text })}
          onClick={onRemove}
          className={cn(
            'grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-subtle hover:bg-hover hover:text-text',
            FOCUS_RING,
          )}
        >
          <XIcon size={12} aria-hidden />
        </button>
      ) : (
        <span className="w-2" />
      )}
    </span>
  )
}

/** A new item typed in place: Enter adds it, Escape or leaving it empty cancels. A product line also takes a kind. */
function AddItem({
  field,
  onAdd,
  onCancel,
}: {
  field: ListFieldName
  onAdd: (text: string, kind: ProductKind) => void
  onCancel: () => void
}) {
  const t = useMessages().library.kitPage.profile
  const [text, setText] = useState('')
  const [kind, setKind] = useState<ProductKind>('physical')
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (text.trim()) onAdd(text.trim(), kind)
        else onCancel()
      }}
    >
      <Field
        autoFocus
        name={`add-${field}`}
        aria-label={`${t.add}: ${t.fields[field]}`}
        maxLength={
          field === 'productLines' || field === 'adKinds' ? PROFILE_TEXT_LIMITS.name : PROFILE_TEXT_LIMITS.item
        }
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
        onBlur={(e) => {
          if (!text.trim() && !e.currentTarget.form?.contains(e.relatedTarget)) onCancel()
        }}
        className="h-8 w-56 rounded-full px-3 text-small"
      />
      {field === 'productLines' && (
        <Select
          name="kind"
          label={t.kind}
          value={kind}
          onChange={(value) => setKind(value as ProductKind)}
          options={PRODUCT_KINDS.map((k) => ({ value: k, label: t.kinds[k] }))}
          className="h-8 rounded-full px-3 text-small"
        />
      )}
    </form>
  )
}
