import pty from "node-pty"; import {mkdirSync,writeFileSync,readdirSync,readFileSync,existsSync} from "node:fs"; import {join} from "node:path";
const R="\x1b]7501;?:states=idle,working,blocked,done,error";
const keys=(s,up)=>[...s].map(c=>`\x1b[0;0;${c.charCodeAt(0)};1;0;1_`+(up?`\x1b[0;0;${c.charCodeAt(0)};0;0;1_`:"")).join("");
const vk=(s)=>[...s].map(c=>{const n=c.charCodeAt(0);const v=n===27?27:n===7?71:(/[a-z0-9]/i.test(c)?c.toUpperCase().charCodeAt(0):0);return `\x1b[${v};0;${n};1;0;1_`}).join("");
const V={none:"",rawST:R+"\x1b\\",rawBEL:R+"\x07",keyST:keys(R+"\x1b\\"),keyBEL:keys(R+"\x07"),keyUp:keys(R+"\x1b\\",1),vkST:vk(R+"\x1b\\"),vkBEL:vk(R+"\x07"),keyShort:keys("\x1b]7501;?\x1b\\")};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
await Promise.all(Object.entries(V).map(async([n,reply])=>{
 const H=`C:\\probe\\${n}`,P=H+"\\p"; mkdirSync(join(H,".claude"),{recursive:true}); mkdirSync(P,{recursive:true});
 writeFileSync(join(H,".claude.json"),JSON.stringify({hasCompletedOnboarding:true,projects:{[P]:{hasTrustDialogAccepted:true},[P.replaceAll("\\","/")]:{hasTrustDialogAccepted:true}},customApiKeyResponses:{approved:["x".repeat(20)]}}));
 const env={...process.env,USERPROFILE:H,HOME:H,ANTHROPIC_API_KEY:"x".repeat(24),ANTHROPIC_BASE_URL:"http://127.0.0.1:9",DISABLE_AUTOUPDATER:"1",TERM:"xterm-256color",COLORTERM:"truecolor"};
 for(const k of Object.keys(env)) if(/^(GITHUB|CI$|RUNNER)/.test(k)) delete env[k];
 const p=pty.spawn("cmd.exe",["/d","/c","claude --debug"],{cwd:P,env,cols:100,rows:30}); let o="",at=[],t=Date.now();
 p.onData(d=>{o+=d;const c=o.split("\x1b]7501;?").length-1;if(c>at.length){at.push(Date.now()-t);if(reply)p.write(reply)}});
 await wait(25000);
 console.log("PROBE",n,"queries at",at.join(),"states",JSON.stringify(o.match(/\x1b\]7501[^\x07\x1b]*/g)),"head",JSON.stringify(o.slice(0,260)),"tail",JSON.stringify(o.slice(-300)));
 const d=join(H,".claude","debug"); if(existsSync(d)) for(const f of readdirSync(d)) for(const l of readFileSync(join(d,f),"utf8").split("\n")) if(/7501|probe|XTVERSION|win32|stdin|raw mode|terminal/i.test(l)) console.log("PROBE",n,"log",l.slice(0,300));
 try{p.kill()}catch{}
}));
process.exit(0);
