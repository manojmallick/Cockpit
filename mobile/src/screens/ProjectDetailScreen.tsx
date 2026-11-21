// mobile/src/screens/ProjectDetailScreen.tsx: Detailed project inspection with Git status, cross-machine copies, divergence flags, IDE bridge, and remote task runner.

import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Alert
} from 'react-native';
import type {
  ProjectDetail,
  MachineCopy,
  DivergenceFlag,
  TaskRunResult,
  IdeStatus,
  DiagnosticItem,
  VerificationFlag,
  VerificationResult,
  VerificationHistoryEntry,
  VerificationTrend,
  VerificationRunResponse
} from '../types';

interface ProjectDetailScreenProps {
  project: ProjectDetail;
  copies?: MachineCopy[];
  divergenceFlags?: DivergenceFlag[];
  latestMachine?: { id: string; name: string } | null;
  ideStatus?: IdeStatus | null;
  diagnostics?: DiagnosticItem[];
  verificationHistory?: VerificationHistoryEntry[];
  verificationTrend?: VerificationTrend | null;
  onRunTask?: (task: string) => Promise<TaskRunResult>;
  onRunVerification?: (commandId?: string) => Promise<VerificationRunResponse>;
  onOpenInIde?: (file?: string) => Promise<void>;
  onStartSession?: (agent: string, command?: string) => Promise<{ success: boolean; session: any }>;
  onStopSession?: (sessionId: string) => Promise<{ success: boolean; reason?: string }>;
  onFetchSessionOutput?: (sessionId: string) => Promise<{ session: any }>;
  onOpenScreen?: () => void;
  onBack: () => void;
}

export const ProjectDetailScreen: React.FC<ProjectDetailScreenProps> = ({
  project,
  copies,
  divergenceFlags,
  latestMachine,
  ideStatus,
  diagnostics = [],
  verificationHistory = [],
  verificationTrend,
  onRunTask,
  onRunVerification,
  onOpenInIde,
  onStartSession,
  onStopSession,
  onFetchSessionOutput,
  onOpenScreen,
  onBack
}) => {
  const [openingIde, setOpeningIde] = useState(false);
  const [activeSession, setActiveSession] = useState<any | null>(null);
  const [startingSession, setStartingSession] = useState<string | null>(null);
  const [sessionOutput, setSessionOutput] = useState<string>('');
  const [stoppingSession, setStoppingSession] = useState(false);
  const [runningTask, setRunningTask] = useState(false);
  const [taskResult, setTaskResult] = useState<TaskRunResult | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);

  const [runningVerification, setRunningVerification] = useState(false);
  const [verificationResult, setVerificationResult] = useState<VerificationResult | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [historyList, setHistoryList] = useState<VerificationHistoryEntry[]>(verificationHistory);
  const [currentTrend, setCurrentTrend] = useState<VerificationTrend | null>(verificationTrend || null);

  useEffect(() => {
    if (!activeSession || !onFetchSessionOutput) return;
    const timer = setInterval(async () => {
      try {
        const res = await onFetchSessionOutput(activeSession.id);
        if (res?.session) {
          if (res.session.output) setSessionOutput(res.session.output);
          if (res.session.status !== 'running') {
            setActiveSession(null);
          }
        }
      } catch {}
    }, 2000);
    return () => clearInterval(timer);
  }, [activeSession, onFetchSessionOutput]);

  const handleOpenIdePress = async () => {
    if (!onOpenInIde || openingIde) return;
    setOpeningIde(true);
    try {
      await onOpenInIde();
    } finally {
      setOpeningIde(false);
    }
  };

  const handleStartAgent = async (agentName: string) => {
    if (!onStartSession || startingSession) return;
    setStartingSession(agentName);
    try {
      const res = await onStartSession(agentName);
      if (res?.session) {
        setActiveSession(res.session);
        setSessionOutput(res.session.output || `[Started ${agentName} session (${res.session.id})... Waiting for terminal output]\n`);
      }
    } catch (err: any) {
      Alert.alert('Agent Launch Error', err?.message || 'Failed to start agent session');
    } finally {
      setStartingSession(null);
    }
  };

  const handleStopAgent = async () => {
    if (!activeSession || !onStopSession || stoppingSession) return;
    setStoppingSession(true);
    try {
      await onStopSession(activeSession.id);
      setActiveSession(null);
      setSessionOutput((prev) => prev + '\n[Session terminated by user]');
    } catch (err: any) {
      Alert.alert('Stop Error', err?.message || 'Failed to stop session');
    } finally {
      setStoppingSession(false);
    }
  };

  const handleRunTests = async () => {
    if (!onRunTask) return;
    setRunningTask(true);
    setTaskError(null);
    try {
      const res = await onRunTask('test');
      setTaskResult(res);
    } catch (err: any) {
      setTaskError(err?.message || 'Task execution failed');
    } finally {
      setRunningTask(false);
    }
  };

  const handleVerify = async (commandId?: string) => {
    if (!onRunVerification) return;
    setRunningVerification(true);
    setVerificationError(null);
    try {
      const res = await onRunVerification(commandId);
      setVerificationResult(res.result);
      if (res.trend) {
        setCurrentTrend(res.trend);
      }
      setHistoryList((prev) => [
        {
          timestamp: new Date().toISOString(),
          projectId: project.id,
          commitHash: project.lastCommit?.hash || null,
          command: res.result.command,
          success: res.result.success,
          exitCode: res.result.exitCode,
          durationMs: res.result.durationMs,
          agentClaim: (project.sessions && project.sessions[0]?.claimedOutcome) || null,
          status: res.result.status,
          flags: res.result.flags
        },
        ...prev
      ]);
    } catch (err: any) {
      setVerificationError(err?.message || 'Verification execution failed');
    } finally {
      setRunningVerification(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Navigation */}
      <View style={styles.navBar}>
        <TouchableOpacity style={styles.backButton} onPress={onBack}>
          <Text style={styles.backButtonText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.navTitle} numberOfLines={1}>
          {project.name}
        </Text>
        <View style={styles.navRightRow}>
          {onOpenScreen && (
            <TouchableOpacity style={styles.navScreenButton} onPress={onOpenScreen}>
              <Text style={styles.navScreenButtonText}>🖥 Screen</Text>
            </TouchableOpacity>
          )}
          <View style={styles.healthTag}>
            <Text style={[styles.healthTagText, project.health === 'attention' ? styles.textAttention : project.health === 'watch' ? styles.textWatch : styles.textOk]}>
              {(project.health || 'ok').toUpperCase()}
            </Text>
          </View>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Fleet Cross-Machine Status (Phase 2) */}
        {copies && copies.length > 1 && (
          <View style={[styles.card, styles.fleetCard]}>
            <Text style={styles.cardTitle}>Fleet Clones ({copies.length} Macs)</Text>

            {latestMachine && (
              <View style={styles.latestBanner}>
                <Text style={styles.latestText}>
                  ★ Latest work is on <Text style={styles.boldText}>{latestMachine.name}</Text>
                </Text>
              </View>
            )}

            {divergenceFlags && divergenceFlags.length > 0 && (
              <View style={styles.divergenceBox}>
                {divergenceFlags.map((df, idx) => (
                  <View key={idx} style={styles.divergenceItem}>
                    <Text style={styles.divergenceLabel}>⚠️ {df.label}</Text>
                    {df.evidence && <Text style={styles.divergenceEvidence}>{df.evidence}</Text>}
                  </View>
                ))}
              </View>
            )}

            <View style={styles.copiesList}>
              {copies.map((c, idx) => (
                <View key={idx} style={styles.copyCard}>
                  <View style={styles.copyHeader}>
                    <Text style={styles.copyMachineName}>{c.machineName}</Text>
                    <Text style={styles.copyBranch}>⎇ {c.branch || 'HEAD'}</Text>
                  </View>
                  <Text style={styles.copyDetails}>
                    Path: {c.path}
                  </Text>
                  <Text style={styles.copyStatus}>
                    Status: {c.dirtyCount > 0 ? `${c.dirtyCount} dirty files` : 'clean'} · {c.behind > 0 ? `${c.behind} behind` : 'up to date'}
                    {c.lastCommit ? ` · ${(c.lastCommit.hash || '').slice(0, 7)}` : ''}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* IDE Bridge & Remote Task Runner (Phase 4) */}
        <View style={[styles.card, styles.ideCard]}>
          <View style={styles.ideHeader}>
            <View>
              <Text style={styles.cardTitle}>IDE Bridge & Tasks</Text>
              <Text style={styles.subtext}>
                {ideStatus?.connected
                  ? `🟢 ${ideStatus.name || 'IDE'} connected`
                  : '⚪ IDE bridge active (direct runner)'}
              </Text>
            </View>
            {onOpenInIde && (
              <TouchableOpacity
                style={[styles.ideButton, openingIde && styles.buttonDisabled]}
                onPress={handleOpenIdePress}
                disabled={openingIde}
              >
                {openingIde ? (
                  <ActivityIndicator color="#58a6ff" size="small" />
                ) : (
                  <Text style={styles.ideButtonText}>Open in IDE</Text>
                )}
              </TouchableOpacity>
            )}
          </View>

          {/* Run Tests Button */}
          {onRunTask && (
            <TouchableOpacity
              style={[styles.runTaskButton, runningTask && styles.buttonDisabled]}
              onPress={handleRunTests}
              disabled={runningTask}
            >
              {runningTask ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <Text style={styles.runTaskButtonText}>▶ Run Tests on Mac</Text>
              )}
            </TouchableOpacity>
          )}

          {taskError && (
            <View style={styles.taskErrorBox}>
              <Text style={styles.taskErrorText}>Error: {taskError}</Text>
            </View>
          )}

          {/* Squeezed Task Output Viewer */}
          {taskResult && (
            <View style={styles.taskResultContainer}>
              <View style={styles.taskResultHeader}>
                <Text style={[styles.taskResultBadge, taskResult.success ? styles.badgeSuccess : styles.badgeFail]}>
                  {taskResult.success ? '✔ PASSED' : '✖ FAILED'} ({taskResult.durationMs}ms)
                </Text>
                <Text style={styles.taskCommandTag}>
                  {taskResult.command}
                </Text>
              </View>
              <View style={styles.squeezedOutputBox}>
                <Text style={styles.squeezedOutputText}>
                  {taskResult.squeezedOutput}
                </Text>
              </View>
            </View>
          )}

          {/* Diagnostics preview */}
          {diagnostics && diagnostics.length > 0 && (
            <View style={styles.diagnosticsContainer}>
              <Text style={styles.sectionTitle}>IDE Diagnostics ({diagnostics.length}):</Text>
              {diagnostics.slice(0, 5).map((d, dIdx) => (
                <Text key={dIdx} style={styles.diagnosticText}>
                  • {d.file}:{d.line} [{d.severity}] {d.message}
                </Text>
              ))}
            </View>
          )}
        </View>

        {/* Agent Session Runner (Phase 3) */}
        {onStartSession && (
          <View style={[styles.card, styles.sessionCard]}>
            <View style={styles.ideHeader}>
              <View>
                <Text style={styles.cardTitle}>Agent Sessions (PTY)</Text>
                <Text style={styles.subtext}>
                  {activeSession ? `🟢 ${activeSession.agent?.toUpperCase() || 'AGENT'} active (${activeSession.id})` : 'Start a managed session on this project'}
                </Text>
              </View>
              {activeSession && onStopSession && (
                <TouchableOpacity
                  style={[styles.stopSessionButton, stoppingSession && styles.buttonDisabled]}
                  onPress={handleStopAgent}
                  disabled={stoppingSession}
                >
                  <Text style={styles.stopSessionButtonText}>⏹ Stop</Text>
                </TouchableOpacity>
              )}
            </View>

            {!activeSession ? (
              <View style={styles.agentButtonsRow}>
                <TouchableOpacity
                  style={[styles.agentLaunchBtn, startingSession === 'claude' && styles.buttonDisabled]}
                  onPress={() => handleStartAgent('claude')}
                  disabled={!!startingSession}
                >
                  {startingSession === 'claude' ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.agentLaunchBtnText}>⚡ Claude</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.agentLaunchBtn, startingSession === 'codex' && styles.buttonDisabled]}
                  onPress={() => handleStartAgent('codex')}
                  disabled={!!startingSession}
                >
                  {startingSession === 'codex' ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.agentLaunchBtnText}>🤖 Codex</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.agentLaunchBtn, startingSession === 'agy' && styles.buttonDisabled]}
                  onPress={() => handleStartAgent('agy')}
                  disabled={!!startingSession}
                >
                  {startingSession === 'agy' ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.agentLaunchBtnText}>🌌 Antigravity</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.activeSessionContainer}>
                <Text style={styles.sessionTerminalHeader}>Live Terminal Stream ({activeSession.command}):</Text>
                <View style={styles.squeezedOutputBox}>
                  <Text style={styles.squeezedOutputText} numberOfLines={20}>
                    {sessionOutput || '[Agent session running, waiting for output...]'}
                  </Text>
                </View>
                <Text style={styles.sessionHelpSubtext}>
                  * Prompts requiring authorization automatically pop up on your phone.
                </Text>
              </View>
            )}
          </View>
        )}

        {/* Truth Engine & Verification (Phase 5) */}
        <View style={[styles.card, styles.verificationCard]}>
          <View style={styles.verificationHeader}>
            <View>
              <Text style={styles.cardTitle}>Truth Engine & Verification</Text>
              <Text style={styles.subtext}>
                Independent verification & agent claim check
              </Text>
            </View>
            <View>
              {verificationResult ? (
                <Text
                  style={[
                    styles.verifBadge,
                    verificationResult.status === 'verified'
                      ? styles.badgeVerified
                      : verificationResult.status === 'mismatch'
                      ? styles.badgeMismatch
                      : styles.badgeFail
                  ]}
                >
                  {verificationResult.status === 'verified'
                    ? '✔ VERIFIED'
                    : verificationResult.status === 'mismatch'
                    ? '⚠️ MISMATCH'
                    : '✖ FAILED'}
                </Text>
              ) : currentTrend?.lastRunSuccess === true ? (
                <Text style={[styles.verifBadge, styles.badgeVerified]}>✔ VERIFIED</Text>
              ) : currentTrend?.lastRunSuccess === false ? (
                <Text style={[styles.verifBadge, styles.badgeFail]}>✖ FAILED</Text>
              ) : (
                <Text style={[styles.verifBadge, styles.badgeUntested]}>⚪ UNTESTED</Text>
              )}
            </View>
          </View>

          {/* Regression Notice Banner */}
          {currentTrend?.regressionNotice && (
            <View style={styles.regressionBanner}>
              <Text style={styles.regressionTitle}>⚠️ Regression Detected</Text>
              <Text style={styles.regressionText}>{currentTrend.regressionNotice}</Text>
            </View>
          )}

          {/* Claim vs Reality Comparison */}
          <View style={styles.comparisonBox}>
            <View style={styles.comparisonRow}>
              <Text style={styles.comparisonLabel}>Agent Claim:</Text>
              <Text style={styles.comparisonValue} numberOfLines={2}>
                {project.sessions && project.sessions[0]?.claimedOutcome
                  ? project.sessions[0].claimedOutcome
                  : 'No claim recorded'}
              </Text>
            </View>
            <View style={styles.comparisonRow}>
              <Text style={styles.comparisonLabel}>Host Reality:</Text>
              <Text style={styles.comparisonValue}>
                {verificationResult
                  ? `${verificationResult.success ? 'Tests Pass' : 'Tests Failed (code ' + verificationResult.exitCode + ')'} · ${verificationResult.durationMs}ms`
                  : currentTrend?.lastGoodRun
                  ? `Last passed at ${currentTrend.lastGoodRun.commitHash ? currentTrend.lastGoodRun.commitHash.substring(0, 7) : 'prior run'}`
                  : 'Not yet verified'}
              </Text>
            </View>
          </View>

          {/* Mismatch & Warning Flags */}
          {verificationResult?.flags && verificationResult.flags.length > 0 && (
            <View style={styles.verifFlagsBox}>
              {verificationResult.flags.map((flag, fIdx) => (
                <View key={fIdx} style={styles.verifFlagItem}>
                  <Text
                    style={[
                      styles.verifFlagCode,
                      flag.level === 'high' ? styles.textAttention : styles.textWatch
                    ]}
                  >
                    [{(flag.level || 'info').toUpperCase()}] {flag.label}
                  </Text>
                  {flag.evidence && (
                    <Text style={styles.verifFlagEvidence}>{flag.evidence}</Text>
                  )}
                </View>
              ))}
            </View>
          )}

          {/* Verification Trigger Button */}
          {onRunVerification && (
            <TouchableOpacity
              style={[styles.verifyButton, runningVerification && styles.buttonDisabled]}
              onPress={() => handleVerify()}
              disabled={runningVerification}
            >
              {runningVerification ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <Text style={styles.verifyButtonText}>▶ Verify Now (Run Safe Tests)</Text>
              )}
            </TouchableOpacity>
          )}

          {verificationError && (
            <View style={styles.taskErrorBox}>
              <Text style={styles.taskErrorText}>Error: {verificationError}</Text>
            </View>
          )}

          {/* Squeezed Verification Output */}
          {verificationResult?.squeezedOutput ? (
            <View style={styles.taskResultContainer}>
              <Text style={styles.taskCommandTag}>$ {verificationResult.command}</Text>
              <View style={styles.squeezedOutputBox}>
                <Text style={styles.squeezedOutputText}>
                  {verificationResult.squeezedOutput}
                </Text>
              </View>
            </View>
          ) : null}

          {/* History Trend List */}
          {historyList && historyList.length > 0 && (
            <View style={styles.historySection}>
              <Text style={styles.historyTitle}>
                Verification History ({historyList.length} run{historyList.length === 1 ? '' : 's'}):
              </Text>
              {historyList.slice(0, 5).map((entry, hIdx) => (
                <View key={hIdx} style={styles.historyItem}>
                  <View style={styles.historyRow}>
                    <Text
                      style={[
                        styles.historyStatus,
                        entry.success ? styles.textOk : styles.textAttention
                      ]}
                    >
                      {entry.success ? '✔ PASS' : '✖ FAIL'}
                    </Text>
                    <Text style={styles.historyHash}>
                      {entry.commitHash ? entry.commitHash.substring(0, 7) : 'HEAD'}
                    </Text>
                    <Text style={styles.historyDuration}>{entry.durationMs}ms</Text>
                    <Text style={styles.historyTime}>
                      {entry.timestamp ? entry.timestamp.substring(11, 16) : ''}
                    </Text>
                  </View>
                  <Text style={styles.historyCommand} numberOfLines={1}>
                    $ {entry.command}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Repository Meta Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Repository</Text>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Path:</Text>
            <Text style={styles.rowValue} numberOfLines={2}>
              {project.path}
            </Text>
          </View>
          {project.remoteUrl && (
            <View style={styles.row}>
              <Text style={styles.rowLabel}>Remote:</Text>
              <Text style={styles.rowValue} numberOfLines={1}>
                {project.remoteUrl}
              </Text>
            </View>
          )}
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Branch:</Text>
            <Text style={styles.rowValue}>
              {project.branch || 'detached HEAD'}
            </Text>
          </View>
        </View>

        {/* Uncommitted Files Card */}
        {project.uncommittedCount > 0 && (
          <View style={styles.card}>
            <Text style={[styles.cardTitle, styles.warningTitle]}>
              Uncommitted Changes ({project.uncommittedCount})
            </Text>
            {project.uncommittedFiles && project.uncommittedFiles.length > 0 ? (
              project.uncommittedFiles.map((file, idx) => (
                <Text key={idx} style={styles.monoItem}>
                  • {file}
                </Text>
              ))
            ) : (
              <Text style={styles.subtext}>Files pending commit</Text>
            )}
          </View>
        )}

        {/* Flags Card */}
        {project.flags && project.flags.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Flags & Insights ({project.flags.length})</Text>
            {project.flags.map((flag, idx) => (
              <View key={idx} style={styles.flagItem}>
                <View style={styles.flagHeader}>
                  <Text style={[styles.flagSeverity, flag.severity === 'high' ? styles.textAttention : styles.textWatch]}>
                    [{(flag.severity || 'warn').toUpperCase()}]
                  </Text>
                  <Text style={styles.flagLabel}>{flag.label}</Text>
                </View>
                {flag.evidence && (
                  <Text style={styles.flagEvidence}>{flag.evidence}</Text>
                )}
              </View>
            ))}
          </View>
        )}

        {/* Safe Commands Allowlist Preview */}
        {project.safeCommands && project.safeCommands.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Safe Verification Commands</Text>
            <Text style={styles.subtext}>Pre-approved verification commands:</Text>
            {project.safeCommands.map((cmd, idx) => (
              <View key={idx} style={styles.commandBlock}>
                <Text style={styles.commandText}>$ {cmd}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Agent Sessions Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>
            Agent Sessions ({project.sessions ? project.sessions.length : 0})
          </Text>
          {project.sessions && project.sessions.length > 0 ? (
            project.sessions.map((session, idx) => (
              <View key={idx} style={styles.sessionItem}>
                <View style={styles.sessionHeader}>
                  <Text style={styles.sessionAgent}>
                    🤖 {(session.agent || 'agent').toUpperCase()}
                    {session.account ? ` (${session.account})` : ''}
                  </Text>
                  <Text style={styles.sessionTime}>
                    {session.startTime ? session.startTime.substring(0, 16).replace('T', ' ') : ''}
                  </Text>
                </View>

                {session.claimedOutcome && (
                  <View style={styles.outcomeBox}>
                    <Text style={styles.outcomeLabel}>Claimed Outcome:</Text>
                    <Text style={styles.outcomeText}>{session.claimedOutcome}</Text>
                  </View>
                )}

                {session.commandsRun && session.commandsRun.length > 0 && (
                  <View style={styles.sessionSection}>
                    <Text style={styles.sectionLabel}>Commands ({session.commandsRun.length}):</Text>
                    {session.commandsRun.map((cmd, cIdx) => (
                      <Text key={cIdx} style={styles.commandText} numberOfLines={1}>
                        $ {cmd}
                      </Text>
                    ))}
                  </View>
                )}

                {session.filesTouched && session.filesTouched.length > 0 && (
                  <View style={styles.sessionSection}>
                    <Text style={styles.sectionLabel}>Files Touched ({session.filesTouched.length}):</Text>
                    <Text style={styles.monoSubtext} numberOfLines={2}>
                      {session.filesTouched.join(', ')}
                    </Text>
                  </View>
                )}
              </View>
            ))
          ) : (
            <Text style={styles.subtext}>No recent agent sessions recorded for this project.</Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0d1117'
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#161b22',
    borderBottomColor: '#30363d',
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingTop: Platform.OS === 'ios' ? 48 : (Platform.OS === 'android' ? 36 : 14)
  },
  backButton: {
    paddingRight: 12
  },
  backButtonText: {
    color: '#58a6ff',
    fontSize: 15,
    fontWeight: '600'
  },
  navTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: '#f0f6fc',
    textAlign: 'center'
  },
  navRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  navScreenButton: {
    backgroundColor: '#21262d',
    borderColor: '#8957e5',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4
  },
  navScreenButtonText: {
    color: '#d2a8ff',
    fontSize: 11,
    fontWeight: '600'
  },
  healthTag: {
    paddingHorizontal: 6,
    paddingVertical: 2
  },
  healthTagText: {
    fontSize: 11,
    fontWeight: '700'
  },
  textAttention: {
    color: '#ff7b72'
  },
  textWatch: {
    color: '#e3b341'
  },
  textOk: {
    color: '#56d364'
  },
  scrollContent: {
    padding: 16
  },
  card: {
    backgroundColor: '#161b22',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    marginBottom: 14
  },
  fleetCard: {
    borderColor: '#388bfd'
  },
  ideCard: {
    borderColor: '#238636'
  },
  verificationCard: {
    borderColor: '#8957e5'
  },
  verificationHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  verifBadge: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4
  },
  badgeVerified: {
    backgroundColor: '#102a1b',
    color: '#56d364'
  },
  badgeMismatch: {
    backgroundColor: '#3d1214',
    color: '#ff7b72'
  },
  badgeUntested: {
    backgroundColor: '#21262d',
    color: '#8b949e'
  },
  regressionBanner: {
    backgroundColor: '#3d1214',
    borderColor: '#f85149',
    borderWidth: 1,
    borderRadius: 6,
    padding: 8,
    marginBottom: 10
  },
  regressionTitle: {
    color: '#ff7b72',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 2
  },
  regressionText: {
    color: '#f0f6fc',
    fontSize: 11
  },
  comparisonBox: {
    backgroundColor: '#0d1117',
    borderColor: '#21262d',
    borderWidth: 1,
    borderRadius: 6,
    padding: 10,
    marginBottom: 8
  },
  comparisonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4
  },
  comparisonLabel: {
    color: '#8b949e',
    fontSize: 12,
    fontWeight: '600'
  },
  comparisonValue: {
    color: '#c9d1d9',
    fontSize: 12,
    flex: 1,
    textAlign: 'right',
    marginLeft: 8
  },
  verifFlagsBox: {
    backgroundColor: '#1e1a14',
    borderColor: '#d29922',
    borderWidth: 1,
    borderRadius: 6,
    padding: 8,
    marginBottom: 8
  },
  verifFlagItem: {
    marginBottom: 4
  },
  verifFlagCode: {
    fontSize: 11,
    fontWeight: '700'
  },
  verifFlagEvidence: {
    color: '#8b949e',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 1
  },
  verifyButton: {
    backgroundColor: '#6e40c9',
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
    marginVertical: 6
  },
  verifyButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700'
  },
  historySection: {
    marginTop: 12,
    borderTopColor: '#21262d',
    borderTopWidth: 1,
    paddingTop: 8
  },
  historyTitle: {
    color: '#8b949e',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6
  },
  historyItem: {
    backgroundColor: '#0d1117',
    borderRadius: 4,
    padding: 6,
    marginBottom: 6
  },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2
  },
  historyStatus: {
    fontSize: 11,
    fontWeight: '700'
  },
  historyHash: {
    color: '#58a6ff',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace'
  },
  historyDuration: {
    color: '#8b949e',
    fontSize: 11
  },
  historyTime: {
    color: '#8b949e',
    fontSize: 11
  },
  historyCommand: {
    color: '#8b949e',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace'
  },
  ideHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  ideButton: {
    backgroundColor: '#21262d',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5
  },
  ideButtonText: {
    color: '#58a6ff',
    fontSize: 12,
    fontWeight: '600'
  },
  runTaskButton: {
    backgroundColor: '#238636',
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
    marginVertical: 8
  },
  runTaskButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700'
  },
  buttonDisabled: {
    opacity: 0.6
  },
  taskErrorBox: {
    backgroundColor: '#3d1214',
    borderColor: '#f85149',
    borderWidth: 1,
    borderRadius: 4,
    padding: 8,
    marginTop: 6
  },
  taskErrorText: {
    color: '#ff7b72',
    fontSize: 12
  },
  taskResultContainer: {
    marginTop: 10
  },
  taskResultHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6
  },
  taskResultBadge: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4
  },
  badgeSuccess: {
    backgroundColor: '#102a1b',
    color: '#56d364'
  },
  badgeFail: {
    backgroundColor: '#3d1214',
    color: '#ff7b72'
  },
  taskCommandTag: {
    color: '#8b949e',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace'
  },
  squeezedOutputBox: {
    backgroundColor: '#0d1117',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    padding: 10
  },
  squeezedOutputText: {
    color: '#c9d1d9',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontSize: 11,
    lineHeight: 16
  },
  diagnosticsContainer: {
    marginTop: 10,
    borderTopColor: '#21262d',
    borderTopWidth: 1,
    paddingTop: 8
  },
  diagnosticText: {
    color: '#e3b341',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 2
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#c9d1d9',
    marginBottom: 4
  },
  latestBanner: {
    backgroundColor: '#102a1b',
    borderColor: '#3fb950',
    borderWidth: 1,
    borderRadius: 6,
    padding: 8,
    marginBottom: 10
  },
  latestText: {
    color: '#56d364',
    fontSize: 12
  },
  boldText: {
    fontWeight: '700'
  },
  divergenceBox: {
    backgroundColor: '#3d1214',
    borderColor: '#f85149',
    borderWidth: 1,
    borderRadius: 6,
    padding: 10,
    marginBottom: 10
  },
  divergenceItem: {
    marginBottom: 4
  },
  divergenceLabel: {
    color: '#ff7b72',
    fontSize: 12,
    fontWeight: '600'
  },
  divergenceEvidence: {
    color: '#8b949e',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 2
  },
  copiesList: {
    gap: 8
  },
  copyCard: {
    backgroundColor: '#0d1117',
    borderColor: '#21262d',
    borderWidth: 1,
    borderRadius: 6,
    padding: 10
  },
  copyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4
  },
  copyMachineName: {
    color: '#58a6ff',
    fontWeight: '700',
    fontSize: 13
  },
  copyBranch: {
    color: '#8b949e',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontSize: 12
  },
  copyDetails: {
    color: '#8b949e',
    fontSize: 11,
    marginBottom: 2
  },
  copyStatus: {
    color: '#c9d1d9',
    fontSize: 11
  },
  warningTitle: {
    color: '#e3b341'
  },
  row: {
    flexDirection: 'row',
    marginBottom: 6
  },
  rowLabel: {
    width: 65,
    fontSize: 12,
    color: '#8b949e',
    fontWeight: '600'
  },
  rowValue: {
    flex: 1,
    fontSize: 12,
    color: '#f0f6fc',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace'
  },
  monoItem: {
    fontSize: 12,
    color: '#e3b341',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginBottom: 4
  },
  subtext: {
    fontSize: 12,
    color: '#8b949e'
  },
  sectionTitle: {
    fontSize: 12,
    color: '#8b949e',
    fontWeight: '600',
    marginBottom: 4
  },
  flagItem: {
    backgroundColor: '#0d1117',
    borderColor: '#21262d',
    borderWidth: 1,
    borderRadius: 6,
    padding: 10,
    marginBottom: 8
  },
  flagHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4
  },
  flagSeverity: {
    fontSize: 11,
    fontWeight: '700',
    marginRight: 6
  },
  flagLabel: {
    fontSize: 13,
    color: '#f0f6fc',
    fontWeight: '600'
  },
  flagEvidence: {
    fontSize: 11,
    color: '#8b949e',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 4
  },
  commandBlock: {
    backgroundColor: '#0d1117',
    borderColor: '#21262d',
    borderWidth: 1,
    borderRadius: 4,
    padding: 8,
    marginTop: 6
  },
  commandText: {
    color: '#58a6ff',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontSize: 12
  },
  sessionItem: {
    backgroundColor: '#0d1117',
    borderColor: '#21262d',
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
    marginBottom: 10
  },
  sessionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6
  },
  sessionAgent: {
    fontSize: 13,
    fontWeight: '700',
    color: '#58a6ff'
  },
  sessionTime: {
    fontSize: 11,
    color: '#8b949e'
  },
  outcomeBox: {
    backgroundColor: '#161b22',
    borderRadius: 4,
    padding: 8,
    marginBottom: 8
  },
  outcomeLabel: {
    fontSize: 10,
    color: '#8b949e',
    fontWeight: '700',
    textTransform: 'uppercase'
  },
  outcomeText: {
    fontSize: 12,
    color: '#56d364',
    marginTop: 2
  },
  sessionSection: {
    marginTop: 6
  },
  sectionLabel: {
    fontSize: 11,
    color: '#8b949e',
    fontWeight: '600',
    marginBottom: 2
  },
  monoSubtext: {
    fontSize: 11,
    color: '#c9d1d9',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace'
  },
  sessionCard: {
    borderColor: '#388bfd33'
  },
  stopSessionButton: {
    backgroundColor: '#da3633',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6
  },
  stopSessionButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700'
  },
  agentButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6
  },
  agentLaunchBtn: {
    flex: 1,
    backgroundColor: '#21262d',
    borderColor: '#30363d',
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  agentLaunchBtnText: {
    color: '#c9d1d9',
    fontSize: 12,
    fontWeight: '600'
  },
  activeSessionContainer: {
    marginTop: 6
  },
  sessionTerminalHeader: {
    color: '#8b949e',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 4
  },
  sessionHelpSubtext: {
    color: '#8b949e',
    fontSize: 11,
    marginTop: 6,
    fontStyle: 'italic'
  }
});
