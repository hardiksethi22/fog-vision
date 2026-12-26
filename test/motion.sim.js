// Known-answer check for motion.js: node test/motion.sim.js [scene number]. Simulated scenes, not evidence of real-world performance.
const {Engine}=require('./motion.js');
const W=480,H=270,f=0.85*W;
function rng(s){return()=>((s=Math.imul(s^s>>>15,1|s)+0x6D2B79F5|0),((s^s>>>14)>>>0)/4294967296);}
function run(sc){
  const r=rng(sc.seed||7), dots=[]; // static world: road marks, posts, bushes
  for(let i=0;i<900;i++) dots.push({X:(r()-.5)*24,Y:1.3,Z:r()*90,s:.12+.2*r(),c:r()<.5?-1:1});
  for(let i=0;i<260;i++){const side=r()<.5?-1:1;dots.push({X:side*(4+r()*10),Y:1.3-r()*4,Z:r()*90,s:.15+.3*r(),c:r()<.5?-1:1});}
  const objTex=[...Array(60)].map(()=>[r(),r(),.05+.07*r(),r()<.5?-1:1]);
  const e=new Engine({sens:.5}); let cam=0,hit=0,fp=0,n=0,ms=0,first=null,states={},kinds={};
  for(let k=0;k<75;k++){const t=k/15; cam=sc.v*t;
    const g=new Float32Array(W*H).fill(105), yaw=.004*Math.sin(t*3.1)*(sc.shake??1), pit=.005*Math.sin(t*7.7)*(sc.shake??1);
    const put=(X,Y,Z,s,c,amp)=>{if(Z<2.5)return;const x=W/2+f*(X/Z+yaw),y=H/2+f*(Y/Z+pit),q=Math.max(.7,f*s/Z),T=Math.exp(-(sc.beta??.03)*Z);
      if(x<-q||y<-q||x>W+q||y>H+q)return;
      for(let j=Math.max(0,Math.floor(y-q));j<=Math.min(H-1,y+q);j++)for(let i=Math.max(0,Math.floor(x-q));i<=Math.min(W-1,x+q);i++){const d=Math.hypot(i-x,j-y)/q;if(d<1){const w=Math.min(1,(1-d)*q);g[j*W+i]+=w*c*amp*T;}}};
    for(const d of dots){let Z=((d.Z-cam)%90+90)%90;put(d.X,d.Y,Z,d.s,d.c,55);}
    let gt=null; if(sc.obj){const o=sc.obj(t,cam);const Z=o.Z;if(Z>3){
      const x0=W/2+f*((o.X-o.w/2)/Z+yaw),x1=W/2+f*((o.X+o.w/2)/Z+yaw),y1=H/2+f*(1.3/Z+pit),y0=y1-f*o.h/Z;gt=[x0,y0,x1,y1];
      const T=Math.exp(-(sc.beta??.03)*Z);for(let j=Math.max(0,y0|0);j<Math.min(H,y1);j++)for(let i=Math.max(0,x0|0);i<Math.min(W,x1);i++)g[j*W+i]=105-40*T;
      for(const [a,b,s,c] of objTex)put(o.X+(a-.5)*o.w,1.3-b*o.h,Z,s*o.w*1.2,c,50);}}
    const u=new Uint8Array(W*H);for(let i=0;i<u.length;i++)u[i]=Math.max(0,Math.min(255,g[i]+(r()+r()+r()-1.5)*(sc.noise??4)));
    const t0=performance.now(),R=e.step(u,W,H,t);ms+=performance.now()-t0;states[R.state]=(states[R.state]||0)+1;
    if(k<12)continue; n++; let h=false;
    for(const b of R.boxes){const cx=(b.x+b.w/2)*W,cy=(b.y+b.h/2)*H;if(gt&&cx>gt[0]-8&&cx<gt[2]+8&&cy>gt[1]-8&&cy<gt[3]+8){h=true;kinds[b.kind]=(kinds[b.kind]||0)+1}else fp++;}
    if(h){hit++;if(first===null)first=t;}
  }
  console.log(sc.name.padEnd(46),'object marked',sc.obj?(100*hit/n).toFixed(0).padStart(3)+'%':'  - ','| wrong boxes/frame',(fp/n).toFixed(2),'kinds',JSON.stringify(kinds),'|',(ms/75).toFixed(1)+'ms',JSON.stringify(states));
}
const S=[
 {name:'driving 40 km/h, nothing moving',v:11},
 {name:'driving 40 km/h, nothing moving, dense, noisy',v:11,beta:.07,noise:10},
 {name:'parked, nothing moving',v:0},
 {name:'pedestrian crossing 1.4 m/s, 25->14 m',v:2.2,obj:t=>({X:-3.5+1.4*t,Z:25-2.2*t,w:.6,h:1.7})},
 {name:'pedestrian crossing at 40 km/h from 60 m',v:11,obj:t=>({X:-3.5+1.4*t,Z:62-11*t,w:.6,h:1.7})},
 {name:'car crossing 8 m/s at 40 km/h',v:11,obj:t=>({X:-20+8*t,Z:65-11*t,w:4,h:1.5})},
 {name:'car ahead, same speed, 18 m',v:11,obj:t=>({X:0,Z:18,w:1.8,h:1.5})},
 {name:'car ahead pulling away',v:11,obj:t=>({X:0,Z:12+4*t,w:1.8,h:1.5})},
 {name:'oncoming car in next lane, 40 km/h each',v:11,obj:t=>({X:3,Z:115-22*t,w:1.8,h:1.5})},
 {name:'parked, pedestrian crossing',v:0,obj:t=>({X:-3+1.4*t,Z:15,w:.6,h:1.7})},
 {name:'parked, car approaching',v:0,obj:t=>({X:1,Z:60-10*t,w:1.8,h:1.5})},
 {name:'static car by the road (should NOT be marked)',v:11,obj:(t,c)=>({X:-4,Z:70-c,w:1.8,h:1.5})},
];
const only=process.argv[2]; S.forEach((s,i)=>{if(!only||+only===i)run(s)});
