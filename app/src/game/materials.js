// Every surface shares one lighting model: soft light calculated beforehand (light maps or light probes) plus reflections captured in the room.
import * as THREE from 'three';
export const NP = 447;
const dummy = new THREE.DataTexture(new Float32Array([0, 0, 0, 1]), 1, 1, THREE.RGBAFormat, THREE.FloatType); dummy.needsUpdate = true;
export const G = {
  uKDay: { value: new THREE.Color(1, 1, 1) }, uKLamp: { value: new THREE.Color(1, 1, 1) }, uGlow: { value: 1 }, uProbe: { value: dummy }, uTime: { value: 0 },
  uEnv0: { value: null }, uEnv1: { value: null }, uEnv2: { value: null }, uEnvOn: { value: 0 }, uRef: { value: Array.from({ length: 6 }, () => new THREE.Vector3(1, 1, 1)) }, uEnvP: { value: [new THREE.Vector3(9, 1.95, -13.55), new THREE.Vector3(26, 1.95, -13.55), new THREE.Vector3(14, 1.7, -4.4)] },
};
const ENV = 256, H = 4 * ENV, MM = Math.log2(H) - 2;
export const envSize = ENV;
const HEAD_F = `
#define ENVMAP_TYPE_CUBE_UV
#define CUBEUV_TEXEL_WIDTH ${1 / (3 * Math.max(2 ** MM, 112))}
#define CUBEUV_TEXEL_HEIGHT ${1 / H}
#define CUBEUV_MAX_MIP ${MM}.0
`;
const PARS_F = `
uniform vec3 uKDay,uKLamp; uniform float uGlow,uTime,uEnvOn; uniform sampler2D uEnv0,uEnv1,uEnv2; uniform vec3 uEnvP[3],uRef[6];
varying vec3 vWP; varying vec3 vVN;
#ifdef L_MAP
uniform sampler2D uLmDay,uLmLamp; varying vec2 vLm;
#endif
#ifdef L_PROBE
uniform sampler2D uProbe; flat varying float vProbe;
#endif
#ifdef L_AMB
uniform vec3 uAmb[6]; uniform vec3 uScreenC; uniform vec3 uScreenP;
#endif
vec3 boxDir(vec3 p,vec3 r,vec3 c,vec3 mn,vec3 mx){ vec3 a=(mn-p)/r,b=(mx-p)/r,m=max(a,b); float t=min(min(m.x,m.y),m.z); return p+r*max(t,0.)-c; }
vec3 roomSpec(vec3 p,vec3 r,float ro){
  float s=smoothstep(-8.4,-6.2,p.z), e=smoothstep(13.,21.,p.x); vec3 o=vec3(0.); r+=vec3(1e-5);
  vec3 mn=vec3(-.05,0.,-24.05), mx=vec3(35.05,3.7,.02); p=clamp(p,mn+.01,mx-.01);
  if(s<.999){ if(e<.999) o+=(1.-s)*(1.-e)*textureCubeUV(uEnv0,boxDir(p,r,uEnvP[0],mn,mx),ro).rgb; if(e>.001) o+=(1.-s)*e*textureCubeUV(uEnv1,boxDir(p,r,uEnvP[1],mn,mx),ro).rgb; }
  if(s>.001) o+=s*textureCubeUV(uEnv2,boxDir(vec3(p.x,min(p.y,2.84),p.z),r,uEnvP[2],mn,vec3(35.05,2.85,.02)),ro).rgb;
  return o; }
// how bright the room is at the spots where the reflections were photographed, by direction
float refLum(vec3 p,vec3 n){ float s=smoothstep(-8.4,-6.2,p.z), e=smoothstep(13.,21.,p.x); vec3 a=mix(mix(uRef[0],uRef[2],e),uRef[4],s), b=mix(mix(uRef[1],uRef[3],e),uRef[5],s), q=n*n; return dot(q,mix(b,a,step(0.,n))); }
float lum(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
`;
const LIT_F = `
{
  vec3 wn=inverseTransformDirection(geometryNormal,viewMatrix); vec3 E;
  #ifdef L_MAP
    E=texture2D(uLmDay,vLm).rgb*uKDay+texture2D(uLmLamp,vLm).rgb*uKLamp;
    vec3 gn=inverseTransformDirection(normalize(vVN)*faceDirection,viewMatrix); E*=clamp(1.+.55*(dot(wn,vec3(.32,.82,-.47))-dot(gn,vec3(.32,.82,-.47))),.35,1.5);   // the light map knows the flat surface only, so lean the light a little for the fine relief
  #endif
  #ifdef L_PROBE
    { vec3 q=wn*wn; int r=int(vProbe+.5); E=q.x*texelFetch(uProbe,ivec2(wn.x>0.?0:1,r),0).rgb+q.y*texelFetch(uProbe,ivec2(wn.y>0.?2:3,r),0).rgb+q.z*texelFetch(uProbe,ivec2(wn.z>0.?4:5,r),0).rgb; }
  #endif
  #ifdef L_AMB
    { vec3 q=wn*wn; E=q.x*(wn.x>0.?uAmb[0]:uAmb[1])+q.y*(wn.y>0.?uAmb[2]:uAmb[3])+q.z*(wn.z>0.?uAmb[4]:uAmb[5]);
      vec3 sd=uScreenP-vWP; float d2=dot(sd,sd); sd/=sqrt(d2); E+=uScreenC*max(0.,dot(wn,sd)*.8+.2)/(.12+d2)*.12; 
      #ifdef SKIN
        vec3 av=(uAmb[0]+uAmb[1]+uAmb[2]+uAmb[3]+uAmb[4]+uAmb[5])/6.; E=mix(E,av,vec3(.34,.12,.07));
      #endif
    }
  #endif
  E*=texAO;
  irradiance+=E*PI;
  #ifdef TRANSL
    irradiance+=uKDay*TRANSL*PI;
  #endif
  if(uEnvOn>.5){
    vec3 rv=reflect(-geometryViewDir,normal); rv=normalize(mix(rv,normal,material.roughness*material.roughness)); rv=inverseTransformDirection(rv,viewMatrix);
    vec3 S=mix(E,vec3(lum(E)),.3); float ref=max(refLum(vWP,wn),1e-4); if(material.roughness<.8) S=mix(roomSpec(vWP,rv,material.roughness),S*ref/max(lum(E),1e-4),smoothstep(.68,.8,material.roughness)); else S*=ref/max(lum(E),1e-4); float occ=clamp(lum(E)/max(ref,1e-4),0.,1.25);
    radiance+=S*mix(1.,occ,OCC)*mix(1.,texAO,.7);
  }
}
`;
const defaults = { L: 'MAP', occ: .8 };
// o: {L:'MAP'|'PROBE'|'AMB', instProbe, cell, crop, lm:[day,lamp], smudge, arm, skin, transl, glow}
export function lit(params, o = {}) {
  o = { ...defaults, ...o };
  const m = new THREE.MeshStandardMaterial(params); m.userData.o = o;
  m.defines = { ...(m.defines || {}), ['L_' + o.L]: '', OCC: o.occ.toFixed(3) };
  if (o.skin) m.defines.SKIN = ''; if (o.transl) m.defines.TRANSL = o.transl.toFixed(3);
  const own = { ...(o.uniforms || {}) };
  if (o.L === 'MAP') { own.uLmDay = { value: o.lm[0] }; own.uLmLamp = { value: o.lm[1] }; }
  m.userData.u = own;
  const key = [o.L, o.instProbe, o.cell, o.crop, o.smudge ? 1 : 0, o.arm, o.skin, o.transl, o.emit, o.instEmit, o.tint, o.occ].join('_');
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, G, own);
    if (o.smudge) sh.uniforms.uSmudge = { value: o.smudge };
    let v = sh.vertexShader, f = sh.fragmentShader;
    let av = 'varying vec3 vWP; varying vec3 vVN;\n', cv = '';
    if (o.L === 'MAP') { av += 'varying vec2 vLm;\nattribute vec2 uv1;\n'; if (o.cell) av += 'attribute vec2 aCell;\n'; cv += o.cell ? 'vLm=vec2((uv1.x+aCell.x)*.1,1.-(1.-uv1.y+aCell.y)*.1);' : `vLm=vec2(uv1.x,(uv1.y-${(o.crop || 0).toFixed(6)})/${(1 - (o.crop || 0)).toFixed(6)});`; }
    if (o.L === 'PROBE') { av += 'flat varying float vProbe;\n' + (o.instProbe ? 'attribute float aProbe;\n' : 'attribute vec2 uv1;\n'); cv += o.instProbe ? 'vProbe=aProbe;' : 'vProbe=uv1.x;'; }
    if (o.tint) { av += 'attribute vec3 aTint; varying vec3 vTint;\n'; cv += 'vTint=aTint;'; f = f.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb*=vTint;'); }
    if (o.instEmit) { av += 'attribute vec3 aEmit; varying vec3 vEmit;\n'; cv += 'vEmit=aEmit;'; }
    v = v.replace('#include <common>', '#include <common>\n' + av).replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 wp_=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwp_=instanceMatrix*wp_;\n#endif\nvWP=(modelMatrix*wp_).xyz; vVN=transformedNormal; }\n' + cv);
    if (!v.includes('#define USE_UV1')) v = v.replace('attribute vec2 uv1;\n', '#ifndef USE_UV1\nattribute vec2 uv1;\n#endif\n');
    f = HEAD_F + f;
    f = f.replace('#include <cube_uv_reflection_fragment>', '#include <cube_uv_reflection_fragment>\n' + PARS_F + (o.smudge ? 'uniform sampler2D uSmudge;\n' : '') + (o.tint ? 'varying vec3 vTint;\n' : '') + (o.instEmit ? 'varying vec3 vEmit;\n' : ''));
    f = f.replace('#include <normal_fragment_maps>', `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN; mapN.xy=texture2D(normalMap,vNormalMapUv).xy*2.-1.; mapN.z=sqrt(max(0.,1.-dot(mapN.xy,mapN.xy))); mapN.xy*=normalScale; normal=normalize(tbn*mapN);
#endif`);
    f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nfloat texAO=1.;' + (o.smudge ? `roughnessFactor*=.62+.76*texture2D(uSmudge,${o.L === 'MAP' && !o.cell ? 'vWP.xz*.7+vWP.y*.5' : 'vWP.xz*.9+vWP.y*.8'}).g;` : '') + (o.arm ? 'texAO=texelRoughness.r;' : ''));
    f = f.replace('#include <lights_fragment_maps>', LIT_F);
    if (o.emit) f = f.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance=diffuseColor.rgb*${o.emit.toFixed(3)}*uGlow;`);
    if (o.instEmit) f = f.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance=vEmit;');
    f = f.replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '');
    o.patch?.(sh, x => { v = x(v); }, x => { f = x(f); });
    sh.vertexShader = v; sh.fragmentShader = f; m.userData.sh = sh;
  };
  return m;
}
