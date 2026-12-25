const C=import("./vendor/decode.js").then(async({MeshoptDecoder:o})=>{if(!o.supported)throw new Error("Wasm unavailable");return await o.ready,o}).catch(async()=>(await import("./vendor/decode-js.js")).MeshoptDecoder),M=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec2 properties;
layout(location=2) in vec3 normal;
layout(location=3) in float roughness;
layout(location=4) in vec3 pigment;
uniform mat3 turn;
uniform vec2 center;
uniform vec2 scale;
out vec3 N;
out vec3 base;
out vec3 finish;
out vec3 world;
void main(){
  world=turn*position;
  gl_Position=vec4((world.xy-center)*scale,-world.z*.42,1.);
  N=turn*normal;
  base=pigment*pigment;
  finish=vec3(properties.x,properties.y,roughness);
}`,G=`#version 300 es
precision highp float;
in vec3 N;
in vec3 base;
in vec3 finish;
in vec3 world;
uniform float alpha;
out vec4 outColor;
float spot(vec3 n,vec3 l,float power) {
  return pow(max(0.,dot(n,normalize(vec3(0.,0.,1.)+normalize(l)))),power);
}
void main() {
  vec3 n=normalize(N);
  if(n.z<0.)n=-n;
  float ao=finish.x, metal=finish.y, rough=finish.z;
  vec3 key=normalize(vec3(-.57,.79,.62));
  float sky=.5+.5*n.y;
  vec3 diffuse=mix(vec3(.39,.30,.27),vec3(.52,.67,.85),sky)*.80;
  diffuse+=vec3(1.,.945,.84)*max(0.,(dot(n,key)+.14)/1.14)*.94;
  diffuse+=vec3(.54,.82,1.)*max(0.,dot(n,normalize(vec3(.92,.17,.48))))*.27;
  vec3 color=base*diffuse;
  float fres=pow(1.-clamp(n.z,0.,1.),3.);
  vec3 reflection=reflect(vec3(0.,0.,-1.),n);
  vec3 studio=mix(vec3(.16,.19,.27),vec3(.9,1.08,1.2),smoothstep(-.19,.25,reflection.y));
  studio+=vec3(.88,.74,.62)*smoothstep(.76,.97,reflection.y);
  studio+=vec3(1.,.86,.70)*(1.-smoothstep(-.96,-.81,reflection.y))*.45;
  float stripe=1.-smoothstep(.07,.22,abs(reflection.y+.19));
  studio*=1.-.49*stripe;
  color=mix(color,base*(studio+.27),metal);
  float gloss=1.-rough;
  float spec=spot(n,key,18.+gloss*gloss*174.)*(.018+pow(gloss,3.)*.45)
    +spot(n,vec3(.86,1.,-.39),58.)*(.055+.16*gloss)
    +spot(n,vec3(-.75,.46,-.57),32.)*(.065+.18*gloss);
  color+=vec3(1.,.97,.94)*spec*(1.+metal*3.);
  color+=vec3(.6,.81,1.)*fres*(.068+max(0.,n.y)*.20);
  color+=vec3(1.,.84,.53)*pow(max(0.,dot(n,normalize(vec3(-.46,1.,-.26)))),4.)*.16;
  color*=ao*ao*.66+ao*.34;
  color=mix(color,vec3(1.)-.18*exp(-max(color-.82,0.)/.18),step(.82,color));
  float opacity=alpha<1.?min(.78,alpha*.6+spec*1.65+fres*.5):1.;
  outColor=vec4(pow(max(color,vec3(.0001)),vec3(.47)),opacity);
}`;function N(o){const e=o.createProgram();for(const[t,a]of[[o.VERTEX_SHADER,M],[o.FRAGMENT_SHADER,G]]){const r=o.createShader(t);o.shaderSource(r,a),o.compileShader(r),o.attachShader(e,r),o.deleteShader(r)}return o.linkProgram(e),e}function H(o,e){if(!o.getProgramParameter(e,o.LINK_STATUS)){const t="WebGL: "+o.getProgramInfoLog(e);throw o.deleteProgram(e),new Error(t)}o.useProgram(e)}async function z(o){const e=await C,[t,a,r,f]=new Uint32Array(o,0,4),[m,p,c,d,n]=new Float32Array(o,16,5);if(t>2e5||a>9e5||r>a||f+36>=o.byteLength)throw new Error("Malformed model");const i=new Uint8Array(t*16),s=t<=65535?2:4,u=new Uint8Array(a*s);return e.decodeVertexBuffer(i,t,16,new Uint8Array(o,36,f)),e.decodeIndexBuffer(u,a,s,new Uint8Array(o,36+f)),{points:i,index:u,bytes:s,opaque:r,length:a,width:m,height:p,cx:c,cy:d,radius:n}}function B(o,e){const t=o.getContext("webgl2",{alpha:!0,antialias:!0,premultipliedAlpha:!1,preserveDrawingBuffer:e,powerPreference:"low-power",stencil:!1});if(!t)throw new Error("WebGL 2 unavailable");return t}function Y(o,e=!1){const t=B(o,e);return U(o,t,N(t))}async function O(o){const e=B(o,!1),t=e.getExtension("KHR_parallel_shader_compile"),a=N(e);if(t)for(;!e.getProgramParameter(a,t.COMPLETION_STATUS_KHR);){if(e.isContextLost())throw new Error("WebGL context lost");await new Promise(r=>requestAnimationFrame(r))}return U(o,e,a)}function U(o,e,t){H(e,t);const a=n=>e.getUniformLocation(t,n),r=["turn","scale","center","alpha"].map(a),f=e.createVertexArray();e.bindVertexArray(f);const m=e.createBuffer(),p=e.createBuffer();e.bindBuffer(e.ARRAY_BUFFER,m),e.bindBuffer(e.ELEMENT_ARRAY_BUFFER,p);for(const[n,i,s,u]of[[0,3,e.SHORT,0],[1,2,e.UNSIGNED_BYTE,6],[2,3,e.BYTE,8],[3,1,e.UNSIGNED_BYTE,11],[4,3,e.UNSIGNED_BYTE,12]])e.enableVertexAttribArray(n),e.vertexAttribPointer(n,i,s,!0,16,u);e.enable(e.DEPTH_TEST),e.clearColor(0,0,0,0);let c;const d=new Float32Array(9);return{load(n){c=n,e.bufferData(e.ARRAY_BUFFER,n.points,e.STATIC_DRAW),e.bufferData(e.ELEMENT_ARRAY_BUFFER,n.index,e.STATIC_DRAW)},draw(n=0,i=0,s=1,u=1){if(!c)return;e.viewport(0,0,o.width,o.height),e.clear(e.COLOR_BUFFER_BIT|e.DEPTH_BUFFER_BIT);const h=Math.cos(n),v=Math.sin(n),E=Math.cos(i+.17),A=Math.sin(i+.17);d.set([h,v*A,-v*E,0,E,A,v,-h*A,h*E]);const{width:L,height:y,cx:F,cy:D,opaque:l,length:_,bytes:x,radius:I}=c,P=o.width/o.height,R=Math.max(y,L),w=Math.min(1,Math.hypot(Math.sin(n*.5)*2,i)*1.3),b=R+Math.max(0,2*I-R)*w,T=1.86*s*u/b;e.uniformMatrix3fv(r[0],!1,d),e.uniform2f(r[1],T/P,T),e.uniform2f(r[2],F*(1-w),D*(1-w)),e.uniform1f(r[3],1);const S=x===2?e.UNSIGNED_SHORT:e.UNSIGNED_INT;return e.drawElements(e.TRIANGLES,l,S,0),_>l&&(e.enable(e.CULL_FACE),e.enable(e.BLEND),e.blendFuncSeparate(e.SRC_ALPHA,e.ONE_MINUS_SRC_ALPHA,e.ONE,e.ONE_MINUS_SRC_ALPHA),e.uniform1f(r[3],.15),e.drawElements(e.TRIANGLES,_-l,S,l*x),e.disable(e.BLEND),e.disable(e.CULL_FACE)),y/b},release(){c=null,e.bufferData(e.ARRAY_BUFFER,0,e.STATIC_DRAW),e.bufferData(e.ELEMENT_ARRAY_BUFFER,0,e.STATIC_DRAW)},dispose(){c=null,e.deleteBuffer(m),e.deleteBuffer(p),e.deleteVertexArray(f),e.deleteProgram(t)}}}export{z as decode,O as prepareViewer,Y as viewer};
