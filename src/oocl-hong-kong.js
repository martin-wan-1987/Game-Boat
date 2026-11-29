// The house mark has three joined bowls and a plum blossom cut into the second.
// Coordinates describe the painted outline in a 300 × 100 design rectangle.
const wordmark = `
  M0 50 C0 22 18 0 42 0 C59 0 73 12 80 28
  C88 11 101 0 118 0 C136 0 150 12 157 28
  C165 11 178 0 195 0 C213 0 228 12 235 29
  V2 H263 V65 H300 V97 H235 V71
  C228 88 213 100 195 100 C178 100 164 89 157 72
  C149 89 136 100 118 100 C101 100 87 89 80 72
  C73 88 59 100 42 100 C18 100 0 78 0 50 Z
  M26 50 A16 18 0 1 0 58 50 A16 18 0 1 0 26 50 Z
  M235 39 H208 C204 33 200 31 195 31
  C185 31 179 40 179 50 C179 61 186 69 195 69
  C201 69 205 66 209 61 H235 Z
  M107 32 C108 14 128 14 130 32
  C146 27 151 45 137 56 C145 71 131 85 118 74
  C104 86 91 72 99 56 C85 45 91 27 107 32 Z`;

function paintWordmark(ctx) {
  ctx.fillStyle = ctx.strokeStyle = '#a21c36';
  ctx.fill(new Path2D(wordmark), 'evenodd');
  ctx.translate(118, 51);
  ctx.lineWidth = 1;
  for (let petal = 0; petal < 5; petal++) {
    for (const [x, y, radius] of [[-2.8, -13, 1.5], [0, -20, 2.1], [2.8, -13, 1.5]]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.rotate(Math.PI * 2 / 5);
  }
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
}

export function paintHongKongHull(ctx, ship, side, atlasWidth, py) {
  // Size the emblem in metres so its outline keeps the same proportions on
  // the hull even though the UV atlas has different horizontal/vertical scales.
  const height = ship.hullTopY * .79;
  const pxPerMetre = atlasWidth / ship.length;
  const metresPerUnit = height / 100;
  ctx.save();
  ctx.translate(atlasWidth * .434, py(ship.hullTopY * .88));
  ctx.scale(side * pxPerMetre * metresPerUnit, (py(0) - py(1)) * metresPerUnit);
  ctx.translate(-150, 0);
  paintWordmark(ctx);
  ctx.restore();

  ctx.save();
  ctx.font = 'bold italic 100px Arial';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const ink = ctx.measureText(ship.number);
  const left = ink.actualBoundingBoxLeft, right = ink.actualBoundingBoxRight;
  const top = ink.actualBoundingBoxAscent, bottom = ink.actualBoundingBoxDescent;
  const topY = py(ship.hullTopY * .88);
  ctx.translate(atlasWidth * .93, topY);
  ctx.scale(side * atlasWidth * .055 / (left + right), (py(ship.hullTopY * .77) - topY) / (top + bottom));
  ctx.fillStyle = '#173c60';
  ctx.fillText(ship.number, (left - right) / 2, top);
  ctx.restore();
}
