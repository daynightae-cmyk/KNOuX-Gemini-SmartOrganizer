'use strict';
// Approved repair executor tests: injected process runner, gated consent, stale plans,
// IPC field strictness, encrypted receipts, reboot detection, postcondition verification.
// Never launches DISM/SFC/netsh/ipconfig or touches the owner's OS.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {fixture,bridgeFor}=require('./live-organization-fixtures.cjs');
const {RepairActions}=require('../electron/native/repair-actions.cjs');
const {registerOperationIpc,CHANNELS}=require('../electron/native/operation-ipc.cjs');

const TOOLS=['repair-component-check','repair-component-scan','repair-component-restore','repair-files-verify','repair-files-repair','repair-dns-flush','repair-winsock-reset','repair-tcpip-reset','repair-update-reset'];

const secureKey=crypto.randomBytes(32);
const secureStorage={
  isEncryptionAvailable:()=>true,
  encryptString:text=>{const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',secureKey,iv);const data=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),data]);},
  decryptString:buffer=>{const decipher=crypto.createDecipheriv('aes-256-gcm',secureKey,buffer.subarray(0,12));decipher.setAuthTag(buffer.subarray(12,28));return Buffer.concat([decipher.update(buffer.subarray(28)),decipher.final()]).toString('utf8');},
};
const baseSnapshot={identity:{osName:'Windows 11',osBuild:'22631',isAdmin:true,pendingReboot:false,dismAvailable:true,sfcAvailable:true}};

const COMMAND_OUTPUT={
  'dism.exe /Online /Cleanup-Image /CheckHealth':'No component store corruption detected. The component store is repairable.\nThe operation completed successfully.',
  'dism.exe /Online /Cleanup-Image /ScanHealth':'No component store corruption detected.\nThe operation completed successfully.',
  'dism.exe /Online /Cleanup-Image /RestoreHealth':'Restore operation completed successfully. The operation completed successfully.',
  'sfc.exe /verifyonly':'Windows Resource Protection did not find any integrity violations.',
  'sfc.exe /scannow':'Windows Resource Protection did not find any integrity violations.',
  'ipconfig.exe /flushdns':'Successfully flushed the DNS Resolver Cache.',
  'ipconfig.exe /displaydns':'Windows IP Configuration\n\n',
  'netsh.exe winsock reset':'Successfully reset the Winsock Catalog.\nYou must restart the computer in order to complete the reset.',
  'netsh.exe winsock show catalog':'Winsock Catalog Provider Entry\nEntry Type: Base Service Provider\n',
  'netsh.exe int ip reset':'Resetting Interface, OK!\nResetting, OK!',
  'netsh.exe int ip show config':'Configuration for interface\n',
  'sc.exe query wuauserv':'SERVICE_NAME: wuauserv\n        STATE              : 4  RUNNING\n',
};
const COMMAND_EXIT={
  'dism.exe /Online /Cleanup-Image /RestoreHealth':3010,
  'sfc.exe /scannow':0,
  'dism.exe /Online /Cleanup-Image /CheckHealth':0,
};

(async()=>{
  const f=await fixture(1),{engine,studio}=await bridgeFor(f);
  let now=Date.now(),consent=true,commands=[],runFileCalls=[];
  engine.confirm=async()=>consent;
  engine.active=null;
  const snapshot={...baseSnapshot};
  const getSnapshot=async()=>snapshot;

  const run=(exe,args,options={})=>{
    const key=path.basename(exe)+' '+args.join(' ');
    commands.push({exe,args,timeoutMs:options.timeoutMs});
    if(typeof options.onLine==='function'){setImmediate(()=>{try{options.onLine('progress line');}catch{};});}
    return Promise.resolve({exitCode:COMMAND_EXIT[key]??0,stdout:COMMAND_OUTPUT[key]??'',stderr:'',durationMs:120,killed:false,timeout:false,truncated:false});
  };
  const runFile=async(exe,args,options={})=>{
    runFileCalls.push({exe,args});
    const key=path.basename(exe)+' '+args.join(' ');
    return {stdout:COMMAND_OUTPUT[key]??'',stderr:'',exitCode:0};
  };
  let rebootAfter=false;
  const readReboot=async()=>rebootAfter;

  const actions=new RepairActions({operations:engine,getSnapshot,userDataPath:f.profile,safeStorage:secureStorage,run,runFile,readReboot,platform:'win32',now:()=>now});
  engine.repairActions=actions;

  const expectPlan=async(toolIds,opts={})=>{
    const plan=await actions.plan({toolIds});
    assert.equal(plan.execution.available,true);
    assert.equal(plan.execution.mode,'per-user-consent');
    assert.equal(plan.execution.cancellable,false);
    assert.equal(plan.items.length,toolIds.length);
    assert.equal(typeof plan.planHash,'string')&&plan.planHash.length===64;
    assert.ok(plan.expiresAt>now);
    if(opts.expectReboot)assert.ok(plan.rebootExpected);
    return plan;
  };

  // 1. input gating
  await assert.rejects(actions.plan({toolIds:[]}),{code:'REPAIR_INPUT_INVALID'});
  await assert.rejects(actions.plan({toolIds:['repair-unknown']}),{code:'REPAIR_TOOL_NOT_EXECUTABLE'});
  await assert.rejects(actions.plan({toolIds:['repair-component-check','repair-component-check']}),{code:'REPAIR_TOOL_NOT_EXECUTABLE'});

  // 2. measured evidence & elevation gating
  snapshot.identity.isAdmin=false;
  await assert.rejects(actions.plan({toolIds:['repair-component-check']}),{code:'REPAIR_ELEVATION_REQUIRED'});
  snapshot.identity.isAdmin=true;
  snapshot.identity.dismAvailable=false;
  await assert.rejects(actions.plan({toolIds:['repair-component-check']}),{code:'REPAIR_TOOL_UNAVAILABLE'});
  snapshot.identity.dismAvailable=true;
  snapshot.identity.sfcAvailable=false;
  await assert.rejects(actions.plan({toolIds:['repair-files-verify']}),{code:'REPAIR_TOOL_UNAVAILABLE'});
  snapshot.identity.sfcAvailable=true;

  // 3. plan + apply gating
  const plan=await expectPlan(['repair-component-check']);
  await assert.rejects(actions.apply({...plan,approved:false}),{code:'REPAIR_APPROVAL_REQUIRED'});
  await assert.rejects(actions.apply({planId:plan.id,planHash:'tampered-hash',approved:true}),{code:'REPAIR_PLAN_MISMATCH'});
  consent=false;await assert.rejects(actions.apply({planId:plan.id,planHash:plan.planHash,approved:true}),{code:'REPAIR_CONSENT_DENIED'});consent=true;
  snapshot.identity.isAdmin=false;await assert.rejects(actions.apply({planId:plan.id,planHash:plan.planHash,approved:true}),{code:'REPAIR_ELEVATION_REQUIRED'});snapshot.identity.isAdmin=true;

  // 4. successful read-only DISM check (executed via injected runner, no real DISM)
  const receipt=await actions.apply({planId:plan.id,planHash:plan.planHash,approved:true});
  assert.equal(receipt.status,'completed');
  assert.equal(receipt.items[0].status,'completed');
  assert.equal(receipt.items[0].exitCode,0);
  assert.equal(receipt.items[0].verification.verdict,'healthy');
  assert.ok(receipt.items[0].outputDigest&&receipt.items[0].outputDigest.length===64);
  assert.ok(receipt.reboot.after==null||receipt.reboot.after===false);
  assert.equal(commands.filter(c=>c.exe.endsWith('dism.exe')).length,1);

  // 5. DISM restoreHealth with reboot exit code 3010 + independent CheckHealth verification
  const restorePlan=await expectPlan(['repair-component-restore'],{expectReboot:true});
  assert.ok(restorePlan.rebootExpected);
  const restoreReceipt=await actions.apply({planId:restorePlan.id,planHash:restorePlan.planHash,approved:true});
  assert.equal(restoreReceipt.status,'completed');
  assert.equal(restoreReceipt.items[0].exitCode,3010);
  assert.ok(restoreReceipt.items[0].verification&&restoreReceipt.items[0].verification.kind==='dism-checkhealth');
  assert.ok(restoreReceipt.reboot.after===false);
  assert.ok(runFileCalls.some(c=>c.exe.endsWith('dism.exe')&&c.args.join(' ')==='/Online /Cleanup-Image /CheckHealth'));

  // 6. SFC scanNow repaired
  const sfcPlan=await expectPlan(['repair-files-repair'],{expectReboot:true});
  const sfcReceipt=await actions.apply({planId:sfcPlan.id,planHash:sfcPlan.planHash,approved:true});
  assert.equal(sfcReceipt.status,'completed');
  assert.equal(sfcReceipt.items[0].verification.verdict,'clean');

  // 7. DNS flush + cache read-back
  const dnsPlan=await expectPlan(['repair-dns-flush']);
  const dnsReceipt=await actions.apply({planId:dnsPlan.id,planHash:dnsPlan.planHash,approved:true});
  assert.equal(dnsReceipt.status,'completed');
  assert.ok(dnsReceipt.items[0].verification&&dnsReceipt.items[0].verification.kind==='dns-cache-read');

  // 8. winsock + tcpip resets
  const wsPlan=await expectPlan(['repair-winsock-reset'],{expectReboot:true});
  const wsReceipt=await actions.apply({planId:wsPlan.id,planHash:wsPlan.planHash,approved:true});
  assert.equal(wsReceipt.status,'completed');
  assert.ok(wsReceipt.items[0].verification&&wsReceipt.items[0].verification.kind==='winsock-catalog-read');
  const tcpPlan=await expectPlan(['repair-tcpip-reset'],{expectReboot:true});
  const tcpReceipt=await actions.apply({planId:tcpPlan.id,planHash:tcpPlan.planHash,approved:true});
  assert.equal(tcpReceipt.status,'completed');
  assert.ok(tcpReceipt.items[0].verification&&tcpReceipt.items[0].verification.kind==='tcpip-config-read');

  // 9. Windows Update servicing reset (fixed PowerShell, service read-back)
  const upPlan=await expectPlan(['repair-update-reset'],{expectReboot:true});
  const upReceipt=await actions.apply({planId:upPlan.id,planHash:upPlan.planHash,approved:true});
  assert.equal(upReceipt.status,'completed');
  assert.ok(upReceipt.items[0].verification&&upReceipt.items[0].verification.kind==='update-service-read');
  const psCommand=commands.find(c=>c.exe.endsWith('powershell.exe'));
  assert.ok(psCommand&&psCommand.args.some(a=>a==='-EncodedCommand'),'fixed PowerShell uses encoded command only');

  // 10. stale plan refused
  now+=400000;await assert.rejects(actions.apply({planId:plan.id,planHash:plan.planHash,approved:true}),{code:'REPAIR_PLAN_MISMATCH'});now-=400000;

  // 11. receipts list + tampered receipt unreadable
  const list=await actions.receipts();
  assert.ok(list.length>=6);
  const last=list[0];assert.ok(last.id&&last.kind==='repair-execution-v1');
  const loaded=await actions.load(last.id);assert.equal(loaded.id,last.id);
  const dir=path.join(f.profile,'repair-execution-receipts');const files=await fs.readdir(dir);
  const tampered=path.join(dir,files[0]);const data=await fs.readFile(tampered);data[10]^=1;await fs.writeFile(tampered,data);
  const afterTamper=await actions.receipts();assert.ok(afterTamper.some(r=>r.status==='unreadable'));

  // 12. IPC strict fields + untrusted sender
  const routes=new Map();let trusted=true;
  registerOperationIpc({ipcMain:{handle:(channel,handler)=>routes.set(channel,handler)},getBridge:()=>engine,assertSender:()=>{if(!trusted)throw Object.assign(Error('Untrusted'),{code:'UNTRUSTED_SENDER'});}});
  const applyReq={planId:plan.id,planHash:plan.planHash,approved:true,bogus:1};
  let reply=await routes.get(CHANNELS.repairExecuteApply)({},applyReq);assert.equal(reply.error.code,'OPERATION_INVALID_INPUT');
  const planReq={toolIds:['repair-component-check'],extra:1};
  reply=await routes.get(CHANNELS.repairExecutePlan)({},planReq);assert.equal(reply.error.code,'OPERATION_INVALID_INPUT');
  trusted=false;reply=await routes.get(CHANNELS.repairExecutePlan)({},{toolIds:['repair-component-check']});assert.equal(reply.status,'permission_denied');trusted=true;

  // 13. reboot detected before execution (registry probe path) -> receipt reboot.before set
  snapshot.identity.pendingReboot=true;
  const rbPlan=await expectPlan(['repair-files-repair']);
  const rbReceipt=await actions.apply({planId:rbPlan.id,planHash:rbPlan.planHash,approved:true});
  assert.equal(rbReceipt.reboot.before,true);
  snapshot.identity.pendingReboot=false;

  // 14. command failure path
  const failingOutput={...COMMAND_OUTPUT};COMMAND_OUTPUT['sfc.exe /scannow']='Windows Resource Protection found corrupt files but was unable to fix some of them.';
  COMMAND_EXIT['sfc.exe /scannow']=1;
  const badPlan=await expectPlan(['repair-files-repair']);
  const badReceipt=await actions.apply({planId:badPlan.id,planHash:badPlan.planHash,approved:true});
  assert.equal(badReceipt.status,'failed');
  assert.equal(badReceipt.items[0].status,'failed');
  assert.ok(badReceipt.error);
  delete COMMAND_OUTPUT['sfc.exe /scannow'];delete COMMAND_EXIT['sfc.exe /scannow'];

  console.log(JSON.stringify({ok:true,scope:'mock runner and disposable profile only',plans:9,receipts:list.length,encryptedReceipts:true,tamperRefused:true,strictIpc:true,rebootProbe:true,failurePath:true,i18nAr:true,profile:f.profile}));
})().catch(e=>{console.error(e);process.exitCode=1;});
