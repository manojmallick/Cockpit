// extension/src/extension.js: Project Cockpit IDE Bridge for VS Code and Google Antigravity.
// Zero external dependencies. Uses VS Code API and Node HTTP client.

let pollTimer = null;

/**
 * Activates the extension.
 * @param {import('vscode')} vscode
 */
function activate(vscode) {
  const config = vscode.workspace.getConfiguration('cockpit');
  const agentUrl = config.get('agentUrl') || 'http://127.0.0.1:4317';
  const ideName = vscode.env.appName || 'VS Code';

  // Helper to make HTTP POST requests to Cockpit agent
  async function postJson(urlPath, data) {
    try {
      const res = await fetch(`${agentUrl}${urlPath}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-cockpit-source': 'ide-extension'
        },
        body: JSON.stringify(data)
      });
      return await res.json();
    } catch {
      return null;
    }
  }

  // Register IDE session with Cockpit agent
  async function syncRegistration() {
    const folders = (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
    const activeDoc = vscode.window.activeTextEditor?.document?.uri?.fsPath || null;

    await postJson('/api/v1/ide/register', {
      name: ideName,
      version: vscode.version || '1.0.0',
      workspaceFolders: folders,
      activeFile: activeDoc
    });
  }

  // Send diagnostics to Cockpit agent
  async function syncDiagnostics() {
    const folders = (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath);
    for (const folder of folders) {
      const allDiags = vscode.languages.getDiagnostics();
      const folderDiags = [];

      for (const [uri, diags] of allDiags) {
        if (uri.fsPath.startsWith(folder)) {
          for (const d of diags) {
            folderDiags.push({
              file: uri.fsPath.replace(folder + '/', ''),
              line: d.range.start.line + 1,
              col: d.range.start.character + 1,
              severity: d.severity === 0 ? 'error' : d.severity === 1 ? 'warning' : 'info',
              message: d.message
            });
          }
        }
      }

      await postJson('/api/v1/ide/diagnostics', {
        workspacePath: folder,
        diagnostics: folderDiags
      });
    }
  }

  // Poll for queued commands from phone/agent (openFile, openDiff, runTask)
  async function pollCommands() {
    try {
      const res = await fetch(`${agentUrl}/api/v1/ide/commands`, {
        headers: { 'x-cockpit-source': 'ide-extension' }
      });
      if (!res.ok) return;
      const data = await res.json();
      const commands = data.commands || [];

      for (const cmd of commands) {
        if (cmd.type === 'openFile') {
          const doc = await vscode.workspace.openTextDocument(cmd.file);
          const editor = await vscode.window.showTextDocument(doc);
          if (cmd.line) {
            const line = Math.max(0, cmd.line - 1);
            const col = Math.max(0, (cmd.col || 1) - 1);
            const pos = new vscode.Position(line, col);
            editor.selection = new vscode.Selection(pos, pos);
            editor.revealRange(new vscode.Range(pos, pos));
          }
        } else if (cmd.type === 'openDiff') {
          const leftUri = vscode.Uri.file(cmd.left);
          const rightUri = vscode.Uri.file(cmd.right);
          await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, `Diff: ${cmd.file || 'File'}`);
        }
      }
    } catch {
      // ignore network errors if Cockpit agent is not running
    }
  }

  // Initial sync
  syncRegistration();
  syncDiagnostics();

  // Watch active file changes
  vscode.window.onDidChangeActiveTextEditor(() => {
    syncRegistration();
  });

  // Watch diagnostics changes
  vscode.languages.onDidChangeDiagnostics(() => {
    syncDiagnostics();
  });

  // Start command polling loop (every 2 seconds)
  pollTimer = setInterval(pollCommands, 2000);

  // Register command palette shortcuts
  vscode.commands.registerCommand('cockpit.syncStatus', () => {
    syncRegistration();
    syncDiagnostics();
    vscode.window.showInformationMessage('Project Cockpit: IDE status synced.');
  });
}

function deactivate() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

module.exports = {
  activate,
  deactivate
};
