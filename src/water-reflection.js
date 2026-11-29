import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const TILE = 8;

function depthReduction(isDepth) {
  // A one-texel halo bounds the possible local slopes on edge pixels. A
  // centered plane spans at most half the combined x and y differences.
  const halo = isDepth ? 1 : 0;
  return new THREE.ShaderMaterial({
    name:isDepth?'Reflection pixel depth ranges':'Reflection block depth ranges',
    depthTest:false,depthWrite:false,toneMapped:false,uniforms:{source:{value:null}},
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`
      uniform highp sampler2D source;
      void main(){
        ivec2 tile=ivec2(gl_FragCoord.xy)*${TILE}, size=textureSize(source,0);
        vec2 bounds=vec2(1.,0.);
        ivec2 lower=ivec2(${TILE}),upper=ivec2(-1);
        for(int y=-${halo};y<${TILE+halo};y++) for(int x=-${halo};x<${TILE+halo};x++){
          ivec2 cell=tile+ivec2(x,y);
          if(any(lessThan(cell,ivec2(0))) || any(greaterThanEqual(cell,size)))continue;
          vec2 data=texelFetch(source,cell,0).rg;
          vec2 child=${isDepth?'vec2(data.r,data.r<1.?data.r:0.)':'data'};
          bounds=vec2(min(bounds.x,child.x),max(bounds.y,child.y));
          ${isDepth?'':'if(child.x<=child.y){lower=min(lower,ivec2(x,y));upper=max(upper,ivec2(x,y));}'}
        }
        ${isDepth?'float span=max(0.,bounds.y-bounds.x);bounds+=vec2(-span,span);':''}
        gl_FragColor=vec4(bounds,float(lower.x+lower.y*${TILE}),float(upper.x+upper.y*${TILE}));
      }`,
  });
}

// Final 2x2 map contains a conservative clipped box around the nearest-surface
// patches in each horizontal half of the capture; no CPU readback or wait.
function visibleExtent(){
  return new THREE.ShaderMaterial({
    name:'Visible reflection extents',depthTest:false,depthWrite:false,toneMapped:false,
    uniforms:{blocks:{value:null},captureSize:{value:new THREE.Vector2()}},
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`
      uniform highp sampler2D blocks;
      uniform vec2 captureSize;
      void main(){
        ivec2 size=textureSize(blocks,0);
        int halfRow=(size.y+1)/2;
        int begin=int(gl_FragCoord.y)*halfRow,end=min(begin+halfRow,size.y);
        vec3 lo=vec3(1.), hi=vec3(0.);
        for(int y=begin;y<end;y++)for(int x=0;x<size.x;x++){
          vec4 block=texelFetch(blocks,ivec2(x,y),0);
          if(block.x>block.y)continue;
          int a=int(block.z),b=int(block.w);
          vec2 start=vec2(ivec2(x,y)*${TILE*TILE}+ivec2(a%${TILE},a/${TILE})*${TILE});
          vec2 finish=vec2(ivec2(x,y)*${TILE*TILE}+(ivec2(b%${TILE},b/${TILE})+1)*${TILE});
          lo=min(lo,vec3(start/captureSize,max(block.x,0.)));
          hi=max(hi,vec3(min(finish/captureSize,1.),min(block.y,1.)));
        }
        gl_FragColor=vec4((int(gl_FragCoord.x)==0?lo:hi)*2.-1.,1.);
      }`,
  });
}

// The depth texture contains only surfaces seen by the mean-water camera.
// Recover their first intersection with the displaced fragment's reflected ray.
export const reflectionGLSL = /* glsl */`
  uniform mat4 uReflectionClip;
  uniform bool uReflectionAvailable;
  uniform highp sampler2D uReflection, uReflectionDepth, uReflectionTile, uReflectionBlock, uReflectionExtent;

  bool clipReflectionPlane(float a,float b,inout vec2 span){
    if(a<0. && b<0.)return false;
    if(a<0.)span.x=max(span.x,a/(a-b));
    if(b<0.)span.y=min(span.y,a/(a-b));
    return span.x<=span.y;
  }
  float reflectionSlope(float low,float middle,float high){
    if(low>=1.)return high>=1.?0.:high-middle;
    if(high>=1.)return middle-low;
    return abs(middle-low)<abs(high-middle)?middle-low:high-middle;
  }
  float captureDepth(ivec2 pixel,ivec2 size){
    if(any(lessThan(pixel,ivec2(0))) || any(greaterThanEqual(pixel,size)))return 1.;
    return texelFetch(uReflectionDepth,pixel,0).r;
  }
  bool hitsDepthFootprint(ivec2 pixel,ivec2 size,vec3 start,vec3 delta,float entry,float leave){
    float d=texelFetch(uReflectionDepth,pixel,0).r;
    if(d>=1.)return false;
    // Oblique depth varies even across a world-horizontal plate. Estimate
    // both derivatives from the more continuous covered side of each texel.
    vec2 g=vec2(reflectionSlope(captureDepth(pixel-ivec2(1,0),size),d,captureDepth(pixel+ivec2(1,0),size)),
                reflectionSlope(captureDepth(pixel-ivec2(0,1),size),d,captureDepth(pixel+ivec2(0,1),size)));
    float initial=start.z-d-dot(g,start.xy-(vec2(pixel)+.5));
    float rate=delta.z-dot(g,delta.xy);
    float a=initial+rate*entry,b=initial+rate*leave;
    return min(a,b)<=0. && max(a,b)>=0.;
  }
  vec4 reflectedGeometry(vec3 world,vec3 normal,vec3 ray){
    if(!uReflectionAvailable)return vec4(0.);
    vec4 a=uReflectionClip*vec4(world,1.);
    // A flat mean sea projects the whole ray to one pixel. Preserve the
    // capture's bilinear edge coverage and full FOV in this exact limit.
    if(world.y==0. && normal.x==0. && normal.z==0.){
      if(a.w<=0. || any(greaterThan(abs(a.xy),vec2(a.w))))return vec4(0.);
      return textureLod(uReflection,a.xy/a.w*.5+.5,0.);
    }
    // (ray,0) is the point at infinity. Positive endpoint rescaling
    // preserves the ray and conditions interpolation near the horizon.
    vec4 b=uReflectionClip*vec4(ray,0.);
    a/=max(max(abs(a.x),abs(a.y)),max(abs(a.z),abs(a.w)));
    b/=max(max(abs(b.x),abs(b.y)),max(abs(b.z),abs(b.w)));
    // The capture occupancy is usually confined to the vessel and the narrow
    // island band at the horizon. Clip directly to that support in projection.
    vec2 span=vec2(1.,0.);
    for(int region=0;region<2;region++){
      vec3 lo=texelFetch(uReflectionExtent,ivec2(0,region),0).rgb;
      vec3 hi=texelFetch(uReflectionExtent,ivec2(1,region),0).rgb;
      vec2 segment=vec2(0.,1.);
      if(lo.x>hi.x)continue;
      bool intersects=true;
      for(int i=0;i<3;i++){
        if(!clipReflectionPlane(a[i]-lo[i]*a.w,b[i]-lo[i]*b.w,segment)
           || !clipReflectionPlane(hi[i]*a.w-a[i],hi[i]*b.w-b[i],segment)){
          intersects=false;break;
        }
      }
      if(intersects)span=vec2(min(span.x,segment.x),max(span.y,segment.y));
    }
    if(span.x>span.y)return vec4(0.);
    vec4 nearEnd=mix(a,b,span.x),farEnd=mix(a,b,span.y);
    if(min(nearEnd.w,farEnd.w)<=0.)return vec4(0.);
    ivec2 size=textureSize(uReflectionDepth,0);
    vec3 units=vec3(vec2(size),1.);
    vec3 start=(nearEnd.xyz/nearEnd.w*.5+.5)*units;
    vec3 finish=(farEnd.xyz/farEnd.w*.5+.5)*units;
    vec3 delta=finish-start;
    ivec2 pixel=clamp(ivec2(floor(start.xy)),ivec2(0),size-1);
    vec2 forward=step(vec2(0.),delta.xy);
    float entry=0.;
    int level=2;
    // A miss on budget exhaustion leaves the environment visible. Never
    // sample past untested occluders. The hierarchy skips whole empty blocks.
    for(int visit=0;visit<64;visit++){
      int width=level==2?${TILE*TILE}:(level==1?${TILE}:1);
      ivec2 cell=pixel/width;
      vec2 boundary=(vec2(cell)+forward)*float(width);
      vec2 at=vec2(delta.x==0.?2.:(boundary.x-start.x)/delta.x,
                   delta.y==0.?2.:(boundary.y-start.y)/delta.y);
      float leave=clamp(min(at.x,at.y),entry,1.);
      if(level==0){
        if(hitsDepthFootprint(pixel,size,start,delta,entry,leave))
          return texelFetch(uReflection,pixel,0);
      }else{
        vec2 depths=level==2?texelFetch(uReflectionBlock,cell,0).rg:texelFetch(uReflectionTile,cell,0).rg;
        float za=start.z+entry*delta.z,zb=start.z+leave*delta.z;
        if(depths.x<=depths.y && min(za,zb)<=depths.y && max(za,zb)>=depths.x){
          level--;
          continue;
        }
      }
      if(leave>=1.)break;
      // Integer advancement on the crossed axes avoids stall and skip at
      // exact texel boundaries. On the other axis use the projected point.
      ivec2 next=ivec2(floor(start.xy+leave*delta.xy));
      for(int i=0;i<2;i++)if(at[i]<=leave){
        next[i]=cell[i]*width+(delta[i]>0.?width:-1);
      }
      if(any(lessThan(next,ivec2(0))) || any(greaterThanEqual(next,size)))break;
      level=any(notEqual(pixel/${TILE*TILE},next/${TILE*TILE}))?2:
            (any(notEqual(pixel/${TILE},next/${TILE}))?1:0);
      pixel=next;
      entry=leave;
    }
    return vec4(0.);
  }
`;

/** One geometry capture. The two small depth reductions only process its
 * existing depth; no geometry, lights or materials are drawn a second time. */
export class WaterReflection {
  constructor(width,height) {
    this.reflector=new Reflector(new THREE.PlaneGeometry(1,1),{
      textureWidth:width,textureHeight:height,clipBias:0,multisample:0,
    });
    this.reflector.rotation.x=-Math.PI/2;
    this.reflector.updateMatrixWorld(true);
    this.target=this.reflector.getRenderTarget();
    this.target.depthTexture=new THREE.DepthTexture(width,height);
    this.clip=new THREE.Matrix4();
    const names=['uReflectionTile','uReflectionBlock'];
    this.ranges=names.map((name,i)=>new THREE.WebGLRenderTarget(1,1,{
      format:i===0?THREE.RGFormat:THREE.RGBAFormat,type:THREE.FloatType,depthBuffer:false,
      minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,
    }));
    this.reducers=this.ranges.map((target,i)=>{
      const pass=new FullScreenQuad(depthReduction(i===0));
      pass.material.uniforms.source.value=i===0?this.target.depthTexture:this.ranges[i-1].texture;
      return pass;
    });
    this.extent=new THREE.WebGLRenderTarget(2,2,{type:THREE.FloatType,depthBuffer:false,
      minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
    this.extentPass=new FullScreenQuad(visibleExtent());
    this.extentPass.material.uniforms.blocks.value=this.ranges[1].texture;
    this.uniforms={uReflectionExtent:{value:this.extent.texture},uReflection:{value:this.target.texture},uReflectionDepth:{value:this.target.depthTexture},
      uReflectionClip:{value:this.clip},uReflectionAvailable:{value:false}};
    names.forEach((name,i)=>{this.uniforms[name]={value:this.ranges[i].texture};});
    this.resize(width,height);
  }
  resize(width,height) {
    this.target.setSize(width,height);
    this.extentPass.material.uniforms.captureSize.value.set(width,height);
    for(const level of this.ranges){
      width=Math.ceil(width/TILE);height=Math.ceil(height/TILE);
      level.setSize(width,height);
    }
  }
  update(renderer,scene,camera,excluded) {
    camera.updateMatrixWorld();
    // In a trough the lens can be above the local water yet behind the
    // one-sided mean mirror. Its front half-space has no valid near plane.
    this.uniforms.uReflectionAvailable.value=camera.matrixWorld.elements[13]>0;
    if(!this.uniforms.uReflectionAvailable.value)return;
    const clearAlpha=renderer.getClearAlpha(),previousTarget=renderer.getRenderTarget();
    const visibility=excluded.map(object=>object.visible);
    renderer.setClearAlpha(0);
    excluded.forEach(object=>{object.visible=false;});
    try{
      this.reflector.onBeforeRender(renderer,scene,camera);
      const mirror=this.reflector.camera;
      this.clip.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
      for(let i=0;i<this.ranges.length;i++){
        renderer.setRenderTarget(this.ranges[i]);
        this.reducers[i].render(renderer);
      }
      renderer.setRenderTarget(this.extent);
      this.extentPass.render(renderer);
    }finally{
      renderer.setRenderTarget(previousTarget);
      renderer.setClearAlpha(clearAlpha);
      excluded.forEach((object,i)=>{object.visible=visibility[i];});
    }
  }
}
