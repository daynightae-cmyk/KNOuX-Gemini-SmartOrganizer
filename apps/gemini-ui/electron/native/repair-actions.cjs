'use strict';
/**
 * KNOuX Gemini - approved repair executor (Mission 11 activation).
 *
 * The read-only RepairBridge keeps publishing measured evidence and immutable
 * previews. This module is the separate, consent-gated execution layer:
 *
 *   fixed tool id -> fixed executable -> fixed typed argument vector
 *   -> native confirmation -> bounded streamed execution -> exit-code
 *   interpretation -> independent read-only verification -> encrypted receipt.
 *
 * There is no user-controlled executable, path, argument or shell. Servicing
 * commands (DISM/SFC) cannot be safely cancelled once started, so no false
 * cancellation channel is exposed; the bounded timeout is the only stop.
 * No automatic elevation: the session must already be elevated.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { ProtectedActionStore } = require('./protected-action-store.cjs');

const execFileAsync = promisify(execFile);
const err = (code, message) => Object.assign(Error(message), { code });
const hash = (value) => crypto.createHash('sha256').update(JSON.stringify(value, (_key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  : item))).digest('hex');
const ID = /^[a-f0-9-]{36}$/i;
const PLAN_TTL_MS = 300000;
const MAX_PLAN_ITEMS = 8;
const MAX_OUTPUT_BYTES = 524288;
const MAX_TAIL_CHARS = 6000;
const MAX_PUBLIC_TAIL = 2000;

const UPDATE_RESET_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  '$ProgressPreference=\'SilentlyContinue\'',
  "$targets=@('wuauserv','bits','cryptsvc')",
  '$stopped=@()',
  'foreach($name in $targets){',
  '  $svc=Get-Service -Name $name -ErrorAction SilentlyContinue',
  "  if($svc -and $svc.Status -eq 'Running'){Stop-Service -Name $name -Force -ErrorAction Stop;$stopped+=$name}",
  '}',
  "$sd=Join-Path $env:SystemRoot 'SoftwareDistribution'",
  '$renamed=$false;$backup=$null',
  'if(Test-Path -LiteralPath $sd){',
  "  $backup=Join-Path $env:SystemRoot ('SoftwareDistribution.knoux-'+(Get-Date -Format 'yyyyMMddHHmmss'))",
  "  if(Test-Path -LiteralPath $backup){throw 'Backup destination already exists'}",
  '  Rename-Item -LiteralPath $sd -NewName (Split-Path -Leaf $backup) -ErrorAction Stop',
  '  $renamed=$true',
  '}',
  'foreach($name in $stopped){Start-Service -Name $name -ErrorAction SilentlyContinue}',
  '[pscustomobject]@{renamed=$renamed;backup=$backup;restarted=@($stopped);cacheRecreated=(Test-Path -LiteralPath $sd)}|ConvertTo-Json -Compress'
].join('\n');

const EXECUTORS = Object.freeze({
  'repair-component-check': Object.freeze({
    toolId: 'repair-component-check',
    exe: 'dism.exe',
    args: Object.freeze(['/Online', '/Cleanup-Image', '/CheckHealth']),
    display: 'DISM.exe /Online /Cleanup-Image /CheckHealth',
    labelEn: 'DISM CheckHealth',
    labelAr: 'فحص صحة المكونات',
    risk: 'elevated-read-only',
    elevationRequired: true,
    rebootRequired: false,
    timeoutMs: 900000,
    capability: 'dism'
  }),
  'repair-component-scan': Object.freeze({
    toolId: 'repair-component-scan',
    exe: 'dism.exe',
    args: Object.freeze(['/Online', '/Cleanup-Image', '/ScanHealth']),
    display: 'DISM.exe /Online /Cleanup-Image /ScanHealth',
    labelEn: 'DISM ScanHealth',
    labelAr: 'مسح صحة المكونات',
    risk: 'elevated-read-only',
    elevationRequired: true,
    rebootRequired: false,
    timeoutMs: 2700000,
    capability: 'dism'
  }),
  'repair-component-restore': Object.freeze({
    toolId: 'repair-component-restore',
    exe: 'dism.exe',
    args: Object.freeze(['/Online', '/Cleanup-Image', '/RestoreHealth']),
    display: 'DISM.exe /Online /Cleanup-Image /RestoreHealth',
    labelEn: 'DISM RestoreHealth',
    labelAr: 'استعادة صحة المكونات',
    risk: 'administrative',
    elevationRequired: true,
    rebootRequired: true,
    timeoutMs: 5400000,
    capability: 'dism',
    verifyRestore: true
  }),
  'repair-files-verify': Object.freeze({
    toolId: 'repair-files-verify',
    exe: 'sfc.exe',
    args: Object.freeze(['/verifyonly']),
    display: 'sfc.exe /verifyonly',
    labelEn: 'SFC VerifyOnly',
    labelAr: 'تحقق سلامة الملفات',
    risk: 'elevated-read-only',
    elevationRequired: true,
    rebootRequired: false,
    timeoutMs: 1800000,
    capability: 'sfc'
  }),
  'repair-files-repair': Object.freeze({
    toolId: 'repair-files-repair',
    exe: 'sfc.exe',
    args: Object.freeze(['/scannow']),
    display: 'sfc.exe /scannow',
    labelEn: 'SFC ScanNow',
    labelAr: 'إصلاح ملفات النظام',
    risk: 'administrative',
    elevationRequired: true,
    rebootRequired: true,
    timeoutMs: 3600000,
    capability: 'sfc'
  }),
  'repair-dns-flush': Object.freeze({
    toolId: 'repair-dns-flush',
    exe: 'ipconfig.exe',
    args: Object.freeze(['/flushdns']),
    display: 'ipconfig.exe /flushdns',
    labelEn: 'Flush DNS cache',
    labelAr: 'مسح ذاكرة DNS',
    risk: 'administrative',
    elevationRequired: false,
    rebootRequired: false,
    timeoutMs: 60000,
    capability: 'network'
  }),
  'repair-winsock-reset': Object.freeze({
    toolId: 'repair-winsock-reset',
    exe: 'netsh.exe',
    args: Object.freeze(['winsock', 'reset']),
    display: 'netsh.exe winsock reset',
    labelEn: 'Reset Winsock catalog',
    labelAr: 'إعادة كتالوج Winsock',
    risk: 'administrative',
    elevationRequired: true,
    rebootRequired: true,
    timeoutMs: 120000,
    capability: 'network'
  }),
  'repair-tcpip-reset': Object.freeze({
    toolId: 'repair-tcpip-reset',
    exe: 'netsh.exe',
    args: Object.freeze(['int', 'ip', 'reset']),
    display: 'netsh.exe int ip reset',
    labelEn: 'Reset TCP/IP stack',
    labelAr: 'إعادة مكدس TCP/IP',
    risk: 'administrative',
    elevationRequired: true,
    rebootRequired: true,
    timeoutMs: 120000,
    capability: 'network'
  }),
  'repair-update-reset': Object.freeze({
    toolId: 'repair-update-reset',
    exe: 'powershell.exe',
    script: UPDATE_RESET_SCRIPT,
    display: 'Stop update services → rename SoftwareDistribution → restart services (fixed PowerShell)',
    labelEn: 'Windows Update servicing reset',
    labelAr: 'إعادة تهيئة خدمة التحديث',
    risk: 'administrative',
    elevationRequired: true,
    rebootRequired: true,
    timeoutMs: 600000,
    capability: 'update'
  })
});

const EXECUTABLE_TOOL_IDS = Object.freeze(Object.keys(EXECUTORS));

function sanitizeLine(value) {
  return String(value)
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .slice(0, 400);
}

function sanitizeBlock(value) {
  return sanitizeLine(value.replace(/\r\n/g, '\n').replace(/\r/g, '\n'));
}

function tailOf(value, limit = MAX_TAIL_CHARS) {
  const text = String(value || '');
  return text.length > limit ? text.slice(text.length - limit) : text;
}

/** Bounded streamed process runner. No shell, no inherited stdin. */
function createStreamRunner({ spawnImpl = spawn, platform = process.platform } = {}) {
  return (exe, args, options = {}) => new Promise((resolve, reject) => {
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 120000;
    const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : MAX_OUTPUT_BYTES;
    let stdout = '';
    let stderr = '';
    let bytes = 0;
    let truncated = false;
    let killed = false;
    let emitted = 0;
    const startedAt = Date.now();
    let child;
    try {
      child = spawnImpl(exe, args, {
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ...(options.env || {}) }
      });
    } catch (error) {
      reject(err('REPAIR_PROVIDER_UNAVAILABLE', `The fixed ${path.basename(exe)} provider could not be started.`));
      return;
    }
    const timer = setTimeout(() => {
      killed = true;
      try { child.kill(); } catch { /* bounded timeout already recorded */ }
    }, timeoutMs);
    const take = (chunk, target) => {
      const text = String(chunk);
      if (bytes >= maxBytes) { truncated = true; return ''; }
      const room = maxBytes - bytes;
      const slice = text.slice(0, room);
      bytes += Buffer.byteLength(slice);
      if (slice.length < text.length) truncated = true;
      if (target === 'err') stderr += slice; else stdout += slice;
      return slice;
    };
    const emitLines = (text) => {
      if (typeof options.onLine !== 'function' || !text || emitted >= 200) return;
      for (const line of text.split(/\r?\n/)) {
        const clean = sanitizeLine(line).trim();
        if (!clean || emitted >= 200) continue;
        emitted += 1;
        try { options.onLine(clean); } catch { /* a listener never breaks the command */ }
      }
    };
    child.stdout?.on('data', (chunk) => emitLines(take(chunk.toString('utf8'), 'out')));
    child.stderr?.on('data', (chunk) => emitLines(take(chunk.toString('utf8'), 'err')));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(err('REPAIR_PROVIDER_UNAVAILABLE', `The fixed ${path.basename(exe)} provider failed to start: ${String(error.message).slice(0, 160)}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        exitCode: Number.isInteger(code) ? code : null,
        stdout: sanitizeBlock(stdout),
        stderr: sanitizeBlock(stderr),
        durationMs: Date.now() - startedAt,
        killed,
        timeout: killed,
        truncated
      });
    });
  });
}

function verdictFor(toolId, result) {
  const output = `${result.stdout}\n${result.stderr}`;
  if (toolId.startsWith('repair-component')) {
    if (/no component store corruption detected/i.test(output)) return 'healthy';
    if (/component store is repairable|repairable/i.test(output)) return 'repairable';
    if (/restore operation completed successfully|repair completed successfully|operation completed successfully/i.test(output)) return 'repaired';
    if (/error|failed/i.test(output)) return 'error';
    return 'unknown';
  }
  if (toolId.startsWith('repair-files')) {
    if (/did not find any integrity violations/i.test(output)) return 'clean';
    if (/successfully repaired|repair completed successfully/i.test(output)) return 'repaired';
    if (/unable to fix|could not be repaired|were not repaired/i.test(output)) return 'unrepaired';
    if (/error|failed/i.test(output)) return 'error';
    return 'unknown';
  }
  return result.exitCode === 0 ? 'succeeded' : 'failed';
}

function exitMeaning(toolId, result) {
  const code = result.exitCode;
  if (result.timeout) return { ok: false, reason: 'REPAIR_TIMEOUT', message: 'The bounded command timeout expired; the result is uncertain.' };
  if (code === null) return { ok: false, reason: 'REPAIR_EXIT_UNKNOWN', message: 'The command ended without a measurable exit code.' };
  if (toolId.startsWith('repair-component')) {
    if (code === 0) return { ok: true, reason: 'DISM exit 0' };
    if (code === 3010 || code === 3011) return { ok: true, reason: `DISM exit ${code}: reboot required` };
    return { ok: false, reason: `DISM exit ${code}`, message: `DISM reported exit code ${code}.` };
  }
  if (toolId.startsWith('repair-files')) {
    const verdict = verdictFor(toolId, result);
    if (code === 0 && verdict !== 'unrepaired' && verdict !== 'error') return { ok: true, reason: `SFC exit 0 (${verdict})` };
    return { ok: false, reason: `SFC exit ${code} (${verdict})`, message: 'SFC did not report a clean or successfully repaired result.' };
  }
  if (code === 0) return { ok: true, reason: 'exit 0' };
  return { ok: false, reason: `exit ${code}`, message: `The fixed provider reported exit code ${code}.` };
}

class RepairActions {
  constructor({ operations, getSnapshot, userDataPath, safeStorage, run, runFile, readReboot, platform = process.platform, now = Date.now, powershellPath } = {}) {
    this.operations = operations;
    this.getSnapshot = getSnapshot;
    this.store = new ProtectedActionStore({ userDataPath, namespace: 'repair-execution-receipts', safeStorage });
    this.platform = platform;
    this.now = now;
    this.plans = new Map();
    this.powershell = powershellPath || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    this.run = run || createStreamRunner({ platform });
    this.runFile = runFile || execFileAsync;
    this.readReboot = readReboot || (() => this.detectReboot());
  }

  publicPlan(plan) {
    return {
      id: plan.id,
      planHash: plan.planHash,
      mode: 'execute',
      createdAt: plan.createdAt,
      expiresAt: plan.expiresAt,
      total: plan.items.length,
      items: plan.items.map((item) => ({
        toolId: item.toolId,
        labelEn: item.labelEn,
        labelAr: item.labelAr,
        display: item.display,
        risk: item.risk,
        elevationRequired: item.elevationRequired,
        rebootRequired: item.rebootRequired,
        timeoutMs: item.timeoutMs
      })),
      elevation: { ...plan.elevation },
      rebootExpected: plan.items.some((item) => item.rebootRequired),
      execution: { available: true, mode: 'per-user-consent', cancellable: false }
    };
  }

  publicReceipt(receipt) {
    const items = Array.isArray(receipt.items) ? receipt.items : [];
    return {
      id: receipt.id,
      kind: 'repair-execution-v1',
      status: receipt.status,
      planHash: receipt.planHash,
      toolIds: Array.isArray(receipt.toolIds) ? receipt.toolIds : [],
      elevation: receipt.elevation || { required: false, isAdmin: null, method: 'user-initiated UAC only' },
      reboot: receipt.reboot || { before: null, after: null },
      startedAt: receipt.startedAt,
      updatedAt: receipt.updatedAt,
      error: receipt.error || null,
      cancellable: false,
      items: items.map((item) => ({
        toolId: item.toolId,
        status: item.status,
        display: item.display,
        exitCode: item.exitCode == null ? null : item.exitCode,
        durationMs: item.durationMs == null ? null : item.durationMs,
        timedOut: item.timedOut === true,
        outputDigest: item.outputDigest || null,
        tail: String(item.tail || '').slice(-MAX_PUBLIC_TAIL),
        verification: item.verification || null,
        error: item.error || null
      }))
    };
  }

  remember(plan) {
    plan.id = crypto.randomUUID();
    plan.expiresAt = this.now() + PLAN_TTL_MS;
    plan.planHash = hash({ mode: plan.mode, items: plan.items, elevation: plan.elevation, rebootExpected: plan.rebootExpected });
    if (this.plans.size >= 16) this.plans.delete(this.plans.keys().next().value);
    this.plans.set(plan.id, plan);
    return this.publicPlan(plan);
  }

  buildExecutor(toolId) {
    const spec = EXECUTORS[toolId];
    if (!spec) throw err('REPAIR_TOOL_NOT_EXECUTABLE', `${String(toolId).slice(0, 80)} has no approved native executor. The Windows settings handoff remains the supported path for that service.`);
    if (toolId === 'repair-update-reset') {
      const encoded = Buffer.from(UPDATE_RESET_SCRIPT, 'utf16le').toString('base64');
      return {
        spec,
        exe: this.powershell,
        args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded]
      };
    }
    return { spec, exe: spec.exe, args: [...spec.args] };
  }

  async plan({ toolIds } = {}) {
    this.store.available();
    if (this.platform !== 'win32') throw err('REPAIR_UNSUPPORTED', 'The repair executors require Windows.');
    if (!Array.isArray(toolIds) || !toolIds.length) throw err('REPAIR_INPUT_INVALID', 'Select at least one repair tool.');
    if (toolIds.length > MAX_PLAN_ITEMS) throw err('REPAIR_INPUT_INVALID', 'Too many repair tools for one bounded plan.');
    const ids = [];
    for (const candidate of toolIds) {
      if (typeof candidate !== 'string' || !EXECUTORS[candidate]) throw err('REPAIR_TOOL_NOT_EXECUTABLE', 'Only the shipped fixed repair executors can be planned.');
      if (ids.includes(candidate)) throw err('REPAIR_TOOL_NOT_EXECUTABLE', 'Duplicate repair tool in plan.');
      ids.push(candidate);
    }
    let snapshot;
    try { snapshot = await this.getSnapshot(); } catch { snapshot = null; }
    if (!snapshot?.identity) throw err('REPAIR_NOT_MEASURED', 'Run a Recovery Lab discovery first: the executor needs measured tool and elevation evidence.');
    const identity = snapshot.identity;
    if ((identity.dismAvailable !== true && ids.some((id) => id.startsWith('repair-component')))
      || (identity.sfcAvailable !== true && ids.some((id) => id.startsWith('repair-files')))) {
      throw err('REPAIR_TOOL_UNAVAILABLE', 'The selected Windows servicing tool was not measured as available on this machine.');
    }
    const elevationRequired = ids.some((id) => EXECUTORS[id].elevationRequired);
    if (elevationRequired && identity.isAdmin !== true) {
      throw err('REPAIR_ELEVATION_REQUIRED', 'This repair requires an elevated KNOuX session. Close KNOuX and relaunch it with "Run as administrator"; no automatic elevation is attempted.');
    }
    const items = ids.map((toolId) => {
      const executor = this.buildExecutor(toolId);
      return {
        toolId,
        exe: executor.exe,
        args: executor.args,
        display: executor.spec.display,
        labelEn: executor.spec.labelEn,
        labelAr: executor.spec.labelAr,
        risk: executor.spec.risk,
        elevationRequired: executor.spec.elevationRequired,
        rebootRequired: executor.spec.rebootRequired,
        timeoutMs: executor.spec.timeoutMs
      };
    });
    return this.remember({
      mode: 'execute',
      items,
      elevation: { required: elevationRequired, isAdmin: identity.isAdmin === true, method: 'user-initiated UAC only' },
      rebootExpected: items.some((item) => item.rebootRequired)
    });
  }

  async load(id) {
    if (!ID.test(String(id))) throw err('REPAIR_RECEIPT_INVALID', 'Invalid repair receipt identifier.');
    const receipt = await this.store.load(id);
    if (receipt.kind !== 'repair-execution-v1') throw err('REPAIR_RECEIPT_INVALID', 'This receipt does not belong to the repair executor.');
    return receipt;
  }

  async receipts() {
    this.store.available();
    const results = [];
    for (const id of (await this.store.ids()).slice(-20).reverse()) {
      try { results.push(this.publicReceipt(await this.load(id))); }
      catch { results.push({ id, status: 'unreadable', error: 'The protected receipt cannot be decrypted or validated.', toolIds: [], items: [] }); }
    }
    return results;
  }

  parseUpdateResult(result) {
    const text = String(result.stdout || '').trim();
    if (!text) return null;
    const last = text.split(/\r?\n/).filter(Boolean).pop();
    try { return JSON.parse(last); } catch { return null; }
  }

  async verifyAfter(item, result) {
    const toolId = item.toolId;
    const base = { kind: 'command-output', ok: null, verdict: verdictFor(toolId, result), detail: '', measured: {} };
    if (toolId === 'repair-component-restore') {
      try {
        const check = await this.runFile('dism.exe', ['/Online', '/Cleanup-Image', '/CheckHealth'], { windowsHide: true, timeout: 600000, maxBuffer: 262144 });
        const verdict = verdictFor('repair-component-check', { stdout: String(check.stdout || ''), stderr: String(check.stderr || ''), exitCode: 0 });
        return { kind: 'dism-checkhealth', ok: verdict === 'healthy' || verdict === 'repaired', verdict, detail: 'An independent read-only CheckHealth ran after RestoreHealth.', measured: { checkExitCode: 0 } };
      } catch (error) {
        return { kind: 'dism-checkhealth', ok: null, verdict: 'unavailable', detail: 'RestoreHealth finished, but the read-only CheckHealth verification could not be measured.', measured: {} };
      }
    }
    if (toolId === 'repair-dns-flush') {
      try {
        const read = await this.runFile('ipconfig.exe', ['/displaydns'], { windowsHide: true, timeout: 30000, maxBuffer: 524288 });
        const output = String(read.stdout || '');
        const records = (output.match(/Record Name|A \(Host\) Record/gi) || []).length;
        return { kind: 'dns-cache-read', ok: true, verdict: records > 0 ? 'cache-repopulated' : 'cache-readable-empty', detail: 'The resolver cache was read back after the flush.', measured: { records } };
      } catch {
        return { kind: 'dns-cache-read', ok: null, verdict: 'unavailable', detail: 'The DNS cache could not be read back; the flush result remains command-level only.', measured: {} };
      }
    }
    if (toolId === 'repair-winsock-reset') {
      try {
        const read = await this.runFile('netsh.exe', ['winsock', 'show', 'catalog'], { windowsHide: true, timeout: 30000, maxBuffer: 524288 });
        const providers = (String(read.stdout || '').match(/Entry Type|Winsock Catalog Provider Entry/gi) || []).length;
        return { kind: 'winsock-catalog-read', ok: true, verdict: 'catalog-readable', detail: 'The Winsock catalog was read back after the reset.', measured: { providers } };
      } catch {
        return { kind: 'winsock-catalog-read', ok: null, verdict: 'unavailable', detail: 'The Winsock catalog could not be read back.', measured: {} };
      }
    }
    if (toolId === 'repair-tcpip-reset') {
      try {
        await this.runFile('netsh.exe', ['int', 'ip', 'show', 'config'], { windowsHide: true, timeout: 30000, maxBuffer: 524288 });
        return { kind: 'tcpip-config-read', ok: true, verdict: 'config-readable', detail: 'The TCP/IP configuration was read back after the reset.', measured: {} };
      } catch {
        return { kind: 'tcpip-config-read', ok: null, verdict: 'unavailable', detail: 'The TCP/IP configuration could not be read back.', measured: {} };
      }
    }
    if (toolId === 'repair-update-reset') {
      const parsed = this.parseUpdateResult(result);
      try {
        const query = await this.runFile('sc.exe', ['query', 'wuauserv'], { windowsHide: true, timeout: 15000, maxBuffer: 65536 });
        const text = String(query.stdout || '');
        return {
          kind: 'update-service-read',
          ok: parsed ? true : null,
          verdict: parsed?.renamed ? 'cache-renamed' : 'cache-not-renamed',
          detail: 'The Windows Update service was queried after the reset.',
          measured: { renamed: parsed?.renamed === true, backup: parsed?.backup || null, serviceState: /RUNNING/i.test(text) ? 'running' : /STOPPED/i.test(text) ? 'stopped' : 'unknown' }
        };
      } catch {
        return { kind: 'update-service-read', ok: parsed ? true : null, verdict: parsed?.renamed ? 'cache-renamed' : 'unknown', detail: 'The servicing result was parsed, but the service read-back was unavailable.', measured: {} };
      }
    }
    return base;
  }

  async detectReboot() {
    let answered = false;
    for (const key of [
      'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending',
      'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired'
    ]) {
      try {
        await this.runFile('reg.exe', ['query', key], { windowsHide: true, timeout: 5000, maxBuffer: 65536 });
        return true;
      } catch (error) {
        const text = String(error?.stderr || error?.message || '');
        if (/unable to find|not find|cannot find|ERROR: The system was unable/i.test(text) || error?.code === 1) { answered = true; continue; }
        answered = false;
        break;
      }
    }
    try {
      await this.runFile('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager', '/v', 'PendingFileRenameOperations'], { windowsHide: true, timeout: 5000, maxBuffer: 65536 });
      return true;
    } catch (error) {
      const text = String(error?.stderr || error?.message || '');
      if (/unable to find|not find|cannot find/i.test(text) || error?.code === 1) return answered ? false : false;
      return null;
    }
  }

  async apply({ planId, planHash, approved } = {}) {
    if (approved !== true) throw err('REPAIR_APPROVAL_REQUIRED', 'Approve this exact repair plan first.');
    return this.operations.runJob('repair-execution', 'repair-execution', async ({ event }) => {
      // Servicing commands cannot be safely interrupted mid-operation.
      this.operations.active.cancel = null;
      const plan = this.plans.get(planId);
      if (!plan || plan.planHash !== planHash || plan.expiresAt <= this.now()) throw err('REPAIR_PLAN_MISMATCH', 'Review a current exact repair plan.');
      this.store.available();
      let snapshot;
      try { snapshot = await this.getSnapshot(); } catch { snapshot = null; }
      if (!snapshot?.identity) throw err('REPAIR_NOT_MEASURED', 'Measured repair evidence must be refreshed before execution.');
      if (plan.elevation.required && snapshot.identity.isAdmin !== true) throw err('REPAIR_ELEVATION_REQUIRED', 'The session is no longer elevated. Relaunch KNOuX as administrator and review a fresh plan.');
      if (!await this.operations.confirm({
        kind: 'repair-execution',
        plan: {
          ...this.publicPlan(plan),
          identity: {
            osName: snapshot.identity.osName,
            osBuild: snapshot.identity.osBuild,
            isAdmin: snapshot.identity.isAdmin,
            pendingReboot: snapshot.identity.pendingReboot
          }
        }
      })) throw err('REPAIR_CONSENT_DENIED', 'Native repair confirmation was declined.');
      if (plan.expiresAt <= this.now()) throw err('REPAIR_PLAN_MISMATCH', 'The plan expired while awaiting confirmation.');
      this.plans.delete(planId);
      const receipt = {
        id: crypto.randomUUID(),
        kind: 'repair-execution-v1',
        planHash: plan.planHash,
        toolIds: plan.items.map((item) => item.toolId),
        status: 'prepared',
        elevation: { ...plan.elevation },
        reboot: { before: snapshot.identity.pendingReboot == null ? null : snapshot.identity.pendingReboot, after: null },
        startedAt: new Date(this.now()).toISOString(),
        updatedAt: new Date(this.now()).toISOString(),
        error: null,
        items: plan.items.map((item) => ({ toolId: item.toolId, status: 'pending', display: item.display, exitCode: null, durationMs: null, timedOut: false, outputDigest: null, tail: '', verification: null, error: null }))
      };
      await this.store.save(receipt);
      receipt.status = 'running';
      receipt.updatedAt = new Date(this.now()).toISOString();
      await this.store.save(receipt);
      event('started', { completed: 0, total: plan.items.length, receiptId: receipt.id, mode: 'repair-execution' });
      let completed = 0;
      try {
        for (let index = 0; index < plan.items.length; index += 1) {
          const item = plan.items[index];
          const record = receipt.items[index];
          record.status = 'running';
          event('item-started', { completed, total: plan.items.length, toolId: item.toolId, display: item.display, receiptId: receipt.id });
          let lastEmit = 0;
          let lastLine = '';
          const result = await this.run(item.exe, item.args, {
            timeoutMs: item.timeoutMs,
            maxBytes: MAX_OUTPUT_BYTES,
            onLine: (line) => {
              lastLine = line;
              const now = Date.now();
              if (now - lastEmit < 1200) return;
              lastEmit = now;
              event('progress', { completed, total: plan.items.length, toolId: item.toolId, line, receiptId: receipt.id });
            }
          });
          const meaning = exitMeaning(item.toolId, result);
          const verdict = verdictFor(item.toolId, result);
          record.exitCode = result.exitCode;
          record.durationMs = result.durationMs;
          record.timedOut = result.timeout === true;
          record.outputDigest = crypto.createHash('sha256').update(`${result.stdout}\n${result.stderr}`).digest('hex');
          record.tail = tailOf(`${result.stdout}\n${result.stderr}`);
          record.error = meaning.ok ? null : (meaning.message || meaning.reason);
          event('verifying', { completed, total: plan.items.length, toolId: item.toolId, exitCode: result.exitCode, receiptId: receipt.id });
          let verification = { kind: 'exit-code', ok: meaning.ok, verdict, detail: meaning.reason, measured: { exitCode: result.exitCode } };
          if (meaning.ok) {
            try { verification = await this.verifyAfter(item, result); } catch { /* keep the exit-code verification */ }
          }
          record.verification = verification;
          record.status = meaning.ok ? 'completed' : 'failed';
          if (!meaning.ok) record.status = 'failed';
          receipt.updatedAt = new Date(this.now()).toISOString();
          await this.store.save(receipt);
          event('item-completed', { completed: meaning.ok ? completed + 1 : completed, total: plan.items.length, toolId: item.toolId, status: record.status, exitCode: result.exitCode, verdict: verification.verdict, receiptId: receipt.id });
          if (!meaning.ok) {
            receipt.status = completed > 0 ? 'partial' : 'failed';
            receipt.error = record.error || meaning.reason;
            break;
          }
          completed += 1;
          record.status = 'completed';
        }
        if (receipt.status === 'running') {
          receipt.status = completed === plan.items.length ? 'completed' : (completed > 0 ? 'partial' : 'failed');
          if (receipt.status === 'failed' && !receipt.error) receipt.error = 'No repair command completed.';
        }
        try { receipt.reboot.after = await this.readReboot(); } catch { receipt.reboot.after = null; }
        receipt.updatedAt = new Date(this.now()).toISOString();
        await this.store.save(receipt);
        event(receipt.status === 'completed' ? 'completed' : 'failed', { completed, total: plan.items.length, receiptId: receipt.id, status: receipt.status, rebootAfter: receipt.reboot.after });
        return this.publicReceipt(receipt);
      } catch (error) {
        receipt.status = 'uncertain';
        receipt.error = String(error?.message || error).slice(0, 300);
        receipt.updatedAt = new Date(this.now()).toISOString();
        await this.store.save(receipt).catch(() => {});
        throw error;
      }
    });
  }

  revoke() {
    this.plans.clear();
  }
}

module.exports = {
  RepairActions,
  EXECUTORS,
  EXECUTABLE_TOOL_IDS,
  UPDATE_RESET_SCRIPT,
  createStreamRunner,
  verdictFor,
  exitMeaning
};
