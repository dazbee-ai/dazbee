import { describe, expect, it, vi } from 'vitest'

import type { Session } from '@dazbee/doc'
import { type Point, readImageHeader } from '@dazbee/schema'
import { hugePath, NESTED_BLURS } from '@dazbee/svg/test-hostile-files'

import type { Spot } from './canvas/view.ts'
import type { ClipboardFile } from './clipboard.ts'
import type { EditorPlaceSvg } from './place-svg.ts'
import { idsOf, pairsIn } from './selection.ts'
import { BLUE, harness, PHOTO, RED, SVG } from './test-place.ts'
import { photoSvg, uploader } from './test-place-svg.ts'
import type { PlacedAsset } from './tools.ts'

describe('place', () => {
  describe('editorPlace', () => {
    describe('dropTarget and imageTarget', () => {
      it('outlines the shape or box an image dragged over the stage would go into', () => {
        const { place, square, log, stage } = harness()
        expect(place.imageTarget(stage(square, 150, 150))).toBe('a')
        expect(place.dropTarget()).toEqual({ id: 'a', frameId: square.id })
        expect(place.imageTarget(stage(square, 160, 160))).toBe('a')
        expect(log).toEqual(['overlay'])
        expect(place.imageTarget(stage(square, 380, 780))).toBe('box')
        expect(place.imageTarget(null)).toBeNull()
        expect(place.dropTarget()).toBeNull()
        expect(log).toEqual(['overlay', 'overlay', 'overlay'])
      })

      it('finds none over text, a line, a layer whose style is locked or empty space', () => {
        const { place, square, stage } = harness()
        expect(place.imageTarget(stage(square, 750, 110))).toBeNull()
        expect(place.imageTarget(stage(square, 550, 150))).toBeNull()
        expect(place.imageTarget(stage(square, 350, 150))).toBeNull()
        expect(place.imageTarget(stage(square, 900, 900))).toBeNull()
      })
    })

    describe('placeImage', () => {
      it('places an image centred on a stage point, selected, with the select tool back', () => {
        const { place, session, selection, square, boxOf, stage } = harness()
        const id = place.placeImage(PHOTO, stage(square, 500, 500))
        expect(session.design().nodes[id ?? '']?.props).toMatchObject({
          fills: [{ type: 'image', assetId: 'photo', fit: 'fill' }],
        })
        expect(boxOf(id ?? '')).toEqual({ x: 300, y: 400, width: 400, height: 200 })
        expect(selection.current()).toEqual(pairsIn(square.id, [id ?? '']))
      })

      it('places the brand’s logo as a logo whose picture follows the brand, in one undo step', () => {
        const { place, session, square, stage } = harness()
        const id = place.placeImage(PHOTO, stage(square, 500, 500), { logo: { name: 'Logo' } }) ?? ''
        expect(session.design().nodes[id]).toMatchObject({
          name: 'Logo',
          role: 'logo',
          bindings: { image: 'brand:logo' },
          props: { fills: [{ type: 'image', assetId: 'photo' }] },
        })
        session.undo()
        expect(session.design().nodes[id]).toBeUndefined()
        expect(session.canUndo()).toBe(false)
      })

      it('places nothing off every frame, and in the middle of the frame in view with no point', () => {
        const { place, selection, wide } = harness()
        expect(place.placeImage(PHOTO, { x: -500, y: -500 })).toBeNull()
        const id = place.placeImage(PHOTO)
        expect(selection.current()).toEqual(pairsIn(wide.id, [id ?? '']))
      })

      it('with no point, goes in the picked frame, not the one in the middle of the view', () => {
        const { place, selection, square } = harness()
        selection.pickFrame(square.id)
        const id = place.placeImage(PHOTO)
        expect(selection.current()).toEqual(pairsIn(square.id, [id ?? '']))
      })

      it('with no point, goes in the frame of the layer selected, off the middle of the view', () => {
        const { place, selection, square } = harness()
        selection.select(['a'], square.id)
        const id = place.placeImage(PHOTO)
        expect(selection.current()).toEqual(pairsIn(square.id, [id ?? '']))
      })
    })

    describe('fillWithImage', () => {
      it("puts the image on top of the layer's fills, as one undo step, selected in its frame; its copy keeps its own", () => {
        const { place, session, selection, wide, fillsOf, stage } = harness()
        expect(place.imageTarget(stage(wide, 150, 150))).toBe('wide-a')
        expect(place.fillWithImage('wide-a', PHOTO)).toBe(true)
        const image = { type: 'image', assetId: 'photo', fit: 'fill', opacity: 1 }
        expect(fillsOf('wide-a')).toEqual([BLUE, image])
        expect(fillsOf('a')).toEqual([RED])
        expect(selection.current()).toEqual(pairsIn(wide.id, ['wide-a']))
        expect(place.dropTarget()).toBeNull()
        session.undo()
        expect(fillsOf('wide-a')).toEqual([BLUE])
      })

      it('can’t fill a layer whose style is locked', () => {
        const { place, session } = harness()
        expect(place.fillWithImage('styled', PHOTO)).toBe(false)
        expect(session.canUndo()).toBe(false)
      })

      it('selects the layer in its own frame when it was dropped nowhere', () => {
        const { place, selection, square } = harness()
        place.fillWithImage('inside', PHOTO)
        expect(selection.current()).toEqual(pairsIn(square.id, ['inside']))
      })
    })
  })
})

describe('place-images', () => {
  function png(width: number, height: number) {
    const bytes = new Uint8Array(33)
    const view = new DataView(bytes.buffer)
    view.setUint32(0, 0x89504e47)
    view.setUint32(4, 0x0d0a1a0a)
    view.setUint32(8, 13)
    bytes.set([73, 72, 68, 82], 12)
    view.setUint32(16, width)
    view.setUint32(20, height)
    return bytes
  }
  /** The first bytes of a JPEG of this size: its start, then a start-of-frame that says the size. */
  function jpeg(width: number, height: number) {
    return new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 0])
  }
  /** A file on the clipboard with these bytes, which logs each time its bytes are read. */
  function fileOf(log: string[], name: string, type: string, bytes: Uint8Array): ClipboardFile {
    return {
      name,
      type,
      text: () => Promise.resolve(''),
      bytes: () => {
        log.push(`bytes of ${name}`)
        return Promise.resolve(bytes)
      },
    }
  }
  /**
   * An uploader that records each picture it is sent and answers with an asset of the size its header
   * says, named as sent, `asset-<name>` with dashes for spaces; the names in `fail` don't upload.
   */
  function uploader(fail: string[] = []) {
    const calls: { type: string; name: string }[] = []
    const upload = async (bytes: Uint8Array, type: string, name: string): Promise<PlacedAsset> => {
      calls.push({ type, name })
      if (fail.includes(name)) throw new Error('no connection')
      const header = readImageHeader(bytes)
      return { id: `asset-${name.replaceAll(' ', '-')}`, name, width: header?.width ?? 0, height: header?.height ?? 0 }
    }
    return { calls, upload }
  }
  /** A layer's box. */
  const boxOf = (props: unknown) => {
    const { x, y, width, height } = props as { x: number; y: number; width: number; height: number }
    return { x, y, width, height }
  }

  describe('editorPlaceImages', () => {
    describe('takes', () => {
      it('takes files where one claims to be an image other than SVG, with an uploader only', () => {
        const log: string[] = []
        const photo = fileOf(log, 'photo.png', 'image/png', png(10, 10))
        const notes = fileOf(log, 'notes.pdf', 'application/pdf', new Uint8Array())
        const logo = fileOf(log, 'logo.svg', 'image/svg+xml', new Uint8Array())
        const { images } = harness(false, { upload: uploader().upload })
        expect(images.takes([notes, photo])).toBe(true)
        expect(images.takes([notes, logo])).toBe(false)
        expect(harness().images.takes([photo])).toBe(false)
        expect(log).toEqual([])
      })
    })

    describe('paste', () => {
      it('reads a pasted PNG by its header, uploads it once named after its file and places it at its own size, centred in the frame in view, selected, as one undo step called paste', async () => {
        const uploads = uploader()
        const { place, session, selection, wide, log } = harness(false, { upload: uploads.upload })
        expect(
          place.paste({ text: 'photo.png', files: [fileOf(log, 'photo.png', 'image/png', png(400, 200))] }, () => null),
        ).toBe(true)
        await vi.waitFor(() => expect(idsOf(selection.current())).toHaveLength(1))
        const [id = ''] = idsOf(selection.current())
        expect(uploads.calls).toEqual([{ type: 'image/png', name: 'photo' }])
        expect(session.design().nodes[id]).toMatchObject({
          type: 'graphic',
          parentId: wide.id,
          name: 'photo',
          props: { fills: [{ type: 'image', assetId: 'asset-photo' }] },
        })
        expect(boxOf(session.design().nodes[id]?.props)).toEqual({ x: 400, y: 214, width: 400, height: 200 })
        expect(log).toEqual(['bytes of photo.png', 'uploading 1', 'uploading 0', 'tool select'])
        expect(session.undoName()).toBe('paste')
        session.undo()
        expect(session.design().nodes[id]).toBeUndefined()
        expect(session.canUndo()).toBe(false)
      })

      it('scales a picture larger than half the frame down to that, and uploads by the type its header says, a browser’s copied picture named Pasted image', async () => {
        const uploads = uploader()
        const { place, session, selection, log } = harness(false, { upload: uploads.upload })
        place.paste({ files: [fileOf(log, 'image.png', 'image/png', jpeg(2400, 1200))] }, () => null)
        await vi.waitFor(() => expect(idsOf(selection.current())).toHaveLength(1))
        const [id = ''] = idsOf(selection.current())
        expect(uploads.calls).toEqual([{ type: 'image/jpeg', name: 'Pasted image' }])
        expect(boxOf(session.design().nodes[id]?.props)).toEqual({ x: 300, y: 164, width: 600, height: 300 })
      })

      it('fills the one selected layer that takes an image, as one undo step, and places a new layer centred on the pointer after Mod+Shift+V', async () => {
        const { place, session, selection, square, stage, fillsOf, log } = harness(false, { upload: uploader().upload })
        selection.select(['a'], square.id)
        place.paste({ files: [fileOf(log, 'photo.png', 'image/png', png(40, 20))] }, () => null)
        await vi.waitFor(() => expect(fillsOf('a')).toHaveLength(2))
        expect(fillsOf('a')).toMatchObject([{ type: 'solid' }, { type: 'image', assetId: 'asset-photo' }])
        // Selected in its own frame, though the frame in view, where a new layer would go, is the wide one.
        expect(selection.current()).toEqual([{ id: 'a', frameId: square.id }])
        expect(session.undoName()).toBe('paste')
        place.aimPaste(true)
        place.paste({ files: [fileOf(log, 'photo.png', 'image/png', png(40, 20))] }, () => stage(square, 600, 600))
        await vi.waitFor(() => expect(idsOf(selection.current())).not.toEqual(['a']))
        const [id = ''] = idsOf(selection.current())
        expect(boxOf(session.design().nodes[id]?.props)).toEqual({ x: 580, y: 590, width: 40, height: 20 })
      })

      it('tells the files whose header is no image it draws, or that didn’t upload, and places the rest', async () => {
        const uploads = uploader(['fail'])
        const { place, session, selection, log } = harness(false, { upload: uploads.upload })
        const files = [
          fileOf(log, 'notes.png', 'image/png', new TextEncoder().encode('not a picture at all, only words')),
          fileOf(log, 'moving.gif', 'image/gif', new TextEncoder().encode('GIF89a and the rest of it')),
          fileOf(log, 'huge.png', 'image/png', png(20_000, 20)),
          fileOf(log, 'fail.png', 'image/png', png(10, 10)),
          fileOf(log, 'fine.png', 'image/png', png(10, 10)),
        ]
        place.paste({ files }, () => null)
        await vi.waitFor(() => expect(idsOf(selection.current())).toHaveLength(1))
        expect(uploads.calls.map((call) => call.name)).toEqual(['fail', 'fine'])
        expect(log).toContain('imagesNotPasted notes.png moving.gif huge.png fail.png')
        expect(session.design().nodes[idsOf(selection.current())[0] ?? '']?.name).toBe('fine')
      })

      it('reads and uploads nothing in a tab that may only view the design, and says View only', async () => {
        const uploads = uploader()
        const { place, session, log } = harness(false, { upload: uploads.upload, readOnly: () => true })
        expect(place.paste({ files: [fileOf(log, 'photo.png', 'image/png', png(40, 20))] }, () => null)).toBe(true)
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(log).toEqual(['viewOnly'])
        expect(uploads.calls).toEqual([])
        expect(session.canUndo()).toBe(false)
      })
    })
  })
})

describe('place-svg', () => {
  async function placed(svg: EditorPlaceSvg, text: string, name: string, where?: Point | Spot) {
    const read = await svg.readSvg(text, name, where)
    return read && svg.placeSvg(read)
  }

  /** The assets the image fills of the design name, in the order of its layers. */
  function imageAssets(session: Session) {
    return Object.values(session.design().nodes).flatMap((node) =>
      'fills' in node.props ? (node.props.fills ?? []).flatMap((f) => (f.type === 'image' ? [f.assetId] : [])) : [],
    )
  }

  describe('editorPlaceSvg', () => {
    describe('placeSvg', () => {
      it('places a file as a group centred on a spot, selected, with the select tool back', async () => {
        const { svg, session, selection, square, boxOf, log } = harness()
        const id = await placed(svg, SVG, 'Logo', { frameId: square.id, x: 500, y: 500 })
        expect(id).not.toBeNull()
        expect(session.design().nodes[id ?? '']).toMatchObject({ type: 'group', name: 'Logo', parentId: 'sq' })
        expect(boxOf(id ?? '')).toEqual({ x: 450, y: 475, width: 100, height: 50 })
        expect(selection.current()).toEqual(pairsIn(square.id, [id ?? '']))
        expect(log).toEqual(['typing stop', 'tool select'])
      })

      it('scales a file larger than 60% of the frame’s shorter side down to that, its layers with it, centred the same way', async () => {
        const { svg, session, square, boxOf } = harness()
        const wide =
          '<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1000"><rect id="Wide" width="2000" height="1000"/></svg>'
        const id = (await placed(svg, wide, 'SVG', { frameId: square.id, x: 540, y: 540 })) ?? ''
        expect(boxOf(id)).toEqual({ x: 216, y: 378, width: 648, height: 324 })
        const [inside = ''] = Object.keys(session.design().nodes).filter(
          (n) => session.design().nodes[n]?.parentId === id,
        )
        expect(session.design().nodes[inside]?.name).toBe('Wide')
        expect(boxOf(inside)).toEqual({ x: 216, y: 378, width: 648, height: 324 })
      })

      it('refuses 50 nested blurs and one path of 630,000 points as it refuses a file it can’t read, placing nothing', async () => {
        const { svg, session, log } = harness()
        for (const file of [NESTED_BLURS, hugePath()]) expect(await svg.readSvg(file, 'Hostile')).toBeNull()
        expect(log).toEqual(['svgUnreadable', 'svgUnreadable'])
        expect(session.canUndo()).toBe(false)
      })
    })

    describe('readSvg with an uploader', () => {
      it('uploads each distinct picture once, at most 4 at a time, named after the file and its layer, then places it all as one undo step whose fills name the uploaded assets', async () => {
        const uploads = uploader({ hold: true })
        const { svg, session, square, log } = harness(false, { upload: uploads.upload })
        // Six pictures, the first shown twice.
        const reading = svg.readSvg(photoSvg(6, { twice: true }), 'Card', { frameId: square.id, x: 500, y: 500 })
        await vi.waitFor(() => expect(uploads.calls).toHaveLength(4))
        expect(log).toEqual(['uploading 6'])
        expect(session.canUndo()).toBe(false)
        uploads.release()
        const read = await reading
        expect(uploads.calls).toEqual(
          [1, 2, 3, 4, 5, 6].map((n) => ({ type: 'image/png', name: `Photo ${n} · Card`, bytes: 33 })),
        )
        expect(uploads.most()).toBe(4)
        expect(log).toEqual(['uploading 6', 'uploading 0'])

        const id = read && svg.placeSvg(read)
        expect(id).not.toBeNull()
        const assets = ['asset-1', 'asset-2', 'asset-3', 'asset-4', 'asset-5', 'asset-6', 'asset-1']
        expect(imageAssets(session)).toEqual(assets)
        expect(JSON.stringify(session.design().nodes)).not.toContain('svg-image-')
        expect(log).toEqual(['uploading 6', 'uploading 0', 'typing stop', 'tool select'])
        // One undo takes the file away, uploads and all placed; one redo puts it back.
        session.undo()
        expect(session.design().nodes[id ?? '']).toBeUndefined()
        expect(session.canUndo()).toBe(false)
        session.redo()
        expect(imageAssets(session)).toEqual(assets)
      })

      it('uploads only the pictures a layer can show, and says a GIF was left out', async () => {
        const uploads = uploader()
        const { svg, session, square, log } = harness(false, { upload: uploads.upload })
        await placed(svg, photoSvg(1, { gif: true }), 'Card', { frameId: square.id, x: 500, y: 500 })
        expect(uploads.calls.map((c) => c.name)).toEqual(['Photo 1 · Card'])
        expect(imageAssets(session)).toEqual(['asset-1'])
        expect(log).toEqual(['uploading 1', 'uploading 0', 'typing stop', 'tool select', 'svgLeftOut image'])
      })
    })
  })
})
