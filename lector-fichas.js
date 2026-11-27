/* ===== LECTOR DE FICHAS GENESAL (PDF «Intervención in situ») =====
   Lee el PDF que manda Sandra y devuelve los datos para el parte.
   Usa pdf.js (pdfjsLib). Todo se hace en el navegador: el PDF no sale del PC. */
(function(){
const XCOL=0.475; // a partir de aquí empieza la columna derecha (Fecha, Correctivos, Recibido material)

async function itemsPDF(buf){
  const pdf=await pdfjsLib.getDocument({data:new Uint8Array(buf),isEvalSupported:false}).promise, out=[];
  for(let p=1;p<=pdf.numPages;p++){
    const pg=await pdf.getPage(p), vp=pg.getViewport({scale:1}), tc=await pg.getTextContent();
    for(const it of tc.items){
      if(!it.str||!it.str.trim()) continue;
      const [x,y]=vp.convertToViewportPoint(it.transform[4],it.transform[5]);
      out.push({x,y:(p-1)*100000+y,xr:x/vp.width,w:it.width,s:it.str});
    }
  }
  return out;
}

// junta los trozos de texto en líneas (misma altura), de izquierda a derecha
function lineas(its){
  const s=[...its].sort((a,b)=>a.y-b.y||a.x-b.x), L=[];
  for(const it of s){const l=L[L.length-1]; if(l&&Math.abs(it.y-l.y)<=3.5) l.its.push(it); else L.push({y:it.y,its:[it]});}
  return L.map(l=>{l.its.sort((a,b)=>a.x-b.x); let t="",fin=null;
    for(const it of l.its){if(fin!==null) t+=(it.x-fin>1?" ":""); t+=it.s; fin=it.x+it.w;}
    return t.replace(/\s+/g," ").trim();}).filter(Boolean);
}

const SIGLAS=new Set(["IADA","SHPD","GE","PEM","AMF","ATS","LED","PVC","ACS","UPS"]);
function limpiaDesc(s){
  if(s!==s.toUpperCase()) return s; // ya viene bien escrito
  const t=s.split(" ").map(w=>/\d/.test(w)||SIGLAS.has(w.replace(/[^A-Z]/g,""))?w:w.toLowerCase()).join(" ");
  return t.charAt(0).toUpperCase()+t.slice(1);
}
const titulo=s=>s.toLowerCase().replace(/(^|[\s\-\/(])([a-záéíóúñü])/g,(m,a,b)=>a+b.toUpperCase());
const JUNK=/Parroquia de Rois|Bergondo|Pol[ií]gono Industria|Tel\.?:\s*\+34|genesalenergy\.com|^P[áa]gina \d+ de \d+|^Intervenci[oó]n in situ|^N[º°]\s*[A-Z]|kVA/i;
const EMAIL=/[A-Za-z][\w.+-]*@[\w-]+(?:\.[\w-]+)+/g;

function interpretar(its){
  const todo=lineas(its), izq=lineas(its.filter(i=>i.xr<XCOL));
  if(!/Intervenci[oó]n in situ/i.test(todo.join("\n"))) return null; // no es una ficha
  const val=(arr,re)=>{for(const l of arr){const m=l.match(re); if(m) return (m[1]||"").trim();} return "";};
  const idx=re=>todo.findIndex(l=>re.test(l));
  const tramo=(a,b)=>a<0?[]:todo.slice(a+1,b>a?b:todo.length).filter(l=>!JUNK.test(l));

  // cabecera
  const nint=val(todo,/N[º°o]\.?\s*([A-Z]{2,4}\d{4,}ACT\d+\w*)/)||val(todo,/N[º°]\s*([A-Z0-9_]{8,})/);
  let kva="",grupo="";
  for(const l of todo.slice(0,8)){const m=l.match(/(\d+(?:[.,]\d+)?)\s*kVA\s*\|?\s*(.+)$/i); if(m){kva=m[1]+" kVA";grupo=m[2].trim();break;}}
  const fecha=val(todo,/Fecha:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);

  // lugar del grupo (columna izquierda)
  const cliente=val(izq,/^Cliente:\s*(.*)$/i), centro=val(izq,/^Centro:\s*(.*)$/i);
  const direccion=val(izq,/^Direcci[oó]n:\s*(.*)$/i), cp=val(izq,/^C[oó]digo Postal:\s*(\d{5})/i);
  const loc=val(izq,/^Localidad:\s*(.*)$/i), prov=val(izq,/^Provincia:\s*(.*)$/i), telLugar=val(izq,/^Tel[eé]fono:\s*(.*)$/i);

  // información del grupo
  const motor=val(todo,/^Motor Ref:\s*(?:[A-Z]{3}\d{5,}\s+)?(.*)$/i);
  const cuadro=val(todo,/^Cuadro Aut\.? Modelo:\s*(.*)$/i), baterias=val(todo,/^Bater[ií]as:\s*(.*)$/i);

  const iConm=idx(/^Conmutaci[oó]n/i), iInd=idx(/^Indicaciones particulares/i), iSol=idx(/^Solicitud de servicio/i),
        iDesc=idx(/^Descripci[oó]n\s*:/i), iInf=idx(/^INFORME INTERVENCI/i), iComp=idx(/^INFORMACI[OÓ]N COMPLEMENTARIA/i),
        iRec=idx(/^TRABAJOS RECOMENDADOS/i);
  const notas=tramo(iConm,iInd);
  const indic=tramo(iInd,iSol);
  const servicio=val(todo,/^Solicitud de servicio\s*:?\s*(?:[A-Z]{3,}\d{6,}\s+)?(.*)$/i);

  // materiales (fungibles). Formatos vistos en las fichas:
  //   «MLQ0000001 ACEITE … 180L» · «FILTRO ACEITE BY-PASS MRS0000088 21707132 1» · «1 trozo de CARRIL DIN EEC0000108 200248»
  //   «177,00 MLQ0000001 ACEITE …» · «MLQ*385 ACEITE (130)» · «2 Oddyssey 65-PC1750» (sin código)
  const COD=/\b([A-Z]{3,4})(?:\*|(?=\d{5,}))(\d+)\b/;
  const QFIN=/(?:^|\s)\(?(\d+(?:[.,]\d+)?)\s*(L|LTS?|LITROS?|UDS?|UN|UNIDADES?)?\.?\)?$/i;
  const esCant=n=>parseFloat(String(n).replace(",","."))<10000;
  const normCant=n=>String(n).replace(/[.,]0+$/,"");
  const limpia=s=>s.replace(/-{2,}/g," ").replace(/\s{2,}/g," ").replace(/^[\s\-–:;,.]+|[\s\-–:;,]+$/g,"").trim();
  const materiales=[]; let intro="";
  for(const l of tramo(iDesc,iInf)){
    const m=l.match(COD);
    if(!m){
      const s=l.match(/^(\d+(?:[.,]\d+)?)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ].*)$/);
      if(s&&materiales.length&&esCant(s[1])) materiales.push([normCant(s[1]),"",limpiaDesc(limpia(s[2]))]);
      else if(!materiales.length) intro+=(intro?" ":"")+l;
      continue;
    }
    const ref=m[1]+String(parseInt(m[2],10)).padStart(4,"0"); // MLQ0000001 → MLQ0001
    let antes=l.slice(0,m.index).trim(), despues=l.slice(m.index+m[0].length).trim(), cant="", ud="";
    const qa=antes.match(/^(\d+(?:[.,]\d+)?)(?:\s+(.*))?$/);
    if(qa&&esCant(qa[1])){cant=qa[1]; antes=qa[2]||"";}
    if(!cant){const q=despues.match(QFIN);
      if(q&&esCant(q[1])){cant=q[1]; ud=(q[2]||"").toUpperCase(); despues=despues.slice(0,q.index).trim();}}
    if(!cant){const q=despues.match(/(\d+)\s*uds?\b/i); if(q) cant=q[1];}
    const desc=limpia([antes,despues].filter(Boolean).join(" "));
    materiales.push([cant?normCant(cant):"",ref,limpiaDesc(desc)+(/^L/.test(ud)?" (L)":"")]);
  }

  // contacto y correos: del recuadro «Indicaciones particulares»
  const indTxt=indic.join(" · ");
  const emails=[...new Set(indTxt.match(EMAIL)||[])];
  let contacto=indTxt.replace(/<?[A-Za-z][\w.+-]*@[\w-]+(?:\.[\w-]+)+>?/g,"")
    .replace(/\(\s*[,;]\s*/g,"(").replace(/\s*[,;]\s*\)/g,")").replace(/\(\s*\)/g,"")
    .replace(/(\s*·\s*)+/g," · ").replace(/^[\s·,]+|[\s·,]+$/g,"").replace(/\s{2,}/g," ");
  if(!contacto&&telLugar) contacto=telLugar;
  if(contacto.length>140) contacto=contacto.slice(0,140)+"…";

  // visita anterior y trabajos recomendados
  const informe=tramo(iInf,iComp>iInf?iComp:iRec).join(" ");
  const recom=(iRec<0?[]:tramo(iRec,-1)).filter(l=>!/^INFORMACI/i.test(l))
    .map(l=>l.replace(/^\d{2}\s+/,"").replace(/\s+[o□☐]$/,"").trim()).filter(Boolean);
  const rec=[]; if(informe) rec.push(`Visita anterior: «${informe}»`);
  rec.push(recom.length?`Recomendado: ${recom.join("; ")}`:"(sin trabajos recomendados)");

  // tipo de trabajo: manda la solicitud de servicio; si no dice nada, el texto de la descripción
  const conMat=materiales.some(m=>!/^(FSS|OVGN)/.test(m[1]));
  const detecta=S=>{S=S.toUpperCase();
    if(/PUESTA EN MARCHA|\bPEM\b/.test(S)) return ["pem",["t_pem"]];
    if(/AVER[IÍ]A/.test(S)) return ["ave",["t_ave"]];
    if(/REVISI[OÓ]N MENSUAL|MENSUAL/.test(S)) return ["rev",["t_mto"]];
    if(/\bMTO\b|MANTENIMIENTO/.test(S)) return ["mto",conMat?["t_mto","t_rep"]:["t_mto"]];
    if(/CORRECTIV|REPUEST|CAMBIO|SUSTITU/.test(S)) return ["corr",["t_rep"]];
    return null;};
  const [trabajo,tipo]=detecta(servicio)||detecta(intro)||(conMat?["corr",["t_rep"]]:["ave",["t_ave"]]);

  let fechaFicha="";
  if(fecha){const [d,mo,y]=fecha.split("/"); fechaFicha=`${y}-${mo.padStart(2,"0")}-${d.padStart(2,"0")}`;}
  const pob=[[cp,titulo(loc)].filter(Boolean).join(" "),prov&&prov.toUpperCase()!==loc.toUpperCase()?titulo(prov):""].filter(Boolean).join(", ");

  // dirección: a veces la calle viene en «Centro» (o «Dirección» solo trae el número)
  const CALLE=/^(c\/|calle|avda?\.?|avenida|p[ºo]\.?|paseo|plaza|pl\.|pza\.?|ctra\.?|carretera|camino|ronda|traves[ií]a|pol[ií]gono)\s*/i;
  let dir=direccion;
  if(!dir) dir=centro;
  else if(!/[a-záéíóúñ]{3}/i.test(dir)&&centro) dir=`${centro} ${dir}`;
  else if(CALLE.test(centro)&&!CALLE.test(dir)&&!/\d/.test(dir)) dir=centro;

  return {pdf:true,nint,kva,grupo:grupo.replace(/^(k?VA\s*\|?\s*)+/i,""),cliente,contacto,email:emails.join(", "),
    dir,pob,centro,servicio:servicio||"(sin solicitud de servicio)",
    motor:[motor,cuadro&&"cuadro "+cuadro].filter(Boolean).join(" · ")||"—",baterias,
    tipo,trabajo,pers:"1",materiales,fechaFicha,recomendado:rec.join(" · "),notas:notas.join(" · ")};
}

window.leerFichaPDF=async buf=>interpretar(await itemsPDF(buf));
window._lineasFicha=async buf=>lineas(await itemsPDF(buf)); // para depurar
})();
