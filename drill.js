// Portable exercise protocol. No network calls, patient data or case credentials.
function drillProtocol(){
  const bytes=s=>new TextEncoder().encode(s);
  const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
  const decode=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
  const alg='Ed25519';
  const create=async()=>{
    const pair=await crypto.subtle.generateKey(alg,false,['sign','verify']);
    const key=encode(await crypto.subtle.exportKey('raw',pair.publicKey));
    return {key,sign:async (packet,result)=>({
      packet,result,signature:encode(await crypto.subtle.sign(alg,pair.privateKey,bytes(JSON.stringify([packet,result]))))
    })}
  };
  const pub=key=>crypto.subtle.importKey('raw',decode(key),alg,false,['verify']);
  const verify=async(expected,{packet,result,signature})=>{
    if(!['Acknowledged','Unable to relay'].includes(result)||JSON.stringify(expected)!==JSON.stringify(packet))return false;
    return crypto.subtle.verify(alg,await pub(expected[6]),decode(signature),bytes(JSON.stringify([packet,result])))
  };
  const save=(file,data)=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([data],{type:file.endsWith('.html')?'text/html':'application/json'}));
    a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
  };
  return {create,pub,verify,save}
}
async function offlineDesk(){
  const api=drillProtocol(),$=q=>document.querySelector(q);
  let desk,packet;
  try{
    desk=await api.create();
    $('input').value=desk.key;
    $('#copy').onclick=()=>{$('input').select();navigator.clipboard?.writeText(desk.key).catch(()=>{})};
    $('#file').disabled=false
  }catch{$('#status').textContent='Ed25519 unavailable. Open in a modern browser on this device.';return}
  $('#file').onchange=async e=>{
    packet=null;$('#response').hidden=true;
    try{
      const f=e.target.files[0];if(!f||f.size>16000)throw Error();
      const p=JSON.parse(await f.text());
      if(!Array.isArray(p)||p.length!==8||p[6]!==desk.key||p[7]!=='Paired')throw Error();
      packet=p;const name=directoryNames().name(p[1]);$('#status').textContent=name+(name===p[1]?'':' ('+p[1]+')')+' · '+p[2]+' / '+p[3]+' · '+p[0].slice(0,8)+' · '+p[4]+' seconds from '+new Date(p[5]).toISOString();
      $('#response').hidden=false
    }catch{$('#status').textContent='Wrong desk or invalid exercise file. Check the pairing code.'}
  };
  for(const button of document.querySelectorAll('#response button'))button.onclick=async()=>{
    if(!packet)return;
    const receipt=await desk.sign(packet,button.textContent);
    api.save('vigia-receipt.json',JSON.stringify(receipt));
    $('#status').textContent='Return the downloaded receipt to the controller using the agreed fallback. No capacity was committed.';
    $('#response').hidden=true
  }
}
function downloadReceiver(){
  const html=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline';style-src 'unsafe-inline';connect-src 'none'"><title>Vigia · Receiving desk</title>
  <style>body{margin:8vh auto;padding:24px;max-width:580px;background:#0d1319;color:#edf4fc;font:16px/1.6 system-ui}p{color:#aec2d3}small{color:#82d8ff;letter-spacing:2px}input,button{box-sizing:border-box;font:inherit;background:#182736;color:white;padding:12px;border-radius:6px;border:1px solid #40607f;max-width:100%;margin:5px 0}input{width:100%}button{cursor:pointer}button:first-child{background:#9cd9ff;color:#081828}#status{color:#ffcb98}</style>
  <small>VIGIA　 /　OFFLINE EXERCISE</small><h1>Receiving desk</h1>
  <p>1. Send this public pairing code to the controller. Keep this page open. Reloading generates a different key.</p><input readonly aria-label="Public pairing code"><button id="copy">Copy code</button>
  <p>2. Open the controller’s challenge file. Confirm receipt of the exercise message only. This never approves a transfer.</p>
  <input type="file" id="file" accept=".json" disabled><p id="status" role="status"></p><div id="response" hidden><button>Acknowledged</button> <button>Unable to relay</button></div>
  <script>${directoryNames.toString()}\n${drillProtocol.toString()}\n(${offlineDesk.toString()})();<\/script>`;
  drillProtocol().save('Vigia-receiver.html',html)
}
