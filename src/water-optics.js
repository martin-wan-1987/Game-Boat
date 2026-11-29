// All water surfaces receive the same directional source as the opaque scene.
// Water doesn't cast into this map: query the displaced receiver itself.
export const waterShadowVertex = /* glsl */`
  #include <shadowmap_pars_vertex>
  void projectWaterShadow(vec3 worldPosition) {
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      vDirectionalShadowCoord[0] = directionalShadowMatrix[0] * vec4(worldPosition, 1.);
    #endif
  }
`;

export const waterOptics = /* glsl */`
  #include <packing>
  #include <shadowmap_pars_fragment>
  uniform bool receiveShadow;

  float waterSunVisibility() {
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      DirectionalLightShadow source = directionalLightShadows[0];
      return receiveShadow ? getShadow(directionalShadowMap[0], source.shadowMapSize,
        source.shadowIntensity, source.shadowBias, source.shadowRadius, vDirectionalShadowCoord[0]) : 1.;
    #else
      return 1.;
    #endif
  }

  const float waterIndex = 1.34;

  // Unpolarised Fresnel reflection from air into seawater, visible wavelengths.
  float waterFresnel(float cosine) {
    float ci = clamp(cosine, 0., 1.);
    float ct = sqrt(1. - (1. - ci * ci) / (waterIndex * waterIndex));
    float s = (ci - waterIndex * ct) / (ci + waterIndex * ct);
    float p = (waterIndex * ci - ct) / (waterIndex * ci + ct);
    return .5 * (s*s + p*p);
  }

  // Mipmaps store the mean slope in RG and its mean squared length in B.
  // Slope power removed from the resolved normal remains in the microfacet lobe.
  float unresolvedSlope(vec3 moments, float resolvedFraction) {
    vec2 mean = (2. * moments.rg - 1.) * resolvedFraction;
    return max(0., moments.b - dot(mean, mean));
  }

  float waterAlphaSquared(vec3 normal, float unresolvedPower) {
    vec3 dx = dFdx(normal), dy = dFdy(normal);
    // Variance of a linear change across a unit box pixel is delta²/12.
    return clamp(.0013 + .5 * unresolvedPower + (dot(dx,dx) + dot(dy,dy)) / 12., .0013, 1.);
  }

  // Marginal CDF of the isotropic GGX slope distribution. Reflection turns
  // through twice the microfacet tilt. Around the horizon the pixel therefore
  // sees a mixture of the sky and the surrounding sea.
  float skyFraction(vec3 reflectedRay, float alpha2) {
    float y = reflectedRay.y;
    return .5 + .5 * y * inversesqrt(y*y + 4.*alpha2);
  }

  // GGX distribution, height-correlated Smith visibility, including N·L.
  float waterSunGlint(vec3 normal, vec3 view, vec3 light, float alpha2) {
    float nv = dot(normal, view), nl = dot(normal, light);
    if (nv <= 0. || nl <= 0.) return 0.;
    vec3 halfVector = normalize(light + view);
    float nh = clamp(dot(normal, halfVector), 0., 1.);
    float d = (1. - nh*nh) + nh*nh*alpha2;
    float distribution = alpha2 / (3.14159265 * d*d);
    float smith = .5 / (nl * sqrt(nv*nv*(1.-alpha2) + alpha2)
                      + nv * sqrt(nl*nl*(1.-alpha2) + alpha2));
    return nl * distribution * smith * waterFresnel(dot(view, halfVector));
  }
`;
