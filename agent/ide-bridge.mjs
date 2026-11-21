// agent/ide-bridge.mjs: IDE extension bridge and mobile task execution runner.
// Connects with VS Code / Antigravity extension, captures diagnostics, and runs safe tasks.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validateSafeCommand } from '../safe-commands.mjs';

/**
 * Squeezes verbose terminal output for crisp mobile screen display.
 * Strips ANSI codes, collapses multiple blank lines, and preserves failures/summaries.
 */
export function squeezeOutput(rawText, maxLines = 25) {
  if (!rawText) return '';

  // 1. Strip ANSI escape codes
  const stripped = rawText.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '');

  // 2. Collapse consecutive blank lines
  const collapsed = stripped.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const lines = collapsed.split('\n');

  if (lines.length <= maxLines) {
    return lines.join('\n');
  }

  // Preserve the top 6 lines and the bottom 16 lines (where test totals and errors live)
  const headCount = Math.max(3, Math.floor(maxLines * 0.25));
  const tailCount = maxLines - headCount - 1;

  const head = lines.slice(0, headCount);
  const tail = lines.slice(-tailCount);
  const omitted = lines.length - headCount - tailCount;

  return [
    ...head,
    `... [${omitted} lines squeezed for mobile display] ...`,
    ...tail
  ].join('\n');
}

export class IdeBridgeManager {
  constructor() {
    this.ideSession = {
      connected: false,
      id: null,
      name: null,
      version: null,
      workspaceFolders: [],
      activeFile: null,
      lastHeartbeat: null
    };
    this.diagnostics = new Map();
    this.commandQueue = [];
  }

  registerIde({
    id,
    name = 'Antigravity IDE',
    version = '1.0.0',
    workspaceFolders = [],
    activeFile = null
  }) {
    this.ideSession = {
      connected: true,
      id: id || `ide-${crypto.randomBytes(4).toString('hex')}`,
      name,
      version,
      workspaceFolders: workspaceFolders || [],
      activeFile: activeFile || null,
      lastHeartbeat: new Date().toISOString()
    };
    return { ...this.ideSession };
  }

  getIdeStatus() {
    // Check if heartbeat is stale (> 60 seconds)
    if (this.ideSession.lastHeartbeat) {
      const elapsed = Date.now() - new Date(this.ideSession.lastHeartbeat).getTime();
      if (elapsed > 60000) {
        this.ideSession.connected = false;
      }
    }
    return { ...this.ideSession };
  }

  updateDiagnostics(workspacePath, diagList) {
    const key = path.resolve(workspacePath || '.');
    this.diagnostics.set(key, Array.isArray(diagList) ? diagList : []);
  }

  getDiagnostics(workspacePath) {
    if (!workspacePath) {
      return Array.from(this.diagnostics.values()).flat();
    }
    const key = path.resolve(workspacePath);
    return this.diagnostics.get(key) || [];
  }

  openFile({ projectId, file, line = 1, col = 1 }) {
    const commandId = `cmd-${crypto.randomBytes(4).toString('hex')}`;
    const cmd = {
      id: commandId,
      type: 'openFile',
      projectId,
      file,
      line,
      col,
      timestamp: new Date().toISOString()
    };
    this.commandQueue.push(cmd);
    return { success: true, commandId };
  }

  openDiff({ projectId, file, left, right }) {
    const commandId = `cmd-${crypto.randomBytes(4).toString('hex')}`;
    const cmd = {
      id: commandId,
      type: 'openDiff',
      projectId,
      file,
      left,
      right,
      timestamp: new Date().toISOString()
    };
    this.commandQueue.push(cmd);
    return { success: true, commandId };
  }

  getPendingCommands() {
    const cmds = [...this.commandQueue];
    this.commandQueue = [];
    return cmds;
  }

  async runTask({
    projectPath,
    task = 'test',
    command = null,
    args = [],
    timeoutMs = 30000
  }) {
    if (!projectPath || !fs.existsSync(projectPath)) {
      throw new Error(`Project path does not exist: ${projectPath}`);
    }

    let execCmd = command;
    let execArgs = args;

    // If explicit command given, enforce safety validation
    if (execCmd) {
      const fullCmd = [execCmd, ...execArgs].join(' ');
      const validation = validateSafeCommand({ command: fullCmd });
      if (!validation.valid) {
        throw new Error(`Command not allowed: ${validation.reason}`);
      }
    } else {
      // Automatic detection of test runner in project directory
      if (fs.existsSync(path.join(projectPath, 'package.json'))) {
        execCmd = 'npm';
        execArgs = ['test'];
      } else if (fs.existsSync(path.join(projectPath, 'Cargo.toml'))) {
        execCmd = 'cargo';
        execArgs = ['test'];
      } else if (fs.existsSync(path.join(projectPath, 'pytest.ini')) || fs.existsSync(path.join(projectPath, 'pyproject.toml'))) {
        execCmd = 'pytest';
        execArgs = [];
      } else {
        execCmd = 'node';
        execArgs = ['--test'];
      }
    }

    const start = Date.now();

    return new Promise((resolve, reject) => {
      let output = '';
      const child = spawn(execCmd, execArgs, {
        cwd: projectPath,
        env: { ...process.env, CI: '1', FORCE_COLOR: '0' },
        stdio: ['ignore', 'pipe', 'pipe']
      });

      child.stdout.on('data', (d) => { output += d.toString('utf8'); });
      child.stderr.on('data', (d) => { output += d.toString('utf8'); });

      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 1000);
        reject(new Error(`Task timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      child.on('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`Failed to spawn task runner: ${err.message}`));
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        const durationMs = Date.now() - start;
        const squeezed = squeezeOutput(output);
        resolve({
          success: code === 0,
          exitCode: code,
          task,
          command: [execCmd, ...execArgs].join(' '),
          rawOutput: output,
          squeezedOutput: squeezed,
          durationMs
        });
      });
    });
  }
}

/**
 * Directly launches host editor (VS Code or Antigravity IDE) on this machine.
 * Guaranteed to bring the IDE window to focus on macOS via dual CLI and GUI dispatch.
 */
export function launchEditor(targetPath, { line = 1, col = 1, preferredEditor = null } = {}) {
  if (!targetPath) return false;
  try {
    const isFile = fs.existsSync(targetPath) && fs.statSync(targetPath).isFile();
    const arg = isFile && line > 1 ? `${targetPath}:${line}:${col}` : targetPath;
    const flags = isFile && line > 1 ? ['-g', arg] : [arg];

    // 1. CLI launch via 'code'
    try {
      const child = spawn('code', flags, {
        detached: true,
        stdio: 'ignore'
      });
      child.unref();
    } catch {}

    // 2. On macOS, invoke 'open' to guarantee the GUI window activates and focuses
    if (process.platform === 'darwin') {
      const editorApp = preferredEditor || (
        fs.existsSync('/Applications/Visual Studio Code.app')
          ? 'Visual Studio Code'
          : (fs.existsSync('/Applications/Antigravity IDE.app') ? 'Antigravity IDE' : null)
      );
      if (editorApp) {
        spawn('open', ['-a', editorApp, targetPath], {
          detached: true,
          stdio: 'ignore'
        }).unref();
      } else {
        spawn('open', [targetPath], {
          detached: true,
          stdio: 'ignore'
        }).unref();
      }
    }
    console.log(`[ide-bridge] Host editor launched for path: ${targetPath}`);
    return true;
  } catch (err) {
    console.error('[ide-bridge] Failed to launch editor:', err?.message || err);
    return false;
  }
}
