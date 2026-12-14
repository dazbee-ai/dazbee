// Only the editor's device-copy notice uses Daz.
export type MascotPose = 'offline'

export function Mascot({ pose }: { pose: MascotPose }) {
  return (
    <img
      src={`/mascot/${pose}.svg`}
      alt=""
      aria-hidden
      width={48}
      height={48}
      draggable={false}
      loading="lazy"
      data-pose={pose}
      className="mascot-bob shrink-0 select-none"
    />
  )
}
