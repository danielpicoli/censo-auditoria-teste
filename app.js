import {initializeApp} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,createUserWithEmailAndPassword,sendEmailVerification,sendPasswordResetEmail,signOut,reload} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {getFirestore,doc,collection,getDoc,getCountFromServer,setDoc,updateDoc,serverTimestamp,onSnapshot,query,orderBy,limit,runTransaction} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import {config} from './firebase-config.js';
if(config.projectId !== 'censo-bosque-auditoria-teste') throw Error('Projeto incorreto: bloqueado');
const app=initializeApp(config),auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
let stops=[],generation=0,sessionReady=false,admin=false;
const status=t=>{$('status').textContent=t};
const show=(id,yes)=>{$(id).hidden=!yes};
function stop(){stops.forEach(f=>f());stops=[];}
function safe(f){return async e=>{e?.preventDefault?.();try{await f(e)}catch(err){status('Não concluído: '+(err.code||err.message));}}}
const add=(parent,tag,text)=>{let e=document.createElement(tag);e.textContent=text;parent.append(e);return e};
const btn=(p,t,f)=>{const b=add(p,'button',t);b.type='button';b.onclick=safe(f);return b}
const date=t=>t?.toDate?.().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})||'';
$('authForm').onsubmit=safe(async()=>{await signInWithEmailAndPassword(auth,$('email').value.trim(),$('password').value);$('password').value='';});
$('signup').onclick=safe(async()=>{const email=$('email').value.trim(),pw=$('password').value;if(!email||pw.length<8)throw Error('Preencha e-mail e senha com pelo menos 8 caracteres.');const {user}=await createUserWithEmailAndPassword(auth,email,pw);$('password').value=''; await sendEmailVerification(user);status('E-mail de confirmação enviado. Consulte sua caixa de entrada.');});
$('reset').onclick=safe(async()=>{if(!$('email').value.trim())throw Error('Informe seu e-mail.');await sendPasswordResetEmail(auth,$('email').value.trim());status('Se houver conta associada, consulte o link de redefinição no seu e-mail.');});
$('changePw').onclick=safe(async()=>{if(!auth.currentUser)throw Error('Entre novamente.');await sendPasswordResetEmail(auth,auth.currentUser.email);status('Solicitação de troca de senha enviada ao seu e-mail.');});
$('logout').onclick=safe(()=>signOut(auth));
$('resend').onclick=safe(async()=>{await sendEmailVerification(auth.currentUser);status('Confira o e-mail de confirmação.');});
$('refresh').onclick=safe(async()=>{await reload(auth.currentUser); await auth.currentUser.getIdToken(true);await loadSession(auth.currentUser);});
$('refreshAccess').onclick=safe(()=>loadSession(auth.currentUser));
$('requestBtn').onclick=safe(async()=>{let u=auth.currentUser;if(!u?.emailVerified)throw Error('Confirme o e-mail.');const name=$('name').value.trim();if(!name)throw Error('Informe seu nome.');await setDoc(doc(db,'access',u.uid),{email:u.email,name,state:'pending',requestedAt:serverTimestamp()});await loadSession(u);});
async function loadSession(u){
 stop();const g=++generation;sessionReady=false;admin=false;show('authPanel',!u);show('sessionPanel',!!u);show('verifyActions',false);show('requestAccess',false);$('requestBtn').hidden=false;$('name').disabled=false;show('casesPanel',false);show('adminPanel',false);$('caseRows').replaceChildren();$('users').replaceChildren();$('auditRows').replaceChildren();if(!u)return;
 $('sessionTitle').textContent=u.email;
 if(!u.emailVerified){$('sessionStatus').textContent='Validação de e-mail pendente.';show('verifyActions',true);return;}
 admin=await getCountFromServer(query(collection(db,'access'),limit(1))).then(()=>true).catch(e=>{if(e.code==='permission-denied')return false;throw e;});if(g!==generation||u.uid!==auth.currentUser?.uid)return;
 if(!admin){const profile=await getDoc(doc(db,'access',u.uid));if(g!==generation||u.uid!==auth.currentUser?.uid)return;
  if(!profile.exists()){$('sessionStatus').textContent='E-mail verificado. Solicite aprovação.';show('requestAccess',true);return;}
  if(profile.data().state!=='approved'){$('sessionStatus').textContent=profile.data().state==='blocked'?'Acesso bloqueado.':'Aguardando aprovação da coordenação.';show('requestAccess',true);$('requestBtn').hidden=true;$('name').disabled=true;return;}
  stops.push(onSnapshot(doc(db,'access',u.uid),s=>{if(!s.exists()||s.data().state!=='approved')loadSession(u);},()=>loadSession(u)));
 }
 sessionReady=true;$('sessionStatus').textContent=admin?'E-mail verificado • Administrador':'E-mail verificado • Profissional autorizado';show('casesPanel',true);show('adminPanel',admin);
 stops.push(onSnapshot(collection(db,'cases'),renderCases,()=>{sessionReady=false;show('casesPanel',false);status('Acesso não autorizado ao Censo.');}));
 if(admin){stops.push(onSnapshot(collection(db,'access'),renderUsers,e=>status(e.code)));stops.push(onSnapshot(query(collection(db,'audit'),orderBy('at','desc'),limit(200)),renderAudit,e=>status(e.code)));}
}
onAuthStateChanged(auth,u=>loadSession(u).catch(e=>status(e.code||e.message)));
function norm(n){n=n.trim().toUpperCase();return n.startsWith('FICTICIO')?n:'FICTICIO '+n}
async function saveCase(id,action,patch={}){
 const u=auth.currentUser;if(!sessionReady||!u?.emailVerified)throw Error('Acesso não autorizado');
 const r=doc(db,'cases',id),ev=doc(collection(db,'audit'));
 await runTransaction(db,async tx=>{
 const snap=await tx.get(r);let before=snap.exists()?snap.data():null;
 if(action==='Cadastrar'&&before)throw Error('O registro já existe');
 if(action!=='Cadastrar'&&!before)throw Error('Caso inexistente');
 if(action==='Restaurar'&&!admin)throw Error('Apenas coordenação');
 let next={...(before||{}),...patch,updatedBy:u.uid,updatedAt:serverTimestamp(),auditId:ev.id};
 tx.set(r,next);
 tx.set(ev,{uid:u.uid,email:u.email,at:serverTimestamp(),caseId:id,action,previousStatus:before?.status||'',previousSector:before?.sector||'',previousBed:before?.bed||'',newStatus:next.status,newSector:next.sector,newBed:next.bed});
 });status(action+' registrado no histórico.');
}
$('caseForm').onsubmit=safe(async()=>{let name=$('caseName').value.trim();if(!name)throw Error('Identificação fictícia obrigatória');await saveCase(doc(collection(db,'cases')).id,'Cadastrar',{name:norm(name),sector:$('sector').value,bed:$('bed').value.trim(),status:'active'});$('caseForm').reset();});
function renderCases(s){let t=$('caseRows');t.replaceChildren();s.docs.forEach(d=>{let r=d.data();if(r.status==='archived'&&!admin)return;const tr=add(t,'tr','');add(tr,'td',r.name+(r.status==='archived'?' (Arquivado)':''));add(tr,'td',r.sector+' / '+r.bed);add(tr,'td',date(r.updatedAt));let c=add(tr,'td','');if(r.status==='active'){btn(c,'Editar',()=>{let n=prompt('Identificação fictícia',r.name);if(n&&norm(n)!==r.name)return saveCase(d.id,'Editar',{name:norm(n)})});btn(c,'Mover',()=>{let n=prompt('Setor: Observação, Emergência ou Poltronas',r.sector);if(n===null)return;if(!['Observação','Emergência','Poltronas'].includes(n))throw Error('Setor inválido');let b=prompt('Leito',r.bed);if(b&& (b!==r.bed||n!==r.sector))return saveCase(d.id,'Mover',{sector:n,bed:b.trim()});});btn(c,'Arquivar',()=>{if(confirm('Arquivar caso? O histórico fica preservado.'))return saveCase(d.id,'Arquivar',{status:'archived'})});}else btn(c,'Restaurar',()=>{if(confirm('Restaurar caso fictício?'))return saveCase(d.id,'Restaurar',{status:'active'})});});}
function renderUsers(s){let p=$('users');p.replaceChildren();s.docs.forEach(d=>{let v=d.data();const line=add(p,'p',v.name+' · '+v.email+' · '+v.state+' ');if(v.state!=='approved')btn(line,'Aprovar',()=>updateDoc(d.ref,{state:'approved'}));if(v.state!=='blocked')btn(line,'Bloquear',()=>updateDoc(d.ref,{state:'blocked'}));});if(s.empty)add(p,'p','Nenhuma solicitação.');}
function renderAudit(s){const t=$('auditRows');t.replaceChildren();s.docs.forEach(d=>{let a=d.data(),r=add(t,'tr','');for(const v of [date(a.at),a.email,a.action,(a.previousSector+' '+a.previousBed+' → '+a.newSector+' '+a.newBed).trim()])add(r,'td',v);});}
