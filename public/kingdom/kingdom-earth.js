// PG1 City: the realistic Earth behind the globe. NASA's Blue Marble by day
// and its city lights by night, clouds, sunlit air at the edge and PG1's
// gold shield over Dublin, drawn by one small shader on a flat square: no
// 3D library. kingdom-globe.js draws the arcs and flags on top, and keeps
// its own dotted globe for a device that can't run this or before the two
// pictures arrive. The day and night halves are the real ones for now; the
// clouds are a still picture, not today's weather.
//
//   loadEarth() -> Promise<Earth | null>; earthNow() -> Earth | null
//   Earth.render({ w, h, R, cx, cy, lat, lon, sun, hits, haze, shield }) -> canvas | null

export const EARTH_IMAGES = ['/kingdom/earth-day.webp', '/kingdom/earth-layers.webp'];
export const SHIELD_RADIUS = 0.13;
const RAD = Math.PI / 180;
export const unit = (lat, lon) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];

// Where on the shield a line from `from` lands: a unit vector from the
// shield's centre, leaning up. Pure (the tests).
export function shieldHit(from, at) {
  const a = unit(...from); const d = unit(...at); const k = a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const flat = a.map((v, i) => v - d[i] * k); const n = Math.hypot(...flat) || 1;
  return flat.map((v, i) => (v / n) * 0.8 + d[i] * 0.6);
}

const VERT = `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D dayT,layT;uniform vec2 c;uniform float R,t,haze,shield,rs;uniform vec3 E,N,C,S,D;uniform vec4 hits[6];out vec4 o;
float h(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){return ns(p)*.53+ns(p*2.03+7.)*.27+ns(p*4.1+3.)*.13+ns(p*8.3+1.)*.07;}
float hx(vec2 p){vec2 r=vec2(1.,1.7320508),q=r*.5,a=mod(p,r)-q,b=mod(p-q,r)-q,g=abs(dot(a,a)<dot(b,b)?a:b);return .5-max(dot(g,vec2(.5,.8660254)),g.x);}
void main(){
  vec2 p=(gl_FragCoord.xy-c)/R;float r=length(p);vec3 col=vec3(0.);float al=0.;
  float z=sqrt(max(0.,1.-r*r));vec3 n=r<1.?E*p.x+N*p.y+C*z:normalize(E*p.x+N*p.y);
  float nd=dot(n,S);float px=1.5/R;
  if(r<1.+px){
    vec2 u=vec2(atan(n.y,n.x)/6.2831853+.5,.5-asin(clamp(n.z,-1.,1.))/3.14159265);
    vec2 gx=dFdx(u),gy=dFdy(u);gx.x-=floor(gx.x+.5);gy.x-=floor(gy.x+.5);
    vec3 d=textureGrad(dayT,u,gx,gy).rgb;d*=d;vec3 l=textureGrad(layT,u,gx,gy).rgb;
    float land=smoothstep(.35,.65,l.b);float cl=smoothstep(.05,.9,l.g*(.72+.5*fb(u*vec2(220.,110.))));
    float tw=smoothstep(-.12,.2,nd);vec3 ink=mix(vec3(.006,.022,.06)+d*.3,d*1.25,land);
    vec3 lit=ink*max(nd,0.)*2.1*mix(vec3(1.,.5,.25),vec3(1.,.97,.92),smoothstep(0.,.35,nd))*(1.-.4*cl);
    vec3 H=normalize(S+C);lit+=vec3(1.,.75,.45)*pow(max(dot(n,H),0.),220.)*(1.-land)*step(0.,nd)*.14;
    float lr=max(0.,l.r-.1)*1.1*smoothstep(.12,.45,l.b);float li=lr*lr;float gr=.55+.9*h(floor(u*vec2(2048.,1024.)));
    vec3 ng=mix(vec3(.003,.008,.022),vec3(.012,.017,.03),land)+vec3(1.,.64,.27)*(li*6.+lr*.12)*gr;
    float nt=smoothstep(.06,-.14,nd);col=lit+ng*nt*(1.-.45*cl);
    vec3 cc=mix(vec3(.022,.032,.06),mix(vec3(.7,.32,.17),vec3(.9),smoothstep(0.,.4,nd)),tw);col=mix(col,cc,cl*mix(.35,.88,tw));
    float f=pow(1.-z,3.);col+=mix(vec3(1.,.38,.12),vec3(.22,.5,1.),smoothstep(-.05,.3,nd))*f*smoothstep(-.22,.25,nd)*.9+vec3(.04,.1,.26)*f*.6;
    al=smoothstep(1.+px,1.-px,r);col*=al;
  }
  if(r>1.-px){float e=(r-1.)/.09;float a=exp(-max(e,0.)*4.2)*smoothstep(1.,.6,e);vec3 g=mix(vec3(1.,.36,.1),vec3(.25,.55,1.),clamp(smoothstep(-.02,.32,nd)+smoothstep(0.,.5,e)*.65,0.,1.))*a*(smoothstep(-.3,.2,nd)*.85+.1);col+=g*(1.-al);al=max(al,min(1.,max(g.r,g.b)*1.1));}
  if(shield>0.){
    vec3 dc=vec3(dot(D,E),dot(D,N),dot(D,C));vec2 q=(p-dc.xy)/rs;float q2=dot(q,q);
    if(q2<1.&&dc.z>-.05){float qz=sqrt(1.-q2);vec3 vn=vec3(q,qz);vec3 w=E*vn.x+N*vn.y+C*vn.z;float up=dot(w,D);
      if(up>-.18){vec3 ax=normalize(cross(vec3(0.,0.,1.),D)),ay=cross(D,ax);float ph=acos(clamp(up,-1.,1.));vec2 pl=vec2(dot(w,ax),dot(w,ay));pl=pl/max(length(pl),1e-4)*ph*6.;
        float big=smoothstep(26.,70.,rs*R);float ln=smoothstep(.06,.015,hx(pl))*big;float f=pow(1.-qz,2.2);float hot=0.;
        for(int i=0;i<6;i++){float k=hits[i].w;if(k>=0.&&k<1.){float a=acos(clamp(dot(w,hits[i].xyz),-1.,1.));hot+=exp(-pow((a-k*2.2)*7.,2.))*exp(-k*3.)*(.3+1.3*ln)+exp(-a*a*40.)*exp(-k*7.)*1.3;}}
        vec3 g=(vec3(1.,.66,.2)*(.03+f*.8+ln*(.16+f*.4))+vec3(1.,.8,.45)*hot)*shield*smoothstep(1.,1.-3./(rs*R),q2);col+=g;al=max(al,min(1.,g.r));}}
  }
  if(haze>0.){vec2 v=(gl_FragCoord.xy-c)/900.;float a=0.;vec3 k=vec3(0.);for(int i=0;i<2;i++){float s=fract(float(i)*.5+haze*.9);float m=fb(v*(9./(.4+s*2.))+float(i)*19.);float e=smoothstep(.7-haze*.7,1.-haze*.5,m)*sin(s*3.1416);k=mix(k,mix(vec3(.02,.035,.075),vec3(.3,.36,.5),smoothstep(.25,.8,m)),e);a=max(a,e);}a=max(a,smoothstep(.6,1.,haze));col=mix(col,mix(vec3(.05,.075,.14),k,.75),a);al=mix(al,1.,a);}
  col=clamp((col*(2.51*col+.03))/(col*(2.43*col+.59)+.14),0.,1.);col=pow(col,vec3(1./2.2));o=vec4(min(col,vec3(1.)),1.)*vec4(1.,1.,1.,al);o.rgb=min(o.rgb,vec3(al));
}`;

function build(images) {
  const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2;
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr); const U = (n) => gl.getUniformLocation(pr, n);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  images.forEach((img, i) => {
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  });
  gl.uniform1i(U('dayT'), 0); gl.uniform1i(U('layT'), 1);
  const u = Object.fromEntries(['c', 'R', 'haze', 'shield', 'rs', 'E', 'N', 'C', 'S', 'D', 'hits'].map((n) => [n, U(n)]));
  let lost = false; canvas.addEventListener('webglcontextlost', () => { lost = true; });
  return {
    get lost() { return lost || gl.isContextLost(); },
    render({ w, h, R, cx, cy, lat, lon, sun, at, hits = [], haze = 0, shield = 1 }) {
      if (lost || gl.isContextLost()) return null;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      const la = lat * RAD; const lo = lon * RAD; const hv = new Float32Array(24).fill(-1); hits.slice(0, 6).forEach((x, i) => hv.set([...x.dir, x.age], i * 4));
      gl.uniform2f(u.c, cx, h - cy); gl.uniform1f(u.R, R); gl.uniform1f(u.haze, haze); gl.uniform1f(u.shield, shield); gl.uniform1f(u.rs, SHIELD_RADIUS);
      gl.uniform3f(u.E, -Math.sin(lo), Math.cos(lo), 0); gl.uniform3f(u.N, -Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)); gl.uniform3f(u.C, ...unit(lat, lon));
      gl.uniform3f(u.S, ...unit(...sun)); gl.uniform3f(u.D, ...unit(...at)); gl.uniform4fv(u.hits, hv);
      gl.drawArrays(gl.TRIANGLES, 0, 3); return canvas;
    }
  };
}

let ready = null; let pending = null;
export const earthNow = () => (ready && !ready.lost ? ready : null);
export function loadEarth() {
  if (earthNow()) return Promise.resolve(ready);
  if (!pending) {
    const get = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => (i.decode ? i.decode().then(() => ok(i), () => ok(i)) : ok(i)); i.onerror = no; i.src = src; });
    pending = Promise.all(EARTH_IMAGES.map(get)).then((im) => { ready = build(im); return ready; }).catch(() => null).finally(() => { pending = null; });
  }
  return pending;
}
