// The loft maps U to longitudinal position and V to height on both hull sides.
export function paintIrinaHull(ctx,ship,side,atlasWidth,py){
  const length=ship.length,freeboard=ship.hullTopY,stem=length/2;
  ctx.save();
  ctx.translate(atlasWidth/2,py(0));
  ctx.scale(atlasWidth/length,py(0)-py(1));
  ctx.fillStyle='#ecece4';
  ctx.font='bold 100px Arial';
  const capHeight=ctx.measureText('M').actualBoundingBoxAscent;

  // Fit the span with letter spacing so the capitals keep their proportions.
  function lettering(text,centre,bottom,width,height){
    const letters=Array.from(text),scale=height/capHeight;
    const advances=letters.map(letter=>ctx.measureText(letter).width);
    const run=width/scale;
    const gap=(run-advances.reduce((sum,advance)=>sum+advance,0))/(letters.length-1);
    ctx.save();
    ctx.translate(centre,-bottom);
    ctx.scale(side*scale,scale);
    let x=-run/2;
    letters.forEach((letter,i)=>{
      ctx.fillText(letter,x,0);
      x+=advances[i]+gap;
    });
    ctx.restore();
  }
  lettering(ship.cargo.brand,-length*.15,freeboard*.075,length*.22,freeboard*.70);
  lettering(ship.number,length*.385,freeboard*.64,length*.058,freeboard*.16);

  // The wings point aft on both sides. Each atlas clips one half of the
  // stacked monogram centred on the stem.
  for(let row=0;row<3;row++){
    const top=-freeboard*(.91-row*.095),bottom=top+freeboard*.052;
    const root=stem-freeboard*.15,tip=stem-length*(.052-row*.011);
    ctx.beginPath();
    ctx.moveTo(root,top);
    ctx.lineTo(tip,top);
    ctx.lineTo(tip+length*.004,bottom);
    ctx.lineTo(root,bottom);
    ctx.closePath();
    ctx.fill();
  }
  ctx.translate(stem,0);
  ctx.scale(side,1);
  ctx.textAlign='center';
  ctx.font=`bold ${freeboard*.235}px Georgia`;
  ctx.fillText('m',0,-freeboard*.805);
  ctx.fillText('sc',0,-freeboard*.678);
  ctx.restore();
}
