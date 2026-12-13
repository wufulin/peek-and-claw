// Pixel sizes for the two WebGL passes, plus the horizontal travel of the
// virtual glass in cabinet centimetres. The physics world never changes size.
export function cabinetViewport(
  width: number, height: number, frameWidth: number, frameHeight: number, racing: boolean
) {
  const portrait = width / height < 0.94;
  const deck = Math.round(portrait
    ? Math.min(width * 0.4, Math.max(112, height * 0.17))
    : Math.min(height * 0.22, Math.max(116, height * 0.205)));
  const header = portrait
    ? racing ? Math.min(230, Math.round(height * 0.3)) : Math.round(Math.min(150, Math.max(88, height * 0.15)))
    : 0;
  const glass = Math.max(1, Math.min(height - deck - header,
    Math.floor(width * (portrait ? 1.58 : frameHeight / frameWidth))));
  const bay = Math.min(width, Math.round(glass * frameWidth / frameHeight));
  const windowWidth = frameHeight * width / glass;
  // At the outer stops the bezel lines up with the cabinet wall.
  const travel = Math.max(0, (frameWidth - windowWidth) * 0.46);
  return { deck, glass, bay, sky: height - deck - glass, portrait, travel };
}
