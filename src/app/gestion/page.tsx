"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import RouletteWheel from "@/components/roulette-wheel";
type AppIconName = "menu" | "close" | "sun" | "moon" | "file-text" | "file-pdf" | "refresh" | "overview" | "wheel" | "wallet" | "users" | "settings" | "registers" | "plus" | "play" | "check" | "save" | "archive" | "suspend" | "scale";
function AppIcon({name}:{name:AppIconName}){
  const common={fill:"none",stroke:"currentColor",strokeWidth:1.8,strokeLinecap:"round" as const,strokeLinejoin:"round" as const};
  const paths:Record<AppIconName,ReactNode>={
    menu:<><path d="M4 7h16M4 12h16M4 17h16"/></>, close:<><path d="m6 6 12 12M18 6 6 18"/></>,
    sun:<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></>,
    moon:<><path d="M20.8 13A8.5 8.5 0 0 1 11 3.2 8.7 8.7 0 1 0 20.8 13Z"/></>,
    "file-text":<><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h8"/></>,
    "file-pdf":<><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 17v-5h2a1.5 1.5 0 0 1 0 3H8m5 2v-5h1a2.5 2.5 0 0 1 0 5h-1m5-5h-2v5m0-2h2"/></>,
    refresh:<><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3"/></>,
    overview:<><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/></>,
    wheel:<><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="m12 3 1.5 6.8M20.5 12l-6.8 1.5M12 21l-1.5-6.8M3.5 12l6.8-1.5"/></>,
    wallet:<><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 8h18M16 14h2"/></>,
    users:<><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    settings:<><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.6 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z"/></>,
    registers:<><path d="M8 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M8 11h8M8 15h8M8 19h5"/></>,
    plus:<><path d="M12 5v14M5 12h14"/><circle cx="12" cy="12" r="9"/></>,
    play:<><path d="m8 5 12 7-12 7Z"/></>,
    check:<><path d="m5 12 4 4L19 6"/></>,
    save:<><path d="M5 3h12l4 4v14H3V3Z"/><path d="M7 3v6h10V3M7 21v-8h10v8"/></>,
    archive:<><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8M10 12h4"/></>,
    suspend:<><circle cx="12" cy="12" r="9"/><path d="M9 9v6m6-6v6"/></>,
    scale:<><path d="M12 3v18M5 7h14M7 7l-4 7h8L7 7Zm10 0-4 7h8l-4-7ZM5 21h14"/></>
  };
  return <svg className="app-icon" viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" focusable="false" {...common}>{paths[name]}</svg>;
}

type Row = Record<string, unknown>;
type Ledger = {
  group: { id:string; name:string; currency:string } | null; settings: {site_name:string;admin_display_name:string;logo_url:string|null} | null;
  cycles: Row[]; rates: Row[]; contributions: Row[]; draws: Row[]; collections: Row[]; manualCollections: Row[];
  members: Row[]; onlineMembers: Row[]; paymentMethods: string[]; adjustmentTypes: string[]; adjustments: Row[]; serverNow: string; shareHistory: Row[]; proofs: Row[]; logoVersions?: Row[]; clockOffsetMs: number;
};
async function api<T>(url:string, init?:RequestInit):Promise<T>{
  const response=await fetch(url,{...init,credentials:"same-origin",headers:{"Content-Type":"application/json",...(init?.headers??{})}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error||`Erreur HTTP ${response.status}`);
  return data as T;
}
const today=()=>new Date().toISOString().slice(0,10);
const money=(v:unknown)=>new Intl.NumberFormat("fr-FR").format(Number(v??0))+" XOF";
const field=(r:Row,k:string)=>String(r[k]??"");
function downloadText(name:string,content:string){const url=URL.createObjectURL(new Blob([content],{type:"text/plain;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=name;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function downloadPdf(name:string,title:string,content:string){const response=await fetch("/api/export/pdf",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({fileName:name.replace(/\.pdf$/i,""),title,documentType:title,text:content})});if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||"Export PDF impossible");}const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}


export default function GestionPage(){
  const [data,setData]=useState<Ledger|null>(null);
  const [clockNow,setClockNow]=useState(Date.now());
  const [theme,setTheme]=useState<"dark"|"light">("dark");
  const [themeReady,setThemeReady]=useState(false);
  const [activeTab,setActiveTab]=useState<"overview"|"cycles"|"transactions"|"members"|"identity"|"registers">("overview");
  const [menuOpen,setMenuOpen]=useState(false);
  const menuRootRef=useRef<HTMLDivElement>(null);
  const [logoFile,setLogoFile]=useState<File|null>(null);
  const [logoPreview,setLogoPreview]=useState("");
  useEffect(()=>{if(!menuOpen)return;const onKeyDown=(event:KeyboardEvent)=>{if(event.key==="Escape")setMenuOpen(false);};window.addEventListener("keydown",onKeyDown);return()=>window.removeEventListener("keydown",onKeyDown);},[menuOpen]);
  useEffect(()=>{if(!menuOpen)return;const onPointerDown=(event:PointerEvent)=>{if(event.target instanceof Node&&!menuRootRef.current?.contains(event.target))setMenuOpen(false);};document.addEventListener("pointerdown",onPointerDown);return()=>document.removeEventListener("pointerdown",onPointerDown);},[menuOpen]);
  useEffect(()=>{if(!logoPreview.startsWith("blob:"))return;return()=>URL.revokeObjectURL(logoPreview);},[logoPreview]);
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const brandingLoadedRef=useRef(false);
  const [notice,setNotice]=useState<{ok:boolean;text:string}|null>(null);
  const [cycleId,setCycleId]=useState("");
  const [contribution,setContribution]=useState({memberId:"",amount:"",paymentDate:today(),method:"",note:""});
  const [rate,setRate]=useState({kind:"contribution",frequency:"DAY",amount:"",effectiveFrom:today()});
  const [branding,setBranding]=useState({siteName:"",adminDisplayName:"",logoUrl:"",groupName:""});
  const [collection,setCollection]=useState({drawId:"",amount:"",method:"",note:""});
  const [manual,setManual]=useState({cycleId:"",memberId:"",amount:"",method:"",note:""});
  const [adjustment,setAdjustment]=useState({kind:"contribution",sourceId:"",amountDelta:"",adjustment:"",reason:""});
  const [shares,setShares]=useState({memberId:"",shareCount:"1",effectiveFrom:today(),reason:"Ouverture / mise à jour des parts"});
  const [contributionProof,setContributionProof]=useState<File|null>(null);
  const [collectionProof,setCollectionProof]=useState<File|null>(null);
  const [manualProof,setManualProof]=useState<File|null>(null);

  const refresh=useCallback(async()=>{
    const requestStarted=Date.now();
    const raw=await api<Ledger>("/api/admin/ledger");
    const requestEnded=Date.now();
    const next={...raw,clockOffsetMs:Date.parse(raw.serverNow)-((requestStarted+requestEnded)/2)};
    setData(next);
    if(next.settings && !brandingLoadedRef.current){setBranding({siteName:next.settings.site_name,adminDisplayName:next.settings.admin_display_name,logoUrl:next.settings.logo_url||"",groupName:next.group?.name||""});brandingLoadedRef.current=true;}
    if(!cycleId && next.cycles.length) setCycleId(field(next.cycles[0],"id"));
    if(!contribution.memberId && next.members.length) setContribution(v=>({...v,memberId:field(next.members[0],"id")}));
    if(!shares.memberId && next.members.length) setShares(v=>({...v,memberId:field(next.members[0],"id")}));
    if(!contribution.method && next.paymentMethods.length) setContribution(v=>({...v,method:next.paymentMethods[0]}));
    if(!collection.method && next.paymentMethods.length) setCollection(v=>({...v,method:next.paymentMethods[0]}));
    if(!manual.method && next.paymentMethods.length) setManual(v=>({...v,method:next.paymentMethods[0]}));
    if(!manual.cycleId && next.cycles.some(c=>field(c,"status")==="OPEN")) setManual(v=>({...v,cycleId:field(next.cycles.find(c=>field(c,"status")==="OPEN")!,"id")}));
    if(!manual.memberId && next.members.some(m=>field(m,"status")==="ACTIVE"&&!m.suspended_at&&!m.archived_at)) setManual(v=>({...v,memberId:field(next.members.find(m=>field(m,"status")==="ACTIVE"&&!m.suspended_at&&!m.archived_at)!,"id")}));
    if(!adjustment.adjustment && next.adjustmentTypes.length) setAdjustment(v=>({...v,adjustment:next.adjustmentTypes[0]}));
  },[cycleId,contribution.memberId,contribution.method,collection.method,manual.method,manual.cycleId,manual.memberId,adjustment.adjustment,shares.memberId]);
  const refreshRef=useRef(refresh);
  refreshRef.current=refresh;
  useEffect(()=>{const saved=window.localStorage.getItem("tontine-theme");const initial=saved==="light"?"light":"dark";setTheme(initial);document.documentElement.dataset.theme=initial;setThemeReady(true);},[]);
  useEffect(()=>{if(!themeReady)return;document.documentElement.dataset.theme=theme;window.localStorage.setItem("tontine-theme",theme);},[theme,themeReady]);
  useEffect(()=>{refresh().catch(e=>setNotice({ok:false,text:e.message}));},[refresh]);
  useEffect(()=>{
    let events:EventSource|null=null;let poll:number|undefined;let pending:number|undefined;let inFlight=false;let queued=false;
    const safeRefresh=async()=>{if(inFlight){queued=true;return;}inFlight=true;try{await refreshRef.current();}catch{/* prochaine actualisation planifiée */}finally{inFlight=false;if(queued&&document.visibilityState==="visible"){queued=false;void safeRefresh();}}};
    const stop=()=>{if(poll!==undefined)window.clearInterval(poll);poll=undefined;if(events){events.close();events=null;}if(pending!==undefined)window.clearTimeout(pending);pending=undefined;};
    const start=()=>{stop();if(document.visibilityState!=="visible")return;void safeRefresh();poll=window.setInterval(()=>void safeRefresh(),45000);
      events=new EventSource("/api/realtime/events");
      const onUpdate=()=>{if(pending!==undefined)window.clearTimeout(pending);pending=window.setTimeout(()=>void safeRefresh(),500);};
      events.addEventListener("update",onUpdate);
      events.addEventListener("unavailable",()=>{events?.close();events=null;});
      events.onerror=()=>{events?.close();events=null;};
    };
    const onVisibility=()=>{if(document.visibilityState==="visible")start();else stop();};
    start();document.addEventListener("visibilitychange",onVisibility);
    const clock=window.setInterval(()=>setClockNow(Date.now()),50);
    return()=>{stop();document.removeEventListener("visibilitychange",onVisibility);window.clearInterval(clock);};
  },[]);

  async function mutate(body:Record<string,unknown>,proof?:File|null){
    if(busyRef.current)return;
    busyRef.current=true;setBusy(true);setNotice(null);let operationRecorded=false;
    try{
      const result=await api<Record<string,any>>("/api/admin/ledger",{method:"POST",body:JSON.stringify(body)});operationRecorded=true;
      if(proof){const entry=body.action==="record_contribution"?result.contribution:body.action==="record_collection"?result.collection:body.action==="record_manual_collection"?result.manualCollection:null;const sourceType=body.action==="record_contribution"?"CONTRIBUTION":body.action==="record_collection"?"COLLECTION":"MANUAL_COLLECTION";if(!entry?.id)throw new Error("Opération enregistrée, mais identifiant de preuve introuvable");await uploadProof(sourceType,String(entry.id),proof);}
      if(body.action==="create_cycle"&&result.cycle?.id){setCycleId(String(result.cycle.id));setNotice({ok:true,text:`Le cycle n° ${result.cycle.cycle_number} est ouvert. Il apparaît maintenant dans la liste des cycles.`});}
      else setNotice({ok:true,text:proof?"Opération et preuve enregistrées dans le registre.":"Opération enregistrée dans le registre."});
      await refresh();
      if(body.action==="record_contribution")setContributionProof(null);if(body.action==="record_collection")setCollectionProof(null);if(body.action==="record_manual_collection")setManualProof(null);
    }
    catch(e){const detail=e instanceof Error?e.message:"Erreur inconnue";const message=operationRecorded?(body.action==="create_cycle"?`Cycle créé, mais actualisation impossible : ${detail}`:proof?`Opération enregistrée, mais la preuve n’a pas été ajoutée : ${detail}`:`Opération enregistrée, mais actualisation impossible : ${detail}`):detail;setNotice({ok:false,text:message});if(operationRecorded)await refresh().catch(()=>{});}
    finally{busyRef.current=false;setBusy(false);}
  }
  async function submit(e:FormEvent<HTMLFormElement>,body:Record<string,unknown>,proof?:File|null){e.preventDefault();await mutate(body,proof);}
  async function saveBranding(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(busyRef.current)return;
    busyRef.current=true;setBusy(true);setNotice(null);
    let identitySaved=false;
    try{
      await api("/api/admin/ledger",{method:"POST",body:JSON.stringify({action:"set_branding",...branding})});
      identitySaved=true;
      if(logoFile){
        const form=new FormData();form.set("file",logoFile);
        const response=await fetch("/api/admin/site-logo",{method:"POST",credentials:"same-origin",body:form});
        const result=await response.json().catch(()=>({}));
        if(!response.ok)throw new Error(result.error||"Import du logo impossible");
        setLogoFile(null);setLogoPreview("");
      }
      setLogoFile(null);setLogoPreview("");
      brandingLoadedRef.current=false;
      await refresh();
      setNotice({ok:true,text:logoFile?"Identité enregistrée et nouvelle version du logo ajoutée.":"Identité visuelle enregistrée."});
    }catch(error){
      setNotice({ok:false,text:identitySaved?"Identité enregistrée, mais le logo ou l’actualisation a échoué : "+(error instanceof Error?error.message:"Erreur inconnue"):(error instanceof Error?error.message:"Enregistrement impossible")});
      if(identitySaved)await refresh().catch(()=>{});
    }finally{busyRef.current=false;setBusy(false);}
  }
  function selectLogo(file:File|null){
    if(!file){setLogoFile(null);setLogoPreview("");return;}
    if(file.size<1||file.size>2*1024*1024){setLogoFile(null);setLogoPreview("");setNotice({ok:false,text:"Le logo doit peser au maximum 2 Mo."});return;}
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)){setLogoFile(null);setLogoPreview("");setNotice({ok:false,text:"Formats acceptés : JPEG, PNG ou WebP."});return;}
    setLogoFile(file);setLogoPreview(URL.createObjectURL(file));setNotice(null);
  }
  async function uploadProof(sourceType:string,sourceId:string,file:File|null){
    if(!file)return;
    if(file.size>5*1024*1024)throw new Error("Image limitée à 5 Mo.");
    const form=new FormData();form.set("sourceType",sourceType);form.set("sourceId",sourceId);form.set("file",file);
    setBusy(true);setNotice(null);
    try{const response=await fetch("/api/admin/evidence",{method:"POST",credentials:"same-origin",body:form});const result=await response.json();if(!response.ok)throw new Error(result.error||"Import impossible");setNotice({ok:true,text:"Preuve ajoutée au registre sécurisé."});await refresh();}
    catch(error){setNotice({ok:false,text:error instanceof Error?error.message:"Import impossible"});throw error;}
    finally{setBusy(false);}
  }
  function proofLinks(sourceType:string,sourceId:string){return (data?.proofs??[]).filter(p=>field(p,"source_type")===sourceType&&field(p,"source_id")===sourceId);}

  async function memberAction(id:string,action:"suspend"|"archive"){
    if(!window.confirm(action==="suspend"?"Suspendre ce membre ? Il ne pourra plus participer aux prochains tours.":"Archiver ce membre ? Son historique sera conservé."))return;
    setBusy(true);try{await api(`/api/admin/members/${id}`,{method:"PATCH",body:JSON.stringify({action})});setNotice({ok:true,text:"Statut du membre mis à jour."});await refresh();}
    catch(e){setNotice({ok:false,text:e instanceof Error?e.message:"Action impossible"});}finally{setBusy(false);}
  }
  const openCycles=useMemo(()=>data?.cycles.filter(c=>field(c,"status")==="OPEN")??[],[data]);
  const pendingDraws=useMemo(()=>data?.draws.filter(d=>!field(d,"collection_id"))??[],[data]);
  const contributionTotal=useMemo(()=>data?.contributions.reduce((s,r)=>s+Number(r.amount??0),0)??0,[data]);
  const collectedTotal=useMemo(()=>[...(data?.collections??[]),...(data?.manualCollections??[])].reduce((s,r)=>s+Number(r.amount??0),0),[data]);
  const latestDraw=data?.draws[0];
  const wheelCycleId=cycleId||field(openCycles[0]||{},"id")||field(latestDraw||{},"cycle_id");
  const wheelDraw=wheelCycleId?data?.draws.find(d=>field(d,"cycle_id")===wheelCycleId):latestDraw;
  const wheelParticipants=useMemo(()=>{
    if(!data)return [];
    const byId=new Map<string,{id:string;name:string}>();
    const cycleDraws=data.draws.filter(item=>field(item,"cycle_id")===wheelCycleId);
    const cycleManual=data.manualCollections.filter(item=>field(item,"cycle_id")===wheelCycleId);
    const alreadyAssigned=new Set([...cycleDraws,...cycleManual].map(item=>field(item,"member_id")));
    for(const member of data.members){
      const id=field(member,"id");
      if(id&&field(member,"status")==="ACTIVE"&&!member.suspended_at&&!member.archived_at&&!alreadyAssigned.has(id)){
        byId.set(id,{id,name:field(member,"whatsapp_name")||field(member,"phone")||"Membre"});
      }
    }
    if(wheelDraw){const id=field(wheelDraw,"member_id");if(id)byId.set(id,{id,name:field(wheelDraw,"member_name")||"Membre"});}
    return [...byId.values()].sort((a,b)=>a.name.localeCompare(b.name,"fr"));
  },[data,wheelCycleId]);
  const serverOffset=data?data.clockOffsetMs:0;
  const estimatedServerNow=clockNow+serverOffset;
  const drawStart=wheelDraw?Date.parse(field(wheelDraw,"animation_started_at")):0;
  const drawDuration=wheelDraw?Number(wheelDraw.animation_duration_ms??6000):6000;
  const drawProgress=wheelDraw?Math.max(0,Math.min(1,(estimatedServerNow-drawStart)/drawDuration)):1;
  const drawEased=1-Math.pow(1-drawProgress,3);
  const winnerIndex=wheelDraw?wheelParticipants.findIndex(item=>item.id===field(wheelDraw,"member_id")):-1;
  const targetOffset=winnerIndex>=0&&wheelParticipants.length?((360-(((winnerIndex+0.5)*360/wheelParticipants.length)%360))%360):0;
  const drawRotation=wheelDraw?drawEased*(1800+targetOffset):0;
  const drawAnimating=Boolean(wheelDraw&&estimatedServerNow>=drawStart&&estimatedServerNow<drawStart+drawDuration);
  const eligibleManualMembers=useMemo(()=>{
    if(!data)return [];
    return data.members.filter(m=>field(m,"status")==="ACTIVE"&&!m.suspended_at&&!m.archived_at
      &&!data.draws.some(d=>field(d,"cycle_id")===manual.cycleId&&field(d,"member_id")===field(m,"id"))
      &&!data.manualCollections.some(a=>field(a,"cycle_id")===manual.cycleId&&field(a,"member_id")===field(m,"id")));
  },[data,manual.cycleId]);

  if(!data)return <main className="ledger-shell"><a href="/">← Accueil</a><p>Chargement du registre sécurisé…</p></main>;
  return <main className="ledger-shell">
    <div className="ledger-navigation-shell" ref={menuRootRef}>
    <header className="ledger-header ledger-header-menu"><div className="ledger-header-copy"><a href="/" className="ledger-back">← Retour à l’espace principal</a>{data.settings?.logo_url&&<img className="site-logo" src={data.settings.logo_url} alt="Logo du site"/>}<p className="ledger-site-name">{data.settings?.site_name||"REGISTRE OFFICIEL · GROUPE UNIQUE"}</p><h1>Gestion de la tontine</h1><p>Groupe : {data.group?.name||"—"}</p><p>Administrateur / agent : {data.settings?.admin_display_name||"—"}</p><p>Les opérations financières sont ajoutées au registre. Elles ne sont jamais modifiées ni supprimées.</p></div><div className="ledger-header-controls"><button type="button" className="ledger-menu-toggle" aria-label={menuOpen?"Fermer le menu":"Ouvrir le menu"} aria-expanded={menuOpen} aria-controls="gestion-navigation-menu" onClick={()=>setMenuOpen(v=>!v)}><AppIcon name={menuOpen?"close":"menu"}/><span>Menu</span></button><div className="ledger-actions ledger-header-actions"><button className="secondary-button icon-action" onClick={()=>setTheme(v=>v==="dark"?"light":"dark")} aria-label="Basculer entre thème clair et sombre"><AppIcon name={theme==="dark"?"sun":"moon"}/><span>{theme==="dark"?"Thème clair":"Thème sombre"}</span></button><button className="secondary-button icon-action" onClick={()=>{const text=`${data.settings?.site_name||"Tontine"} · REGISTRE DU GROUPE\nGroupe : ${data.group?.name||"—"}\nAgent : ${data.settings?.admin_display_name||"—"}\n\nCOTISATIONS\n${data.contributions.map(r=>`${field(r,"member_name")} · ${money(r.amount)} · ${field(r,"payment_date")} · Moyen : ${field(r,"method")} · Référence/remarque : ${field(r,"reference_note")||"Aucune"} · Preuve : ${proofLinks("CONTRIBUTION",field(r,"id")).map(p=>field(p,"file_name")).join(", ")||"Aucune"}`).join("\n")}\n\nRAMASSAGES\n${[...data.collections,...data.manualCollections].map(r=>`${field(r,"member_name")} · ${money(r.amount)} · ${field(r,"collected_at")} · Moyen : ${field(r,"method")} · Remarque : ${field(r,"note")||"Aucune"} · Preuve : ${proofLinks(data.manualCollections.includes(r)?"MANUAL_COLLECTION":"COLLECTION",field(r,"id")).map(p=>field(p,"file_name")).join(", ")||"Aucune"}`).join("\n")}`;downloadText("registre-tontine.txt",text);}}><AppIcon name="file-text"/><span>Exporter texte</span></button><button className="secondary-button icon-action" onClick={()=>{const text=`${data.settings?.site_name||"Tontine"} · REGISTRE DU GROUPE\nGroupe : ${data.group?.name||"—"}\nAgent : ${data.settings?.admin_display_name||"—"}\n\nCOTISATIONS\n${data.contributions.map(r=>`${field(r,"member_name")} · ${money(r.amount)} · ${field(r,"payment_date")} · Moyen : ${field(r,"method")} · Référence/remarque : ${field(r,"reference_note")||"Aucune"} · Preuve : ${proofLinks("CONTRIBUTION",field(r,"id")).map(p=>field(p,"file_name")).join(", ")||"Aucune"}`).join("\n")}\n\nRAMASSAGES\n${[...data.collections,...data.manualCollections].map(r=>`${field(r,"member_name")} · ${money(r.amount)} · ${field(r,"collected_at")} · Moyen : ${field(r,"method")} · Remarque : ${field(r,"note")||"Aucune"} · Preuve : ${proofLinks(data.manualCollections.includes(r)?"MANUAL_COLLECTION":"COLLECTION",field(r,"id")).map(p=>field(p,"file_name")).join(", ")||"Aucune"}`).join("\n")}`;downloadPdf("registre-tontine.pdf","Registre du groupe",text).catch(e=>setNotice({ok:false,text:e.message}));}}><AppIcon name="file-pdf"/><span>Exporter PDF</span></button><button className="secondary-button icon-action" onClick={()=>refresh()} disabled={busy}><AppIcon name="refresh"/><span>Actualiser</span></button></div></div></header>
    <div id="gestion-navigation-menu" className={`ledger-menu-panel${menuOpen?" is-open":""}`} aria-hidden={!menuOpen}><nav className="ledger-menu-list" aria-label="Navigation de gestion">{([ ["overview","Aperçu","overview"],["cycles","Cycles & Roulette","wheel"],["transactions","Cotisations & Ramassages","wallet"],["members","Membres & Parts","users"],["identity","Identité & Présence","settings"],["registers","Registres & Exports","registers"] ] as const).map(([id,label,icon])=><button key={id} type="button" tabIndex={menuOpen?0:-1} className={activeTab===id?"ledger-menu-item active":"ledger-menu-item"} aria-current={activeTab===id?"page":undefined} onClick={()=>{setActiveTab(id);setMenuOpen(false);}}><AppIcon name={icon}/><span>{label}</span><span className="ledger-menu-chevron" aria-hidden="true">›</span></button>)}</nav></div>
    </div>
    {notice&&<div className={`notice ${notice.ok?"ok":"error"}`} role="status">{notice.text}</div>}
    <section className="ledger-stats"><article><span>Cotisations enregistrées</span><strong>{money(contributionTotal)}</strong><small>{data.contributions.length} opération(s) récentes</small></article><article><span>Ramassages validés</span><strong>{money(collectedTotal)}</strong><small>{data.collections.length+data.manualCollections.length} collecte(s) récentes</small></article><article><span>Cycles ouverts</span><strong>{openCycles.length}</strong><small>{data.cycles.length} cycle(s) dans l’historique</small></article><article><span>Tours en attente de ramassage</span><strong>{pendingDraws.length}</strong><small>Validation à enregistrer</small></article></section>

    <div className="ledger-tab-content" data-active-tab={activeTab}>
      <section className="glass-panel ledger-card" data-tab="overview"><h2>Vue d’ensemble</h2><p>Le registre du groupe est synchronisé en temps réel. Sélectionnez un espace pour gérer les cycles, les opérations, les membres ou les exports.</p><div className="ledger-overview-grid"><div><strong>{openCycles.length}</strong><span>cycle(s) ouvert(s)</span></div><div><strong>{data.onlineMembers.length}</strong><span>membre(s) en ligne</span></div><div><strong>{pendingDraws.length}</strong><span>tirage(s) à valider</span></div><div><strong>{data.members.length}</strong><span>membre(s) inscrit(s)</span></div></div><p>Dernière activité : {latestDraw?`${field(latestDraw,"member_name")} · cycle ${field(latestDraw,"cycle_number")}`:"aucun tirage enregistré"}.</p></section>
    <section className="ledger-grid">
      <article data-tab="cycles" className="glass-panel ledger-card"><h2>Cycles et roulette</h2><p>Le tirage est effectué exclusivement par le serveur. Le cycle est verrouillé pendant l’attribution pour empêcher les doubles attributions concurrentes. Une attribution manuelle est également possible plus bas.</p>
        <button className="primary-button" disabled={busy||openCycles.length>0} onClick={()=>mutate({action:"create_cycle"})}><AppIcon name="plus"/><span>Ouvrir un nouveau cycle</span></button>
        <label>Cycle actif ou historique<select value={cycleId} onChange={e=>setCycleId(e.target.value)}><option value="">Choisir</option>{data.cycles.map(c=><option key={field(c,"id")} value={field(c,"id")}>Cycle {field(c,"cycle_number")} · {field(c,"status")} · {Number(c.assigned_count??c.draw_count??0)}/{field(c,"eligible_count")}</option>)}</select></label>
        <button className="primary-button" disabled={busy||!cycleId||!openCycles.some(c=>field(c,"id")===cycleId)} onClick={()=>mutate({action:"draw",cycleId,requestId:window.crypto.randomUUID()})}><AppIcon name="play"/><span>Lancer le tirage sécurisé</span></button>
        <div className="roulette-live roulette-live-pro"><div className="roulette-status"><p className="ledger-kicker">ROULETTE SYNCHRONISÉE</p><strong>{!wheelDraw?"En attente du premier tirage":drawAnimating?"Tirage en cours…":`Dernier bénéficiaire : ${field(wheelDraw,"member_name")}`}</strong><small>{wheelDraw?`Cycle ${field(wheelDraw,"cycle_number")} · Tour ${field(wheelDraw,"draw_number")} · Départ serveur ${new Date(drawStart).toLocaleTimeString("fr-FR")}`:wheelCycleId?`Cycle sélectionné · ${wheelParticipants.length} participant(s)`:"Aucun cycle ouvert"}</small></div><RouletteWheel participants={wheelParticipants} rotationDeg={drawRotation} winnerId={wheelDraw?field(wheelDraw,"member_id"):null} spinning={drawAnimating} size={460} label="Roulette du cycle, gagnant aligné sous le pointeur supérieur"/></div>
        <div className="ledger-list">{data.draws.slice(0,12).map(d=><div className="ledger-line" key={field(d,"id")}><div><strong>{field(d,"member_name")}</strong><small>Cycle {field(d,"cycle_number")} · Tour {field(d,"draw_number")}</small></div><span>{field(d,"collection_id")?"Ramassage validé":"En attente"}</span></div>)}</div>
      </article>

      <article data-tab="transactions" className="glass-panel ledger-card"><h2>Enregistrer une cotisation</h2><form className="ledger-form" onSubmit={e=>submit(e,{action:"record_contribution",...contribution},contributionProof)}>
        <label>Membre<select required value={contribution.memberId} onChange={e=>setContribution(v=>({...v,memberId:e.target.value}))}>{data.members.filter(m=>field(m,"status")==="ACTIVE"&&!m.suspended_at&&!m.archived_at).map(m=><option key={field(m,"id")} value={field(m,"id")}>{field(m,"whatsapp_name")} · {field(m,"phone")}</option>)}</select></label>
        <label>Montant (XOF)<input required inputMode="numeric" value={contribution.amount} onChange={e=>setContribution(v=>({...v,amount:e.target.value}))} placeholder="Ex. 5000"/></label>
        <label>Date de paiement<input required type="date" value={contribution.paymentDate} onChange={e=>setContribution(v=>({...v,paymentDate:e.target.value}))}/></label>
        <label>Moyen<select value={contribution.method} onChange={e=>setContribution(v=>({...v,method:e.target.value}))}>{data.paymentMethods.map(m=><option key={m}>{m}</option>)}</select></label>
        <label>Référence / remarque<input value={contribution.note} onChange={e=>setContribution(v=>({...v,note:e.target.value}))} maxLength={500}/></label>
        <label>Preuve de réception (facultative, JPEG/PNG/WebP, 5 Mo max)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setContributionProof(e.target.files?.[0]??null)}/></label>
        <button className="primary-button" disabled={busy||!contribution.memberId}><AppIcon name="save"/><span>Enregistrer la cotisation</span></button>
      </form></article>

      <article data-tab="transactions" className="glass-panel ledger-card"><h2>Historiser un tarif</h2><form className="ledger-form" onSubmit={e=>submit(e,{action:rate.kind==="contribution"?"set_contribution_rate":"set_distribution_rate",frequency:rate.frequency,amount:rate.amount,effectiveFrom:rate.effectiveFrom})}>
        <label>Type de tarif<select value={rate.kind} onChange={e=>setRate(v=>({...v,kind:e.target.value,frequency:e.target.value==="contribution"?"DAY":"WEEK"}))}><option value="contribution">Cotisation</option><option value="distribution">Ramassage / distribution</option></select></label>
        <label>Fréquence<select value={rate.frequency} onChange={e=>setRate(v=>({...v,frequency:e.target.value}))}>{(rate.kind==="contribution"?["DAY","WEEK","MONTH"]:["WEEK","MONTH"]).map(f=><option key={f} value={f}>{f==="DAY"?"Jour":f==="WEEK"?"Semaine":"Mois"}</option>)}</select></label>
        <label>Montant (XOF)<input required inputMode="numeric" value={rate.amount} onChange={e=>setRate(v=>({...v,amount:e.target.value}))}/></label>
        <label>Date d’effet<input required type="date" value={rate.effectiveFrom} onChange={e=>setRate(v=>({...v,effectiveFrom:e.target.value}))}/></label>
        <button className="primary-button" disabled={busy}><AppIcon name="save"/><span>Enregistrer le nouveau tarif</span></button>
      </form><div className="ledger-list">{data.rates.map(r=><div className="ledger-line" key={field(r,"id")}><div><strong>{money(r.amount)} · {field(r,"frequency")}</strong><small>Applicable depuis {field(r,"effective_from")}</small></div><span>{field(r,"effective_to")||"En vigueur"}</span></div>)}</div></article>

      <article data-tab="transactions" className="glass-panel ledger-card"><h2>Valider un ramassage</h2><form className="ledger-form" onSubmit={e=>submit(e,{action:"record_collection",...collection},collectionProof)}>
        <label>Tour gagnant<select required value={collection.drawId} onChange={e=>setCollection(v=>({...v,drawId:e.target.value}))}><option value="">Sélectionner un tour</option>{pendingDraws.map(d=><option key={field(d,"id")} value={field(d,"id")}>{field(d,"member_name")} · Cycle {field(d,"cycle_number")} · Tour {field(d,"draw_number")}</option>)}</select></label>
        <label>Montant reçu (XOF)<input required inputMode="numeric" value={collection.amount} onChange={e=>setCollection(v=>({...v,amount:e.target.value}))}/></label>
        <label>Moyen<select value={collection.method} onChange={e=>setCollection(v=>({...v,method:e.target.value}))}>{data.paymentMethods.map(m=><option key={m}>{m}</option>)}</select></label>
        <label>Remarque<input value={collection.note} onChange={e=>setCollection(v=>({...v,note:e.target.value}))} maxLength={500}/></label>
        <label>Preuve d’envoi (facultative, JPEG/PNG/WebP, 5 Mo max)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setCollectionProof(e.target.files?.[0]??null)}/></label>
        <button className="primary-button" disabled={busy||!collection.drawId}><AppIcon name="check"/><span>Confirmer le ramassage</span></button>
      </form></article>

      <article data-tab="transactions" className="glass-panel ledger-card"><h2>Attribuer manuellement un ramassage</h2><p>Choisissez un membre éligible sans lancer la roulette. Cette attribution est enregistrée comme ramassage reçu, sans créer de faux tirage.</p><form className="ledger-form" onSubmit={e=>submit(e,{action:"record_manual_collection",...manual},manualProof)}>
        <label>Cycle ouvert<select required value={manual.cycleId} onChange={e=>setManual(v=>({...v,cycleId:e.target.value}))}><option value="">Sélectionner le cycle</option>{openCycles.map(c=><option key={field(c,"id")} value={field(c,"id")}>Cycle {field(c,"cycle_number")}</option>)}</select></label>
        <label>Bénéficiaire<select required value={manual.memberId} onChange={e=>setManual(v=>({...v,memberId:e.target.value}))}><option value="">Sélectionner le membre</option>{eligibleManualMembers.map(m=><option key={field(m,"id")} value={field(m,"id")}>{field(m,"whatsapp_name")} · {field(m,"phone")}</option>)}</select></label>
        <label>Montant reçu (XOF)<input required inputMode="numeric" value={manual.amount} onChange={e=>setManual(v=>({...v,amount:e.target.value}))}/></label>
        <label>Moyen<select required value={manual.method} onChange={e=>setManual(v=>({...v,method:e.target.value}))}>{data.paymentMethods.map(m=><option key={m}>{m}</option>)}</select></label>
        <label>Remarque<input value={manual.note} onChange={e=>setManual(v=>({...v,note:e.target.value}))} maxLength={500}/></label>
        <label>Preuve d’envoi (facultative, JPEG/PNG/WebP, 5 Mo max)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setManualProof(e.target.files?.[0]??null)}/></label>
        <button className="primary-button" disabled={busy||!manual.cycleId||!manual.memberId}><AppIcon name="save"/><span>Enregistrer le bénéficiaire manuel</span></button>
      </form></article>

      <article data-tab="transactions" className="glass-panel ledger-card"><h2>Régularisation justifiée</h2><form className="ledger-form" onSubmit={e=>submit(e,{action:adjustment.kind==="contribution"?"adjust_contribution":adjustment.kind==="manual_collection"?"adjust_manual_collection":"adjust_collection",sourceId:adjustment.sourceId,amountDelta:adjustment.amountDelta,adjustment:adjustment.adjustment,reason:adjustment.reason})}>
        <label>Registre concerné<select value={adjustment.kind} onChange={e=>setAdjustment(v=>({...v,kind:e.target.value,sourceId:""}))}><option value="contribution">Cotisation</option><option value="collection">Ramassage par tirage</option><option value="manual_collection">Ramassage manuel</option></select></label>
        <label>Opération d’origine<select required value={adjustment.sourceId} onChange={e=>setAdjustment(v=>({...v,sourceId:e.target.value}))}><option value="">Sélectionner</option>{(adjustment.kind==="contribution"?data.contributions:adjustment.kind==="manual_collection"?data.manualCollections:data.collections).map(r=><option key={field(r,"id")} value={field(r,"id")}>{field(r,"id").slice(0,8)} · {money(r.amount)} · {field(r,"member_name")}</option>)}</select></label>
        <label>Variation signée (XOF)<input required inputMode="numeric" value={adjustment.amountDelta} onChange={e=>setAdjustment(v=>({...v,amountDelta:e.target.value}))} placeholder="Ex. -500 ou 500"/></label>
        <label>Type<select value={adjustment.adjustment} onChange={e=>setAdjustment(v=>({...v,adjustment:e.target.value}))}>{data.adjustmentTypes.map(t=><option key={t}>{t}</option>)}</select></label>
        <label>Justification (5 caractères minimum)<textarea required minLength={5} value={adjustment.reason} onChange={e=>setAdjustment(v=>({...v,reason:e.target.value}))}/></label>
        <button className="primary-button" disabled={busy||!adjustment.sourceId}><AppIcon name="scale"/><span>Ajouter la régularisation</span></button>
      </form></article>

      <article data-tab="identity" className="glass-panel ledger-card"><h2>Identité visuelle du site</h2><form className="ledger-form" onSubmit={saveBranding}>
        <label>Nom du site<input required maxLength={100} value={branding.siteName} onChange={e=>setBranding(v=>({...v,siteName:e.target.value}))}/></label>
        <label>Nom du groupe<input required maxLength={100} value={branding.groupName} onChange={e=>setBranding(v=>({...v,groupName:e.target.value}))}/></label>
        <label>Nom de l’administrateur / agent<input required maxLength={100} value={branding.adminDisplayName} onChange={e=>setBranding(v=>({...v,adminDisplayName:e.target.value}))}/></label>
        <label>Importer un logo (JPEG, PNG ou WebP, 2 Mo maximum)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>selectLogo(e.target.files?.[0]??null)}/></label>
        {(logoPreview||branding.logoUrl)&&<div className="logo-upload-preview"><img className="site-logo-preview" src={logoPreview||branding.logoUrl} alt="Aperçu du logo"/>{logoFile&&<small>{logoFile.name} · {(logoFile.size/1024).toFixed(0)} Ko · nouvelle version non encore enregistrée</small>}</div>}
        <p className="ledger-help">Chaque import crée une nouvelle version privée dans PostgreSQL. Les versions précédentes sont conservées et ne sont jamais écrasées.</p>
        <button className="primary-button" disabled={busy||!branding.siteName.trim()||!branding.groupName.trim()||!branding.adminDisplayName.trim()}><AppIcon name="save"/><span>Enregistrer l’identité visuelle</span></button>
      </form>
      {data.logoVersions && data.logoVersions.length > 0 && <div className="logo-version-history"><h3>Historique des logos importés</h3>{data.logoVersions.map(version=><div className="ledger-line" key={field(version,"id")}><div><strong>{field(version,"file_name")}</strong><small>{field(version,"width")} × {field(version,"height")} px · {(Number(version.byte_size)/1024).toFixed(0)} Ko · {new Date(field(version,"created_at")).toLocaleString("fr-FR")}</small><a href={`/api/site/logo/${field(version,"id")}`} target="_blank" rel="noreferrer">Afficher cette version</a></div><span>Version conservée</span></div>)}</div>}
      </article>

      <article data-tab="identity" className="glass-panel ledger-card"><h2>Membres actuellement en ligne</h2><p>Un membre est considéré en ligne si son navigateur a envoyé un signal de présence dans les 60 dernières secondes.</p><div className="ledger-list">{data.onlineMembers.map(m=><div className="ledger-line" key={field(m,"id")}><div><strong><span className="online-dot"/> {field(m,"whatsapp_name")}</strong><small>{field(m,"phone")} · activité {new Date(field(m,"last_seen_at")).toLocaleTimeString("fr-FR")}</small></div><span>En ligne</span></div>)}{!data.onlineMembers.length&&<p>Aucun membre connecté détecté.</p>}</div></article>

      <article data-tab="members" className="glass-panel ledger-card"><h2>Parts des membres</h2><p>Chaque modification crée une nouvelle ligne d’historique datée. Les parts sont appliquées à partir de leur date d’effet ; les anciennes périodes ne sont pas recalculées avec les nouvelles parts.</p><form className="ledger-form" onSubmit={e=>submit(e,{action:"set_member_shares",...shares})}>
        <label>Membre<select required value={shares.memberId} onChange={e=>setShares(v=>({...v,memberId:e.target.value}))}>{data.members.map(m=><option key={field(m,"id")} value={field(m,"id")}>{field(m,"whatsapp_name")} · {field(m,"phone")}</option>)}</select></label>
        <label>Nombre de parts<input required type="number" min="1" max="100" step="1" value={shares.shareCount} onChange={e=>setShares(v=>({...v,shareCount:e.target.value}))}/></label>
        <label>Date d’effet<input required type="date" value={shares.effectiveFrom} onChange={e=>setShares(v=>({...v,effectiveFrom:e.target.value}))}/></label>
        <label>Justification<textarea required minLength={5} maxLength={500} value={shares.reason} onChange={e=>setShares(v=>({...v,reason:e.target.value}))}/></label>
        <button className="primary-button" disabled={busy||!shares.memberId}><AppIcon name="save"/><span>Enregistrer les parts</span></button>
      </form><div className="ledger-list">{data.members.map(m=><div className="ledger-line" key={field(m,"id")}><strong>{field(m,"whatsapp_name")}</strong><span>{field(m,"share_count")} part(s) · depuis {field(m,"shares_effective_from")||"origine (1 part)"}</span></div>)}</div><h3>Historique des changements de parts</h3><div className="ledger-list">{data.shareHistory.map(r=><div className="ledger-line" key={field(r,"id")}><div><strong>{field(r,"member_name")} · {field(r,"share_count")} part(s)</strong><small>Applicable depuis {field(r,"effective_from")} · {field(r,"reason")}</small></div><small>{new Date(field(r,"created_at")).toLocaleString("fr-FR")}</small></div>)}</div></article>

      <article data-tab="members" className="glass-panel ledger-card"><h2>Gestion des membres</h2><p>Une suspension bloque immédiatement les prochains tours. L’archivage conserve l’historique financier.</p><div className="ledger-list">{data.members.map(m=><div className="ledger-line member-ledger-line" key={field(m,"id")}><div><strong>{field(m,"whatsapp_name")}</strong><small>{field(m,"phone")} · {field(m,"status")}</small></div><div className="ledger-actions">{field(m,"status")==="ACTIVE"&&!m.suspended_at&&<button className="secondary-button" disabled={busy} onClick={()=>memberAction(field(m,"id"),"suspend")}><AppIcon name="suspend"/><span>Suspendre</span></button>}{!m.archived_at&&<button className="secondary-button" disabled={busy} onClick={()=>memberAction(field(m,"id"),"archive")}><AppIcon name="archive"/><span>Archiver</span></button>}</div></div>)}</div></article>
    </section>

    <section data-tab="registers" className="glass-panel ledger-card"><h2>Registre récent des cotisations</h2><div className="ledger-table-wrap"><table className="ledger-table"><thead><tr><th>Membre</th><th>Montant</th><th>Date</th><th>Moyen</th><th>Remarque</th><th>Preuve de réception</th></tr></thead><tbody>{data.contributions.map(r=><tr key={field(r,"id")}><td>{field(r,"member_name")}</td><td>{money(r.amount)}</td><td>{field(r,"payment_date")}</td><td>{field(r,"method")}</td><td>{field(r,"reference_note")}</td><td><label className="secondary-button">Ajouter image<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} hidden onChange={e=>{void uploadProof("CONTRIBUTION",field(r,"id"),e.target.files?.[0]??null).catch(()=>{});e.currentTarget.value="";}}/></label>{proofLinks("CONTRIBUTION",field(r,"id")).map(p=><a key={field(p,"id")} href={`/api/evidence/${field(p,"id")}`} target="_blank" rel="noreferrer"><img className="proof-preview" src={`/api/evidence/${field(p,"id")}`} alt="Preuve de réception" loading="lazy"/>Voir ({Math.ceil(Number(p.byte_size)/1024)} Ko)</a>)}</td></tr>)}</tbody></table></div></section>
    <section data-tab="registers" className="glass-panel ledger-card"><h2>Ramassages attribués manuellement</h2><div className="ledger-list">{data.manualCollections.map(r=><div className="ledger-line" key={field(r,"id")}><div><strong>{field(r,"member_name")}</strong><small>Cycle {field(r,"cycle_number")} · {new Date(field(r,"collected_at")).toLocaleString("fr-FR")} · {field(r,"method")}</small>{proofLinks("MANUAL_COLLECTION",field(r,"id")).map(p=><a key={field(p,"id")} href={`/api/evidence/${field(p,"id")}`} target="_blank" rel="noreferrer"><img className="proof-preview" src={`/api/evidence/${field(p,"id")}`} alt="Preuve d’envoi" loading="lazy"/>Voir la preuve : {field(p,"file_name")}</a>)}</div><div className="ledger-actions"><span>{money(r.amount)}</span><label className="secondary-button">Preuve d’envoi<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} hidden onChange={e=>{void uploadProof("MANUAL_COLLECTION",field(r,"id"),e.target.files?.[0]??null).catch(()=>{});e.currentTarget.value="";}}/></label></div></div>)}{!data.manualCollections.length&&<p>Aucun ramassage manuel enregistré.</p>}</div></section>
    <section data-tab="registers" className="glass-panel ledger-card"><h2>Ramassages validés par roulette</h2><div className="ledger-list">{data.collections.map(r=>{const draw=data.draws.find(d=>field(d,"collection_id")===field(r,"id"));return <div className="ledger-line" key={field(r,"id")}><div><strong>{field(draw||{},"member_name")}</strong><small>{new Date(field(r,"collected_at")).toLocaleString("fr-FR")} · {field(r,"method")}</small>{proofLinks("COLLECTION",field(r,"id")).map(p=><a key={field(p,"id")} href={`/api/evidence/${field(p,"id")}`} target="_blank" rel="noreferrer"><img className="proof-preview" src={`/api/evidence/${field(p,"id")}`} alt="Preuve d’envoi" loading="lazy"/>Voir la preuve : {field(p,"file_name")}</a>)}</div><div className="ledger-actions"><span>{money(r.amount)}</span><label className="secondary-button">Preuve d’envoi<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} hidden onChange={e=>{void uploadProof("COLLECTION",field(r,"id"),e.target.files?.[0]??null).catch(()=>{});e.currentTarget.value="";}}/></label></div></div>})}{!data.collections.length&&<p>Aucun ramassage par roulette enregistré.</p>}</div></section>
    <section data-tab="registers" className="glass-panel ledger-card"><h2>Journal des régularisations</h2><div className="ledger-list">{data.adjustments.map(r=><div className="ledger-line" key={field(r,"id")}><div><strong>{field(r,"source")} · {field(r,"adjustment")} · {money(r.amount_delta)}</strong><small>{field(r,"reason")}</small></div><span>{new Date(field(r,"created_at")).toLocaleString("fr-FR")}</span></div>)}</div></section>
    </div>
    <footer className="ledger-footer">Synchronisation PostgreSQL SSE, contrôle de secours toutes les 30 secondes. La présence membre expire après 60 secondes.</footer>
  </main>;
}
