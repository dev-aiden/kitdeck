import pty from "node-pty"; import {mkdirSync,writeFileSync,readdirSync,readFileSync,existsSync} from "node:fs"; import {join} from "node:path";
const R="\x1b]7501;?:states=idle,working,blocked,done,error";
const keys=(s,up)=>[...s].map(c=>`\x1b[0;0;${c.charCodeAt(0)};1;0;1_`+(up?`\x1b[0;0;${c.charCodeAt(0)};0;0;1_`:"")).join("");
const vk=(s)=>[...s].map(c=>{const n=c.charCodeAt(0);const v=n===27?27:n===7?71:(/[a-z0-9]/i.test(c)?c.toUpperCase().charCodeAt(0):0);return `\x1b[${v};0;${n};1;0;1_`}).join("");
const K=keys(R+"\x1b\\"); const V={}; for(let i=0;i<4;i++){V["title"+i]=1;V["both"+i]=2;} V.queryonly=3;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
await Promise.all(Object.entries(V).map(async([n,reply])=>{
 const H=`C:\\probe\\${n}`,P=H+"\\p"; mkdirSync(join(H,".claude"),{recursive:true}); mkdirSync(P,{recursive:true});
 writeFileSync(join(H,".claude.json"),JSON.stringify({hasCompletedOnboarding:true,projects:{[P]:{hasTrustDialogAccepted:true},[P.replaceAll("\\","/")]:{hasTrustDialogAccepted:true}},customApiKeyResponses:{approved:["x".repeat(20)]}}));
 const env={...process.env,USERPROFILE:H,HOME:H,ANTHROPIC_API_KEY:"x".repeat(24),ANTHROPIC_BASE_URL:"http://127.0.0.1:9",DISABLE_AUTOUPDATER:"1",TERM:"xterm-256color",COLORTERM:"truecolor"};
 for(const k of Object.keys(env)) if(/^(GITHUB|CI$|RUNNER)/.test(k)) delete env[k];
 const p=pty.spawn("cmd.exe",["/d","/c","claude --debug"],{cwd:P,env,cols:100,rows:30}); let o="",at=[],t=Date.now();
 let early=0; p.onData(d=>{o+=d; if(reply!==3&&!early&&o.includes("\x1b]0;Claude Code\x07")){early=Date.now()-t;p.write(K)} const c=o.split("\x1b]7501;?").length-1;if(c>at.length){at.push(Date.now()-t);if(reply>1)p.write(K)}});
 await wait(25000);
 console.log("PROBE",n,"early",early,"query",at.join(),"states",JSON.stringify(o.match(/\x1b\]7501;st[^\x07\x1b]*/g)),"garbage",/states=|idle,work/.test(o));
 try{p.kill()}catch{}
}));
process.exit(0);
