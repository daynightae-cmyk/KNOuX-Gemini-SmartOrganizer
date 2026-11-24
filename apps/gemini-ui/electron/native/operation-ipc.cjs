'use strict';
const {ok,fail}=require('./security.cjs');
const VAULT_FIELDS={storageScan:['sourceId','ageDays'],vaultPlan:['sourceId','destinationId','selections','tempIds'],vaultExecute:['planId','planHash','approved'],vaultList:[],vaultRestorePreview:['journalId'],vaultRestore:['journalId','previewId','previewHash','approved'],vaultReport:[]};
const STARTUP_FIELDS={startupDisablePlan:['entryId'],startupRestorePlan:['receiptId'],startupApply:['planId','planHash','approved'],startupReceipts:[]};
const STARTUP_METHODS={startupDisablePlan:'disablePlan',startupRestorePlan:'restorePlan',startupApply:'apply',startupReceipts:'receipts'};
const SERVICE_FIELDS={serviceStatePlan:['serviceName','action','startupType'],serviceRestorePlan:['receiptId'],serviceStateApply:['planId','planHash','approved'],serviceReceipts:[]};
const SERVICE_METHODS={serviceStatePlan:'plan',serviceRestorePlan:'restorePlan',serviceStateApply:'apply',serviceReceipts:'receipts'};
const AUTO_FIELDS={automationRunPlan:['workflowId','sourceId'],automationRun:['planId','planHash','approved'],automationRunReceipts:[],automationRunCancel:[],automationScheduleArm:['planId','planHash','approved'],automationSchedulePause:['scheduleId'],automationSchedules:[],automationScheduleArmBackground:['planId','planHash','approved'],automationScheduleEnableBackground:['scheduleId'],automationScheduleDisableBackground:['scheduleId'],automationScheduleUnregisterBackground:['scheduleId'],automationSchedulesBackground:[]};
const AUTO_METHODS={automationRunPlan:'plan',automationRun:'run',automationRunReceipts:'receipts',automationRunCancel:'cancel',automationScheduleArm:'armSchedule',automationSchedulePause:'pauseSchedule',automationSchedules:'schedules',automationScheduleArmBackground:'armBackgroundSchedule',automationScheduleEnableBackground:'enableBackgroundSchedule',automationScheduleDisableBackground:'disableBackgroundSchedule',automationScheduleUnregisterBackground:'unregisterBackgroundSchedule',automationSchedulesBackground:'listBackgroundSchedules'};
const APP_FIELDS={appUninstallPlan:['appId'],appUninstallApply:['planId','planHash','approved'],appUninstallReceipts:[]};
const APP_METHODS={appUninstallPlan:'plan',appUninstallApply:'apply',appUninstallReceipts:'receipts'};
const REPAIR_FIELDS={repairExecutePlan:['toolIds'],repairExecuteApply:['planId','planHash','approved'],repairExecuteReceipts:[]};
const REPAIR_METHODS={repairExecutePlan:'plan',repairExecuteApply:'apply',repairExecuteReceipts:'receipts'};
const CHANNELS=Object.freeze(Object.fromEntries(['chooseSource','chooseDestination','scan','plan','execute','cancel','history','undoPreview','undo','revoke',...Object.keys(VAULT_FIELDS),...Object.keys(STARTUP_FIELDS),...Object.keys(SERVICE_FIELDS),...Object.keys(AUTO_FIELDS),...Object.keys(APP_FIELDS),...Object.keys(REPAIR_FIELDS),'event'].map(key=>[key,`knoux:operations:v1:${key}`])));
const fields={chooseSource:[],chooseDestination:[],scan:['sourceId'],plan:['sourceId','destinationId','fileIds','operation','structure','collisionPolicy','categoryFolderNames','categoryDestinations','fileNames'],execute:['planId','planHash','approved'],cancel:[],history:[],undoPreview:['journalId'],undo:['journalId','previewId','previewHash','approved','resolution'],revoke:[]};
function registerOperationIpc({ipcMain,getBridge,assertSender}) {
  for(const [method,allowed] of Object.entries({...fields,...VAULT_FIELDS,...STARTUP_FIELDS,...SERVICE_FIELDS,...AUTO_FIELDS,...APP_FIELDS,...REPAIR_FIELDS})) ipcMain.handle(CHANNELS[method],async(event,...args)=>{
    const capability=`operations.${method}`;
    try {
      assertSender(event);
      if(args.length>1 || (args.length && (!args[0] || typeof args[0]!=='object' || Array.isArray(args[0])))) throw Object.assign(new Error('Expected one typed request.'),{code:'OPERATION_INVALID_INPUT'});
      const request=args[0]||{};
      if(Object.keys(request).some(k=>!allowed.includes(k)) || JSON.stringify(request).length>250000) throw Object.assign(new Error('Unknown operation field or oversized request.'),{code:'OPERATION_INVALID_INPUT'});
      const bridge=getBridge();if(!bridge) throw Object.assign(new Error('Native operation engine unavailable.'),{code:'OPERATION_UNAVAILABLE'});
      const target=method in AUTO_FIELDS?bridge.automationRunner:method in SERVICE_FIELDS?bridge.serviceActions:method in STARTUP_FIELDS?bridge.startupActions:method in VAULT_FIELDS?bridge.storageVault:method in APP_FIELDS?bridge.appActions:method in REPAIR_FIELDS?bridge.repairActions:bridge;
      if(!target)throw Object.assign(new Error('Requested native action provider unavailable.'),{code:'OPERATION_UNAVAILABLE'});
      const data=await target[AUTO_METHODS[method]||SERVICE_METHODS[method]||STARTUP_METHODS[method]||APP_METHODS[method]||REPAIR_METHODS[method]||method](request);
      return ok({capability,source:'KNOuX native operation engine',permission:'per-operation-consent',data});
    } catch(e) {return fail({capability,status:e.code==='UNTRUSTED_SENDER'?'permission_denied':'failed',source:'KNOuX native operation engine',error:{code:e.code,message:e.message}});}
  });
}
module.exports={CHANNELS,registerOperationIpc};
