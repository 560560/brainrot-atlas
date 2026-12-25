// A restrictive CSP can disable WebAssembly even when the API exists.
const decoderReady=import('./vendor/decode.js').then(async ({MeshoptDecoder})=>{
  if(!MeshoptDecoder.supported)throw new Error('Wasm unavailable');
  await MeshoptDecoder.ready;
  return MeshoptDecoder;
}).catch(async()=> (await import('./vendor/decode-js.js')).MeshoptDecoder);

// The build packs 3 signed coordinates, occlusion, metal, normal, roughness and sRGB-like pigment into 16 bytes.
const vertex = `#version 300 es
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
}`;
const fragment = `#version 300 es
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
}`;

function link(gl){
  const program=gl.createProgram();
  for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const s=gl.createShader(type);
    gl.shaderSource(s,src);
    gl.compileShader(s);
    gl.attachShader(program,s);
    gl.deleteShader(s);
  }
  gl.linkProgram(program);
  return program;
}

function use(gl,program){
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
    const msg='WebGL: '+gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(msg);
  }
  gl.useProgram(program);
}

export async function decode(data) {
  const MeshoptDecoder=await decoderReady;
  const [count,length,opaque,offset]=new Uint32Array(data,0,4);
  const [width,height,cx,cy,radius]=new Float32Array(data,16,5);
  if(count>200000||length>900000||opaque>length||offset+36>=data.byteLength)throw new Error('Malformed model');
  const points=new Uint8Array(count*16);
  const bytes=count<=65535?2:4;
  const index=new Uint8Array(length*bytes);
  MeshoptDecoder.decodeVertexBuffer(points,count,16,new Uint8Array(data,36,offset));
  MeshoptDecoder.decodeIndexBuffer(index,length,bytes,new Uint8Array(data,36+offset));
  return {points,index,bytes,opaque,length,width,height,cx,cy,radius};
}

function context(canvas,offline){
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:false,
    preserveDrawingBuffer:offline,powerPreference:'low-power',stencil:false});
  if(!gl)throw new Error('WebGL 2 unavailable');
  return gl;
}

// Keep the build-time API synchronous for the portrait exporter.
export function viewer(canvas,offline=false){
  const gl=context(canvas,offline);
  return renderer(canvas,gl,link(gl));
}

export async function prepareViewer(canvas){
  const gl=context(canvas,false);
  const parallel=gl.getExtension('KHR_parallel_shader_compile');
  const program=link(gl);
  if(parallel){
    while(!gl.getProgramParameter(program,parallel.COMPLETION_STATUS_KHR)){
      if(gl.isContextLost())throw new Error('WebGL context lost');
      await new Promise(resolve=>requestAnimationFrame(resolve));
    }
  }
  return renderer(canvas,gl,program);
}

function renderer(canvas,gl,program){
  use(gl,program);
  const coord=name=>gl.getUniformLocation(program,name);
  const uniforms=['turn','scale','center','alpha'].map(coord);
  const vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo=gl.createBuffer(),ibo=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,vbo);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ibo);
  for(const [i,n,type,offset] of [[0,3,gl.SHORT,0],[1,2,gl.UNSIGNED_BYTE,6],[2,3,gl.BYTE,8],[3,1,gl.UNSIGNED_BYTE,11],[4,3,gl.UNSIGNED_BYTE,12]]){
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,n,type,true,16,offset);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0,0,0,0);
  let current;
  const matrix=new Float32Array(9);
  return {
    load(model){
      current=model;
      gl.bufferData(gl.ARRAY_BUFFER,model.points,gl.STATIC_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,model.index,gl.STATIC_DRAW);
    },
    // Orthographic framing provides the same silhouette on a poster, phone and wide screen.
    draw(yaw=0,pitch=0,zoom=1,relativeSize=1){
      if(!current)return;
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch+.17),d=Math.sin(pitch+.17);
      matrix.set([a,b*d,-b*c,0,c,d,b,-a*d,a*c]);
      const {width,height,cx,cy,opaque,length,bytes,radius}=current;
      const aspect=canvas.width/canvas.height;
      const fit=Math.max(height,width);
      const movement=Math.min(1,Math.hypot(Math.sin(yaw*.5)*2,pitch)*1.3);
      const space=fit+Math.max(0,2*radius-fit)*movement;
      const scale=1.86*zoom*relativeSize/space;
      gl.uniformMatrix3fv(uniforms[0],false,matrix);
      gl.uniform2f(uniforms[1],scale/aspect,scale);
      gl.uniform2f(uniforms[2],cx*(1-movement),cy*(1-movement));
      gl.uniform1f(uniforms[3],1);
      const type=bytes===2?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT;
      gl.drawElements(gl.TRIANGLES,opaque,type,0);
      if(length>opaque){
        gl.enable(gl.CULL_FACE);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(uniforms[3],.15);
        gl.drawElements(gl.TRIANGLES,length-opaque,type,opaque*bytes);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
      }
      return height/space;
    },
    release(){
      current=null;
      gl.bufferData(gl.ARRAY_BUFFER,0,gl.STATIC_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,0,gl.STATIC_DRAW);
    },
    dispose(){
      current=null;
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ibo);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    }
  };
}
