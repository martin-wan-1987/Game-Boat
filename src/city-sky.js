import * as THREE from 'three';
import {repeatingTexture,tileNoise} from './sea-texture.js';

// A tile of storm-cloud optical density. The wind moves this field across the
// sky plane. Both the dome and the sea's reflection sample its same mip pyramid.
function makeCityCloudMap() {
  const size=256, data=new Uint8Array(size*size);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const u=(x+.5)/size, v=(y+.5)/size;
    const s=u+.088*(tileNoise(u+.27,v+.31,4)-.5);
    const t=v+.067*(tileNoise(u+.63,v+.54,4)-.5);
    const mass=.53*tileNoise(s,t,8)+.26*tileNoise(s+.42,t+.19,16)
      +.14*tileNoise(s+.13,t+.67,32)+.07*tileNoise(s+.53,t+.25,64);
    data[y*size+x]=Math.round(255*mass);
  }
  const texture=repeatingTexture(data,size,THREE.RedFormat);
  texture.name='孤城风暴云层密度';
  return texture;
}

let cloudMap;
export function createCitySun(color=0xf4e8cf,intensity=2.05) {
  return new THREE.DirectionalLight(color,intensity);
}

export function createCitySkyUniforms({
  sunDirection=new THREE.Vector3(-5,6,-2).normalize(),
  horizonColor=new THREE.Color(.30,.39,.43),
  sunColor,sunIntensity,light=createCitySun(sunColor,sunIntensity),
}={}) {
  return {
    clockTime:{value:0},sunDirection:{value:sunDirection},horizonColor:{value:horizonColor},
    sunColor:{get value(){return light.color;}},
    sunIntensity:{get value(){return light.intensity;}},
    cityCloudMap:{value:cloudMap ??= makeCityCloudMap()},
  };
}

// Linear radiance in world directions. The broad brightening is sunlight
// scattered by cloud. Consumers evaluate direct reflection of the sun separately.
export const citySkyGLSL=/* glsl */`
  uniform float clockTime,sunIntensity;
  uniform vec3 sunDirection,sunColor,horizonColor;
  uniform sampler2D cityCloudMap;

  vec3 citySkyRadiance(vec3 worldRay) {
    vec3 ray=normalize(worldRay);
    float up=max(0.,ray.y);
    vec2 uv=ray.xz/(up+.12)*vec2(.142,.196)+clockTime*vec2(.00089,-.00038);
    float density=texture2D(cityCloudMap,uv).r;
    float sunward=texture2D(cityCloudMap,uv+sunDirection.xz*.023).r;
    float cover=smoothstep(.27,.73,density);
    float flank=clamp(.5+2.4*(density-sunward),0.,1.);
    float forward=pow(max(0.,dot(ray,sunDirection)),4.);
    vec3 solar=sunColor*sunIntensity;
    vec3 opening=vec3(.34,.43,.52)+solar*(.040+.12*forward);
    vec3 cloud=vec3(.036,.052,.071)+solar*(.011+.038*flank*flank);
    vec3 ceiling=mix(opening,cloud,cover);
    return mix(horizonColor,ceiling,1.-exp(-10.*up));
  }
`;

export function makeCitySky(uniforms) {
  const sky=new THREE.Mesh(new THREE.SphereGeometry(3600,32,16),new THREE.ShaderMaterial({
    name:'孤城风暴天空',side:THREE.BackSide,depthTest:false,depthWrite:false,uniforms,
    vertexShader:`varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`${citySkyGLSL}
      varying vec3 ray;
      void main(){
        gl_FragColor=vec4(citySkyRadiance(ray),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder=-1;
  return sky;
}
