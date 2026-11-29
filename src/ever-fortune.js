// The Evergreen hull lettering has a flat-bottomed V, square G and upright R leg.
// Each outline is 100 units high. Advances and spacing retain the gaps at sea.
const letters = {
  E: [91, 'M0 0H91V24H33V39H90V61H33V76H91V100H0Z'],
  V: [104, 'M0 0H35L53 64L71 0H104L70 100H36Z'],
  R: [91, 'M0 0H74Q91 0 91 18V37Q91 49 80 53Q91 56 91 70V100H59V73Q59 64 51 64H33V100H0Z M33 24V41H54Q59 41 59 37V28Q59 24 54 24Z'],
  G: [93, 'M18 0H75Q93 0 93 18V31H61V28Q61 24 56 24H38Q32 24 32 30V70Q32 76 38 76H56Q61 76 61 71V64H45V45H93V82Q93 100 75 100H18Q0 100 0 82V18Q0 0 18 0Z'],
  N: [91, 'M0 0H32L60 51V0H91V100H60L32 48V100H0Z'],
};

export function paintFortuneHull(ctx, ship, side, atlasWidth, py) {
  // Map artwork bounds onto the loft's stern-to-bow U and height V. The port
  // side reads in the opposite U direction but uses the same physical footprint.
  function paintMark(centreFromStern, span, top, bottom, width, height, paint) {
    const topY = py(top * ship.hullTopY);
    ctx.save();
    ctx.translate((centreFromStern - side * span / 2) * atlasWidth, topY);
    ctx.scale(side * span * atlasWidth / width, (py(bottom * ship.hullTopY) - topY) / height);
    paint();
    ctx.restore();
  }

  ctx.save();
  ctx.fillStyle = '#ebeee7';
  const glyphs = Array.from(ship.cargo.brand, letter => letters[letter]);
  const gap = 24;
  const width = glyphs.reduce((sum, [advance]) => sum + advance, gap * (glyphs.length - 1));
  paintMark(.484, .346, .91, .18, width, 100, () => {
    for (const [advance, outline] of glyphs) {
      ctx.fill(new Path2D(outline), 'evenodd');
      ctx.translate(advance + gap, 0);
    }
  });

  ctx.font = 'bold 100px Arial';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const ink = ctx.measureText(ship.number);
  paintMark(.952, .053, .84, .69, ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight,
    ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent, () => {
      ctx.fillText(ship.number, ink.actualBoundingBoxLeft, ink.actualBoundingBoxAscent);
    });
  ctx.restore();
}
