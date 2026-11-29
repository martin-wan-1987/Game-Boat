import * as THREE from 'three';
import {Pass,FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {searchlightGLSL} from './searchlights.js';
import {repeatingTexture, tileNoise} from './sea-texture.js';

// Density is evaluated once per texel at boot. The sky, moving shadows,
// the reflected sky and the aerial perspective all sample the same field.
export const CLOUD = { altitude: 1200, tile: 12000, coverage: .57, stormCoverDelta: .22, opticalDepth: 3.6, wind: [3.6, 1.2] };
function cloudTexture(size = 256) {
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + .5) / size, v = (y + .5) / size;
    const px = u + .046 * tileNoise(u, v, 4), py = v + .043 * tileNoise(u + .21, v + .51, 4);
    const mass = .49 * tileNoise(px, py, 8) + .26 * tileNoise(px + .24, py, 16)
      + .14 * tileNoise(px, py + .33, 32) + .075 * tileNoise(px + .13, py, 64) + .035 * tileNoise(px, py, 128);
    data[y * size + x] = 255 * mass;
  }
  return repeatingTexture(data, size, THREE.RedFormat);
}
export function cloudGLSL(){return /* glsl */`
uniform float uAirTime,uCloudCover,uNight;
uniform sampler2D uCloudField;
float cloudField(vec2 p){
  vec2 uv = (p - vec2(${CLOUD.wind.map(x=>x.toFixed(2)).join(',')}) * uAirTime) / ${CLOUD.tile.toFixed(1)};
  float mass = texture2D(uCloudField, uv).r;
  return smoothstep(uCloudCover - .09, uCloudCover + .15, mass);
}
float cloudTransmission(vec3 p,vec3 sun){
  vec2 source=p.xz+sun.xz*max(0.0,${CLOUD.altitude.toFixed(1)}-p.y)/sun.y;
  return exp(-${CLOUD.opticalDepth.toFixed(3)}*cloudField(source));
}
vec4 cloudSky(vec3 origin, vec3 ray, vec3 sun){
  float horizon = smoothstep(.02, .16, ray.y);
  vec2 p = origin.xz + ray.xz * max(0.0, ${CLOUD.altitude.toFixed(1)} - origin.y) / max(.02, ray.y);
  float density = cloudField(p);
  // Offsets approximate two optical samples along the illuminated face.
  vec2 towards = sun.xz / max(.22, sun.y);
  float occlusion = .57 * cloudField(p + towards * 93.0) + .43 * cloudField(p + towards * 260.0);
  float light = exp(-1.65 * occlusion);
  float rim = pow(max(0.0, dot(ray, sun)), 7.0) * (1.0 - density);
  vec3 colour = mix(vec3(.25, .34, .43), vec3(1.26, 1.22, 1.10), light);
  float overcast = smoothstep(.0, ${CLOUD.stormCoverDelta.toFixed(2)}, ${CLOUD.coverage.toFixed(2)} - uCloudCover);
  colour *= 1.0 - .50 * overcast * (.45 + .55 * occlusion);
  colour += vec3(.62, .50, .34) * rim;
  colour = mix(colour, vec3(.023, .036, .060) + colour * .048, uNight);
  float alpha = (1.0 - exp(-3.1 * density / max(.38, ray.y))) * horizon;
  return vec4(colour, alpha);
}`;}

export class CloudLayer {
  constructor(sun,nightUniform){
    this.uniforms={uCloudField:{value:cloudTexture()},uAirTime:{value:0},uCloudCover:{value:CLOUD.coverage},uCloudSun:{value:sun},uNight:nightUniform};
    this.mesh=new THREE.Mesh(new THREE.SphereGeometry(24000,32,16),new THREE.ShaderMaterial({
      name:'Maritime cloud layer',uniforms:this.uniforms,side:THREE.BackSide,transparent:true,depthWrite:false,
      vertexShader:'varying vec3 vCloudWorld;void main(){vCloudWorld=(modelMatrix*vec4(position,1.0)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vCloudWorld,1.0);}',
      fragmentShader:`${cloudGLSL()}
        uniform vec3 uCloudSun;varying vec3 vCloudWorld;
        void main(){
          vec3 ray=normalize(vCloudWorld-cameraPosition);
          gl_FragColor = cloudSky(cameraPosition, ray, uCloudSun);
        }`,
    }));
    this.mesh.renderOrder=-1;this.mesh.frustumCulled=false;
  }
  update(time,storm){this.uniforms.uAirTime.value=time;this.uniforms.uCloudCover.value=CLOUD.coverage-storm*CLOUD.stormCoverDelta;}
}

/** Single scattering integrated against the current scene depth. Beer–Lambert
 * attenuation and the same cloud shadow create localized sun shafts. */
export class AtmospherePass extends Pass {
  constructor(camera,cloud,sunLight,searchlightUniforms){
    super();this.camera=camera;this.cloud=cloud;this.sunLight=sunLight;
    this.lightTarget=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:false});
    this.uniforms={...cloud.uniforms,...searchlightUniforms,tDepth:{value:null},uInvProjection:{value:camera.projectionMatrixInverse},
      uCameraMatrix:{value:camera.matrixWorld},uCameraPosition:{value:camera.position},uSunDir:{value:cloud.uniforms.uCloudSun.value},
      uSunColour:{value:new THREE.Color(1,.89,.72)},uSunIntensity:{value:4.3}};
    this.volumeMaterial=new THREE.ShaderMaterial({name:'Cloud-shadowed air scattering',uniforms:this.uniforms,depthTest:false,depthWrite:false,
      vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
      fragmentShader:`${cloudGLSL()}\n${searchlightGLSL(searchlightUniforms.uSearchPosition.value.length)}
        varying vec2 vUv;uniform sampler2D tDepth;
        uniform mat4 uInvProjection,uCameraMatrix;uniform vec3 uCameraPosition,uSunDir,uSunColour;uniform float uSunIntensity;
        void main(){
          float depth=texture2D(tDepth,vUv).x;
          vec4 p=uInvProjection*vec4(vUv*2.0-1.0,depth*2.0-1.0,1.0);p/=p.w;
          vec3 world=(uCameraMatrix*p).xyz;
          vec3 view=world-uCameraPosition;float lengthRay=min(length(view),8500.0);vec3 ray=normalize(view);
          float jitter=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
          const int STEPS=24;float stepLength=lengthRay/float(STEPS),transmission=1.0;vec3 light=vec3(0.0);
          float cosine=dot(ray,uSunDir),g=.64;
          float phase=(1.0-g*g)/pow(1.0+g*g-2.0*g*cosine,1.5);
          for(int i=0;i<STEPS;i++){
            vec3 samplePoint=uCameraPosition+ray*(float(i)+jitter)*stepLength;
            float maritime=exp(-max(0.0,samplePoint.y)/560.0)*.000038;
            float opacity=1.0-exp(-maritime*stepLength);
            float sun=cloudTransmission(samplePoint,uSunDir);
            vec3 radiance=uSunColour*uSunIntensity*phase*.48*sun+vec3(.21,.28,.34)*.42*(1.0-uNight*.8);
            radiance+=searchRadiance(samplePoint)*.08;
            light+=transmission*opacity*radiance;transmission*=1.0-opacity;
          }
          gl_FragColor=vec4(light,transmission);
        }`,
    });
    this.combineMaterial=new THREE.ShaderMaterial({name:'Air scattering composite',uniforms:{tDiffuse:{value:null},tAir:{value:this.lightTarget.texture}},depthTest:false,depthWrite:false,
      vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
      fragmentShader:'varying vec2 vUv;uniform sampler2D tDiffuse,tAir;void main(){vec4 air=texture2D(tAir,vUv);gl_FragColor=vec4(texture2D(tDiffuse,vUv).rgb*air.a+air.rgb,1.0);}',
    });
    this.quad=new FullScreenQuad(this.volumeMaterial);
  }
  setSize(w,h){const scale=Math.min(.5,900/w);this.lightTarget.setSize(Math.ceil(w*scale),Math.ceil(h*scale));}
  render(renderer,writeBuffer,readBuffer){
    this.camera.updateMatrixWorld();this.uniforms.tDepth.value=readBuffer.depthTexture;this.uniforms.uSunIntensity.value=this.sunLight.intensity;
    this.quad.material=this.volumeMaterial;renderer.setRenderTarget(this.lightTarget);this.quad.render(renderer);
    this.combineMaterial.uniforms.tDiffuse.value=readBuffer.texture;this.quad.material=this.combineMaterial;
    renderer.setRenderTarget(this.renderToScreen?null:writeBuffer);this.quad.render(renderer);
  }
  dispose(){this.lightTarget.dispose();this.volumeMaterial.dispose();this.combineMaterial.dispose();this.quad.dispose();}
}
