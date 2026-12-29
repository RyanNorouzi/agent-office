// what you see through the windows: a real photographed sky and a city that lights up at night
import * as THREE from 'three';
import { bin } from './assets.js';
export const outU = { uSky: { value: null }, uDay: { value: new THREE.Color(1, 1, 1) }, uNight: { value: 0 }, uHaze: { value: new THREE.Color(.6, .7, .8) }, uGlowC: { value: new THREE.Color(0, 0, 0) }, uRot: { value: 0 } };
const SKYF = `
uniform sampler2D uSky; uniform vec3 uDay,uHaze,uGlowC; uniform float uNight,uRot;
vec3 skyc(vec3 d){ vec3 b=vec3(d.x,-d.z,d.y); float ph=atan(b.y,b.x)+uRot; vec2 t=vec2(fract(.5-ph/6.2831853),1.-(asin(clamp(b.z,-1.,1.))/3.14159265+.5)); vec3 s=textureLod(uSky,t,0.).rgb*uDay;
  float h=max(d.y,0.); s=mix(uHaze,s,smoothstep(-.02,.16,d.y)); s+=uGlowC*exp(-h*7.)+vec3(.0016,.0022,.0042)*uNight; return s; }`;
export async function buildOutside(scene) {
  const b = await bin('sky.bin'), t = new THREE.DataTexture(new Uint16Array(b), 2048, 1024, THREE.RGBAFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; outU.uSky.value = t;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: outU, vertexShader: 'varying vec3 v; void main(){ v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: SKYF + 'varying vec3 v; void main(){ gl_FragColor=vec4(skyc(normalize(v)),1.); }' })); sky.position.set(17, 0, -12); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, B = []; const ground = -46;
  // streets on a grid; the quarter we stand in is left empty
  for (let gx = -9; gx <= 14; gx++) for (let gz = -15; gz <= 8; gz++) {
    const cx = 17 + gx * 62, cz = -12 + gz * 52; if (Math.abs(gx) < 1 && Math.abs(gz) < 1) continue; const far = Math.hypot(gx, gz);
    for (let k = 0; k < 2 + (R() * 3 | 0); k++) { const w = 15 + R() * 22, d = 14 + R() * 18; let h = 16 + R() * R() * 60 + (R() < .16 ? R() * 90 : 0); if (far < 2.3) h = Math.min(h, 24 + R() * 32); const x = cx + (R() - .5) * (48 - w), z = cz + (R() - .5) * (40 - d); B.push([x, h, z, w, d, R(), R()]); if (h > 40 && R() < .6) B.push([x + (R() - .5) * 4, h + 3 + R() * 9, z, w * .5, d * .5, R(), R()]); }
  }
  const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, .5, 0); const im = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({ uniforms: outU, vertexShader: `attribute vec4 aS; attribute vec2 aR; varying vec3 vW,vL; flat varying vec3 vN,vS; flat varying vec2 vR; void main(){ vec4 w=instanceMatrix*vec4(position,1.); vW=w.xyz; vN=normal; vL=position*aS.xyz; vS=aS.xyz; vR=aR; gl_Position=projectionMatrix*viewMatrix*w; }`, fragmentShader: SKYF + `
varying vec3 vW,vL; flat varying vec3 vN,vS; flat varying vec2 vR; float h1(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
void main(){ vec3 V=normalize(vW-cameraPosition); float dist=length(vW-cameraPosition); vec3 S=normalize(vec3(.62,.5,-.55)); 
  vec3 wall=mix(mix(vec3(.46,.42,.37),vec3(.33,.34,.36),step(.4,vR.x)),mix(vec3(.55,.53,.5),vec3(.32,.2,.15),step(.86,vR.x)),step(.7,vR.x)); vec3 c; float glassy=step(.62,vR.y);
  vec3 up=skyc(vec3(0.,1.,0.)), hz=uHaze; float sun=max(0.,dot(vN,S)); vec3 lightc=uDay*(vec3(3.1,2.75,2.3)*sun*.42)+mix(hz,up,.5+.5*vN.y)*.75;
  if(vN.y>.5){ c=vec3(.3)*lightc*.6; }
  else { float along=abs(vN.x)>.5?vL.z:vL.x; float w=mix(2.6,1.5,glassy); vec2 g=vec2(along/w+40.,vL.y/3.6); vec2 id=floor(g),f=fract(g); vec2 aa=fwidth(g)*1.2; vec2 lo=mix(vec2(.24,.26),vec2(.05,.09),glassy); vec2 m2=smoothstep(lo-aa,lo+aa,f)*(1.-smoothstep(1.-lo-aa,1.-lo+aa,f)); float win=m2.x*m2.y; win=mix(win,(1.-2.*lo.x)*(1.-2.*lo.y),smoothstep(.35,1.1,max(aa.x,aa.y)));
    float r=h1(vec3(id,vR.x*91.+vN.x*3.+vN.z*7.)); vec3 refl=skyc(reflect(V,vN)*vec3(1.,.6,1.)+vec3(0.,.12,0.)); vec3 gl=mix(vec3(.035,.045,.055)*lightc,refl,.42+.3*glassy); 
    float fl=h1(vec3(id.y,vR.y*31.,3.)); float lit=step(1.-mix(.13,.09,glassy)-.4*step(.93,fl)-.10*step(.7,vR.x),r); vec3 lc=mix(vec3(1.,.66,.34),vec3(.85,.92,1.),step(.7,fract(r*37.)))*(.25+.75*fract(r*91.)); gl+=lc*lit*uNight*.34; c=mix(wall*lightc*.55,gl,win); }
  c+=vec3(1.,.55,.25)*uNight*.05*exp(-(vW.y+46.)*.07);
  gl_FragColor=vec4(mix(c,uHaze+uGlowC*.55,1.-exp(-dist*.0014)),1.); }` }), B.length);
  const aS = new Float32Array(B.length * 4), aR = new Float32Array(B.length * 2), m = new THREE.Matrix4(); B.forEach(([x, h, z, w, d, a, b], i) => { m.makeScale(w, h, d).setPosition(x, ground, z); im.setMatrixAt(i, m); aS.set([w, h, d, 0], i * 4); aR.set([a, b], i * 2); }); geo.setAttribute('aS', new THREE.InstancedBufferAttribute(aS, 4)); geo.setAttribute('aR', new THREE.InstancedBufferAttribute(aR, 2)); im.frustumCulled = false; scene.add(im);
  const g = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: { ...outU, t: { value: 0 } }, vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }', fragmentShader: SKYF + `varying vec3 vW; uniform float t; void main(){ vec2 p=vec2(vW.x-17.,vW.z+12.); vec2 c=abs(vec2(fract(p.x/62.+.5)-.5,fract(p.y/52.+.5)-.5))*vec2(62.,52.); float sx=smoothstep(24.5,25.2,c.x),sz=smoothstep(20.5,21.2,c.y); float road=max(sx,sz); vec3 L=uDay*1.1+uHaze*.5; vec3 k=mix(vec3(.2,.2,.19),vec3(.07,.072,.076),road)*L; vec2 q=sx>.5?vec2(p.y,p.x):vec2(p.x,p.y); float lane=sx>.5?c.x-31.:c.y-26.; float dir=(sx>.5?fract(p.x/62.+.5):fract(p.y/52.+.5))>.5?1.:-1.; float car=step(.55,fract(sin(floor((q.x*dir+t*9.)/14.)*12.98+floor(q.y/30.)*7.1)*4375.5)); float fx=fract((q.x*dir+t*9.)/14.); float on=road*(1.-sx*sz)*car*smoothstep(.02,.0,abs(fx-.5)-.03)*smoothstep(1.1,.6,abs(abs(lane)-2.6)); k+=on*mix(vec3(1.4,1.25,1.),vec3(1.2,.08,.04),step(0.,dir*lane*0.+dir))*uNight*1.6; k=mix(k,vec3(.25)*L,on*(1.-uNight)*.9); k+=road*vec3(1.,.6,.3)*uNight*.035; float D=length(vW-cameraPosition); gl_FragColor=vec4(mix(k,uHaze+uGlowC*.55,1.-exp(-D*.0014)),1.); }` })); g.position.y = ground; g.frustumCulled = false; scene.add(g);
  return { tick: t => { g.material.uniforms.t.value = t % 5000; } };
}
