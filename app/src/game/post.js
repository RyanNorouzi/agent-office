// camera look: contact shading, glow around bright things, film-like tones, light sharpening
import * as THREE from 'three';
const VS = 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }';
const mat = (fs, uniforms, o = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 u;\n' + fs, uniforms, depthTest: false, depthWrite: false, ...o });
const RT = (w, h, type, o = {}) => new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false, ...o });
const LIN = 'uniform float near,far; float lin(float d){ return near*far/(far-d*(far-near)); }\n';
export class Post {
  constructor(renderer, camera) {
    this.r = renderer; this.cam = camera; this.samples = 4; this.ao = true; this.scene = new THREE.Scene(); this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.q.frustumCulled = false; this.scene.add(this.q); this.oc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const U = v => ({ value: v }); this.near = U(.05); this.far = U(900); this.t = U(0); const cam = { near: this.near, far: this.far };
    this.mAO = mat(LIN + `uniform highp sampler2D d; uniform vec2 px,ta; uniform float t;
vec3 pos(vec2 p){ float z=lin(texture2D(d,p).r); return vec3((p*2.-1.)*ta*z,-z); }
void main(){
  float d0=texture2D(d,u).r; if(d0>=.99999){ gl_FragColor=vec4(1.,1.,0.,1.); return; }
  vec3 p=pos(u); vec3 l=pos(u-vec2(px.x,0.)),r=pos(u+vec2(px.x,0.)),b=pos(u-vec2(0.,px.y)),a=pos(u+vec2(0.,px.y));
  vec3 dx=abs(l.z-p.z)<abs(r.z-p.z)?p-l:r-p, dy=abs(b.z-p.z)<abs(a.z-p.z)?p-b:a-p; vec3 n=normalize(cross(dx,dy));
  float R=.55, sr=clamp(R/(-p.z*ta.y*2.),0.,.22); vec2 g=floor(gl_FragCoord.xy); vec2 g4=mod(g,4.); float nz=(mod(g4.x+g4.y*2.,4.)*4.+g4.y+.5)/16., n2=fract(nz*5.+g4.x*.25);
  float o=0.,w=0.;
  for(int i=0;i<3;i++){ float an=(float(i)+nz)*1.0471976; vec2 dir=vec2(cos(an),sin(an))*vec2(px.x/px.y,1.);
    for(int s=0;s<2;s++){ float sg=s==0?1.:-1.; float h=0.;
      for(int k=0;k<4;k++){ float st=(float(k)+n2+.08)/4.; vec2 q=u+dir*sg*st*st*sr; vec3 v=pos(q)-p; float L=length(v); float c=max(0.,dot(v/L,n)-.12); h=max(h,c*(1.-smoothstep(R*.35,R,L))); }
      o+=h; w+=1.; } }
  float A=1.-o/w*1.25*smoothstep(34.,14.,-p.z); gl_FragColor=vec4(clamp(A,0.,1.),0.,-p.z,1.); }`, { d: U(null), px: U(new THREE.Vector2()), ta: U(new THREE.Vector2()), t: this.t, ...cam });
    this.mBlur = mat(`uniform sampler2D a; uniform vec2 px; void main(){ vec4 c=texture2D(a,u); float s=c.r,w=1.; for(int i=-2;i<=2;i++){ if(i==0) continue; vec4 q=texture2D(a,u+px*float(i)); float k=(abs(i)==2?.5:1.)*max(0.,1.-abs(q.b-c.b)/(c.b*.05+.03)); s+=q.r*k; w+=k; } gl_FragColor=vec4(s/w,0.,c.b,1.); }`, { a: U(null), px: U(new THREE.Vector2()) });
    this.mDown = mat(`uniform sampler2D a; uniform vec2 px; uniform float first; vec3 s(vec2 o){ vec3 c=min(texture2D(a,u+o*px).rgb,vec3(60.)); return first>.5?c/(1.+max(c.r,max(c.g,c.b))*.15):c; } void main(){ vec3 c=s(vec2(0.))*4.+s(vec2(1.,1.))+s(vec2(-1.,1.))+s(vec2(1.,-1.))+s(vec2(-1.,-1.)); gl_FragColor=vec4(c/8.,1.); }`, { a: U(null), px: U(new THREE.Vector2()), first: U(0) });
    this.mUp = mat(`uniform sampler2D a,b; uniform vec2 px; void main(){ vec3 c=vec3(0.); for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){ float w=(x==0?2.:1.)*(y==0?2.:1.); c+=texture2D(b,u+vec2(x,y)*px).rgb*w; } gl_FragColor=vec4(texture2D(a,u).rgb+c/16.*.85,1.); }`, { a: U(null), b: U(null), px: U(new THREE.Vector2()) });
    this.mComp = mat(`uniform sampler2D c,b; uniform sampler2D ao; uniform highp sampler2D d; uniform float ex,bloom,t,fade,useAO; uniform vec2 apx; uniform vec3 wb;` + LIN + `
vec3 agx(vec3 v){ const mat3 I=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); const mat3 O=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
  v=I*v; v=clamp((log2(max(v,1e-10))+12.47393)/16.5,0.,1.); vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;
  float l=dot(v,vec3(.2126,.7152,.0722)); v=pow(max(v,0.),vec3(1.12)); v=l+(v-l)*1.10; v=O*v; return clamp(v,0.,1.); }
void main(){ vec3 x=texture2D(c,u).rgb; float dz=texture2D(d,u).r;
  if(useAO>.5&&dz<.99999){ float z=lin(dz),s=0.,w=0.; for(int i=0;i<4;i++){ vec2 o=vec2(i&1,i>>1)-.5; vec4 a=texture2D(ao,u+o*apx); float k=1./(abs(a.b-z)/z+.004); s+=a.r*k; w+=k; } float A=s/w; float L=dot(x,vec3(.333))*ex; A=mix(A,1.,smoothstep(1.2,4.,L)); x*=mix(vec3(A),vec3(1.),x/(x+.6)*(1.-A)*.25+.0); }
  x+=texture2D(b,u).rgb*bloom; vec2 q=u-.5; x*=1.-dot(q,q)*.42; x=agx(x*ex*wb);
  float g=fract(sin(dot(gl_FragCoord.xy+fract(t)*vec2(37.,17.),vec2(12.9898,78.233)))*43758.5453)-.5; x+=g*.014*(1.-x*.6); x*=fade; gl_FragColor=vec4(x,1.); }`, { c: U(null), b: U(null), ao: U(null), d: U(null), ex: U(1), bloom: U(.05), t: this.t, fade: U(1), useAO: U(1), apx: U(new THREE.Vector2()), wb: U(new THREE.Vector3(1, 1, 1)), ...cam });
    // AgX output is display-encoded already
    this.mOut = mat(`uniform sampler2D a; uniform vec2 px; uniform float sh; void main(){ vec3 c=texture2D(a,u).rgb,n=texture2D(a,u+vec2(0.,px.y)).rgb,s=texture2D(a,u-vec2(0.,px.y)).rgb,e=texture2D(a,u+vec2(px.x,0.)).rgb,w=texture2D(a,u-vec2(px.x,0.)).rgb; vec3 mn=min(c,min(min(n,s),min(e,w))),mx=max(c,max(max(n,s),max(e,w))); vec3 k=sqrt(clamp(min(mn,1.-mx)/max(mx,.001),0.,1.))*-sh; gl_FragColor=vec4(clamp((c+(n+s+e+w)*k)/(1.+4.*k),0.,1.),1.); }`, { a: U(null), px: U(new THREE.Vector2()), sh: U(.13) });
  }
  setSize(w, h) {
    w = Math.max(64, Math.round(w)); h = Math.max(64, Math.round(h)); if (this.w === w && this.h === h && this.ms === this.samples) return; this.w = w; this.h = h; this.ms = this.samples; this.dispose();
    const HF = THREE.HalfFloatType, dt = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); dt.format = THREE.DepthFormat;
    this.main = RT(w, h, HF, { depthBuffer: true, samples: this.samples, depthTexture: dt }); const aw = w >> 1, ah = h >> 1; this.a0 = RT(aw, ah, HF); this.a1 = RT(aw, ah, HF); this.ldr = RT(w, h, THREE.UnsignedByteType);
    this.d = []; let x = w, y = h; for (let i = 0; i < 6; i++) { x = Math.max(2, x >> 1); y = Math.max(2, y >> 1); this.d.push([RT(x, y, HF), RT(x, y, HF)]); }
  }
  dispose() { for (const t of [this.main, this.a0, this.a1, this.ldr, ...(this.d || []).flat()]) { t?.depthTexture?.dispose(); t?.dispose(); } }
  pass(m, t) { this.q.material = m; this.r.setRenderTarget(t); this.r.render(this.scene, this.oc); }
  render(scene, o) {
    const r = this.r, c = this.cam; this.near.value = c.near; this.far.value = c.far; this.t.value = o.time % 10; r.setRenderTarget(this.main); r.clear(); r.render(scene, c);
    const ta = Math.tan(c.fov * Math.PI / 360);
    if (this.ao) {
      let U = this.mAO.uniforms; U.d.value = this.main.depthTexture; U.px.value.set(1 / this.a0.width, 1 / this.a0.height); U.ta.value.set(ta * c.aspect, ta); this.pass(this.mAO, this.a0);
      U = this.mBlur.uniforms; U.a.value = this.a0.texture; U.px.value.set(1 / this.a0.width, 0); this.pass(this.mBlur, this.a1); U.a.value = this.a1.texture; U.px.value.set(0, 1 / this.a0.height); this.pass(this.mBlur, this.a0);
    }
    let src = this.main; this.d.forEach(([t], i) => { const U = this.mDown.uniforms; U.a.value = src.texture; U.px.value.set(1 / src.width, 1 / src.height); U.first.value = i ? 0 : 1; this.pass(this.mDown, t); src = t; });
    for (let i = this.d.length - 2; i >= 0; i--) { const U = this.mUp.uniforms, up = i === this.d.length - 2 ? this.d[i + 1][0] : this.d[i + 1][1]; U.a.value = this.d[i][0].texture; U.b.value = up.texture; U.px.value.set(1 / up.width, 1 / up.height); this.pass(this.mUp, this.d[i][1]); }
    let U = this.mComp.uniforms; U.c.value = this.main.texture; U.b.value = this.d[0][1].texture; U.ao.value = this.a0.texture; U.d.value = this.main.depthTexture; U.ex.value = o.exposure; U.bloom.value = o.bloom ?? .022; U.fade.value = o.fade ?? 1; U.useAO.value = this.ao ? 1 : 0; U.apx.value.set(1 / this.a0.width, 1 / this.a0.height); if (o.wb) U.wb.value.copy(o.wb); this.pass(this.mComp, this.ldr);
    U = this.mOut.uniforms; U.a.value = this.ldr.texture; U.px.value.set(1 / this.w, 1 / this.h); this.pass(this.mOut, null);
  }
}
