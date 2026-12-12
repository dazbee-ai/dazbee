export {
  cubicBezier,
  type CurveSample,
  evalEase,
  evalSpring,
  sampleEaseCurve,
  springFromBounce,
  type SpringParams,
} from './animation/eases.ts'
export {
  evaluateClipPreview,
  evaluateFrame,
  evaluateLayer,
  isActiveAt,
  settledTimeOf,
  type TextSplitCache,
} from './animation/evaluator.ts'
export {
  buildPathLut,
  type PathLut,
  type PathPointPose,
  type PathSample,
  samplePath,
  splitCubicSegment,
} from './animation/motion-path.ts'
export {
  type ClipRevealPose,
  type EvaluationMode,
  type FramePose,
  type GlyphPose,
  identityGlyphPose,
  identityPose,
  isIdentityPose,
  type LayerPose,
  mergeGlyphPose,
  requiresContentRedraw,
  type TextUnitRange,
} from './animation/pose.ts'
export {
  CHOREOGRAPHY_STYLES,
  type ClipPoseDelta,
  ENTER_STYLES,
  enterOriginVector,
  EXIT_STYLES,
  exitDestinationVector,
  LOOP_STYLES,
  type StyleMeta,
} from './animation/presets.ts'
export { splitTextUnits, staggerOffsets, unitIndexForOffset } from './animation/stagger.ts'
export { imageColorMatrix, LUMA, type ColorMatrix } from './draw/adjust.ts'
export { drawFrame, drawLayers, drawScene } from './draw/draw.ts'
export { imageBeyond, type ImageBeyond, imagePlacement, imageRect, radialRadius } from './draw/paint.ts'
export { cornerAt, drawnAtCorner, drawnRadii, oneRadiusLimit, type Radii, shapePoints } from './draw/corners.ts'
export { outlineOf } from './draw/paths.ts'
export { layerReach } from './draw/reach.ts'
export { drawVectorFrame, type VectorTarget } from './draw/vector.ts'
export { applyLayout, gridCells, type MeasureText } from './layout.ts'
export { layerPictures, type LayerPictures } from './pictures.ts'
export { lru } from './lru.ts'
export {
  type ImageSize,
  imageSizeOf,
  makeResources,
  resourceCache,
  type ResourceBytes,
  type ResourceCache,
  type Resources,
} from './resources.ts'
export { render, sceneMemo, type Scene, type SceneLayer, type SceneMemo } from './scene.ts'
export {
  renderEncodedAt,
  renderFrameAt,
  renderFrameSequence,
  renderVectorAt,
  type SequenceFrame,
  type SequenceOptions,
  type SnapshotAtOptions,
} from './animation-seam.ts'
export {
  drawDesign,
  type EncodeOptions,
  type Pixels,
  renderDesign,
  renderEncoded,
  renderPixels,
  renderVector,
  type Rendered,
  type VectorOptions,
} from './seam.ts'
export { drawnFamilies } from './text/families.ts'
export {
  caretAt,
  type CaretLine,
  type CaretPlace,
  caretPosition,
  compositionLines,
  rangeEdge,
  selectionBoxes,
  straightLayout,
  type SelectionBox,
  type UnderLine,
  visualStep,
} from './text/caret.ts'
export { movesLetters } from './text/bounce.ts'
export { paragraphCache, type ParagraphCache, textMeasure } from './text/cache.ts'
export { shadedColour } from './text/extrusion.ts'
export { layoutText, type TextBlock, type TextLayout } from './text/layout.ts'
export { missingGraphemes } from './text/missing.ts'
export { inTurned, letterBoxes, type TurnedRect } from './text/placed-glyphs.ts'
export {
  type GlyphXform,
  inPlace,
  type PlaceGlyph,
  type PlacedLine,
  type PlacedRun,
  placeLetters,
  type Placement,
  placedBounds,
  straightBounds,
} from './text/placed.ts'
