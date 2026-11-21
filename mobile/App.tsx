// mobile/App.tsx: Root Expo application component for Project Cockpit.

import React, { useState, useEffect, useCallback } from 'react';
import { StyleSheet, View, StatusBar, Linking, Alert } from 'react-native';
import { PairingScreen } from './src/screens/PairingScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { ProjectDetailScreen } from './src/screens/ProjectDetailScreen';
import { ApprovalsScreen } from './src/screens/ApprovalsScreen';
import { AuditLogScreen } from './src/screens/AuditLogScreen';
import {
  loadPairedMachines,
  getActiveMachineId,
  setActiveMachineId
} from './src/services/storage';
import {
  fetchMachineInfo,
  fetchProjects,
  fetchProjectDetail,
  fetchApprovals,
  decideApproval,
  fetchIdeStatus,
  fetchDiagnostics,
  openInIde,
  runProjectTask,
  runVerification,
  fetchVerificationHistory,
  fetchScreenStatus,
  fetchAuditLog,
  triggerRescan,
  startAgentSession,
  stopAgentSession,
  fetchSessionOutput
} from './src/services/api';
import { aggregateFleetProjects } from './src/services/aggregator';
import type {
  PairedMachine,
  MachineInfo,
  ProjectSummary,
  ProjectDetail,
  AggregatedProject,
  ApprovalRequest,
  IdeStatus,
  DiagnosticItem,
  VerificationHistoryEntry,
  VerificationTrend,
  AuditLogEntry
} from './src/types';

export default function App() {
  const [machines, setMachines] = useState<PairedMachine[]>([]);
  const [activeMachine, setActiveMachine] = useState<PairedMachine | null>(null);
  const [viewMode, setViewMode] = useState<'machine' | 'fleet'>('machine');
  const [currentScreen, setCurrentScreen] = useState<'pairing' | 'dashboard' | 'detail' | 'approvals' | 'audit'>('pairing');
  const [machineInfo, setMachineInfo] = useState<MachineInfo | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [aggregatedProjects, setAggregatedProjects] = useState<AggregatedProject[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [ideStatus, setIdeStatus] = useState<IdeStatus | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticItem[]>([]);
  const [verificationHistory, setVerificationHistory] = useState<VerificationHistoryEntry[]>([]);
  const [verificationTrend, setVerificationTrend] = useState<VerificationTrend | null>(null);
  const [selectedProject, setSelectedProject] = useState<ProjectDetail | null>(null);
  const [selectedAggregated, setSelectedAggregated] = useState<AggregatedProject | null>(null);
  const [loading, setLoading] = useState(false);

  // Initialize and load saved machines
  useEffect(() => {
    (async () => {
      const saved = await loadPairedMachines();
      setMachines(saved);
      if (saved.length > 0) {
        const activeId = getActiveMachineId() || saved[0].id;
        const current = saved.find((m) => m.id === activeId) || saved[0];
        setActiveMachine(current);
        setViewMode(saved.length > 1 ? 'fleet' : 'machine');
        setCurrentScreen('dashboard');
      } else {
        setCurrentScreen('pairing');
      }
    })();
  }, []);

  // Fetch machine status, projects, and pending agent approvals across fleet
  const refreshMachineData = useCallback(async () => {
    if (machines.length === 0) return;
    setLoading(true);
    try {
      // 1. Fetch active machine data if selected
      if (activeMachine) {
        const [info, projList] = await Promise.all([
          fetchMachineInfo(activeMachine).catch(() => null),
          fetchProjects(activeMachine).catch(() => [])
        ]);
        if (info) setMachineInfo(info);
        if (projList) setProjects(projList);
      }

      // 2. Fetch fleet data and approvals across all paired machines
      const fleetPromises = machines.map(async (m) => {
        try {
          const [projs, apprs] = await Promise.all([
            fetchProjects(m).catch(() => []),
            fetchApprovals(m).catch(() => [])
          ]);
          return { machine: m, projects: projs, approvals: apprs };
        } catch {
          return { machine: m, projects: [], approvals: [] };
        }
      });

      const fleetResults = await Promise.all(fleetPromises);
      const agg = aggregateFleetProjects(fleetResults);
      setAggregatedProjects(agg);

      // Collect all pending approvals across the fleet
      const allApprovals = fleetResults.flatMap((r) => r.approvals || []);
      setApprovals(allApprovals);
    } catch {
      // network/auth error handled gracefully
    } finally {
      setLoading(false);
    }
  }, [activeMachine, machines]);

  useEffect(() => {
    if (machines.length > 0) {
      refreshMachineData();
      // Regular poll for approvals every 5s
      const timer = setInterval(refreshMachineData, 5000);
      return () => clearInterval(timer);
    }
  }, [activeMachine, machines.length, refreshMachineData]);

  // Handle successful machine pairing
  const handleMachinePaired = (machine: PairedMachine) => {
    setMachines((prev) => {
      const updated = [...prev.filter((m) => m.id !== machine.id), machine];
      return updated;
    });
    setActiveMachine(machine);
    setActiveMachineId(machine.id);
    setCurrentScreen('dashboard');
  };

  const handleSelectMachine = (machineId: string) => {
    const found = machines.find((m) => m.id === machineId);
    if (found) {
      setActiveMachine(found);
      setActiveMachineId(found.id);
      setViewMode('machine');
    }
  };

  // Open single-machine project detail
  const handleSelectProject = async (projectId: string) => {
    if (!activeMachine) return;
    try {
      const [detail, ide, diags, verif] = await Promise.all([
        fetchProjectDetail(activeMachine, projectId),
        fetchIdeStatus(activeMachine).catch(() => null),
        fetchDiagnostics(activeMachine).catch(() => []),
        fetchVerificationHistory(activeMachine, projectId).catch(() => null)
      ]);
      setSelectedProject(detail);
      if (ide) setIdeStatus(ide);
      if (diags) setDiagnostics(diags);
      if (verif) {
        setVerificationHistory(verif.history || []);
        setVerificationTrend(verif.trend || null);
      } else {
        setVerificationHistory([]);
        setVerificationTrend(null);
      }
      const agg = aggregatedProjects.find((a) => a.copies.some((c) => c.projectId === projectId));
      setSelectedAggregated(agg || null);
      setCurrentScreen('detail');
    } catch {
      const summary = projects.find((p) => p.id === projectId);
      if (summary) {
        setSelectedProject({
          ...summary,
          sessions: []
        });
        setVerificationHistory([]);
        setVerificationTrend(null);
        setCurrentScreen('detail');
      }
    }
  };

  // Open aggregated fleet project detail
  const handleSelectAggregatedProject = async (aggProject: AggregatedProject) => {
    setSelectedAggregated(aggProject);
    const primaryCopy = aggProject.copies[0];
    if (primaryCopy) {
      const targetMachine = machines.find((m) => m.id === primaryCopy.machineId) || activeMachine;
      if (targetMachine) {
        try {
          const detail = await fetchProjectDetail(targetMachine, primaryCopy.projectId);
          setSelectedProject(detail);
          setCurrentScreen('detail');
          return;
        } catch {}
      }
    }

    setSelectedProject({
      id: aggProject.identityKey,
      name: aggProject.name,
      path: aggProject.copies[0]?.path || '',
      remoteUrl: aggProject.remote || undefined,
      health: aggProject.health,
      branch: aggProject.copies[0]?.branch || undefined,
      uncommittedCount: aggProject.copies.reduce((sum, c) => sum + c.dirtyCount, 0),
      flagsCount: aggProject.divergenceFlags.length,
      sessionsCount: 0,
      sessions: []
    });
    setCurrentScreen('detail');
  };

  // Decide on pending agent approval
  const handleDecideApproval = async (approval: ApprovalRequest, decision: 'approve' | 'reject') => {
    const targetMachine = machines.find((m) => m.id === approval.machineId) || activeMachine;
    if (!targetMachine) return;
    await decideApproval(targetMachine, approval.id, decision);
    // Remove decided approval from state immediately
    setApprovals((prev) => prev.filter((a) => a.id !== approval.id));
    if (approvals.length <= 1) {
      setCurrentScreen('dashboard');
    }
  };

  // Open remote screen (RustDesk integration)
  const handleOpenScreen = async (machine?: PairedMachine | null) => {
    const targetMachine = machine || activeMachine;
    if (!targetMachine) return;
    try {
      const status = await fetchScreenStatus(targetMachine);
      const rustdeskId = status?.rustdeskId || '422969557';
      const lanAddr = `${status?.directIp || targetMachine.host}:${status?.directPort || 21118}`;
      const targetUri = status?.screenUri || `rustdesk://${rustdeskId}`;

      Alert.alert(
        'Remote Screen Access',
        `Machine: ${targetMachine.name}\nRustDesk ID: ${rustdeskId}\nLAN Direct: ${lanAddr}\n\nTap Connect to open your Mac desktop in RustDesk. (Permanent password configured on Mac).`,
        [
          { text: 'Close', style: 'cancel' },
          {
            text: 'Get RustDesk',
            onPress: () => {
              Linking.openURL(status?.marketUri || 'market://details?id=com.carriez.flutter_hbb').catch(() => {
                Linking.openURL('https://rustdesk.com/download');
              });
            }
          },
          {
            text: 'Connect',
            onPress: async () => {
              try {
                await Linking.openURL(targetUri);
              } catch {
                Linking.openURL(status?.marketUri || 'https://rustdesk.com/download').catch(() => {});
              }
            }
          }
        ]
      );
    } catch (err: any) {
      Alert.alert('Remote Screen', err?.message || 'Could not connect to machine screen');
    }
  };

  // Open audit trail
  const handleOpenAudit = async () => {
    if (!activeMachine) return;
    setCurrentScreen('audit');
    setLoading(true);
    try {
      const logs = await fetchAuditLog(activeMachine, 100);
      setAuditEntries(logs);
    } catch (err: any) {
      Alert.alert('Audit Log', err?.message || 'Could not load audit log');
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshAudit = async () => {
    if (!activeMachine) return;
    try {
      const logs = await fetchAuditLog(activeMachine, 100);
      setAuditEntries(logs);
    } catch {}
  };

  // Trigger project rescan on host
  const handleTriggerRescan = async () => {
    if (!activeMachine) return;
    try {
      setLoading(true);
      await triggerRescan(activeMachine);
      await refreshMachineData();
      Alert.alert('Rescan Complete', `Refreshed project status and git branches on ${activeMachine.name}.`);
    } catch (err: any) {
      Alert.alert('Rescan Failed', err?.message || 'Could not complete rescan');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      {currentScreen === 'pairing' && (
        <PairingScreen
          onPaired={handleMachinePaired}
          onCancel={machines.length > 0 ? () => setCurrentScreen('dashboard') : undefined}
          hasExistingMachines={machines.length > 0}
        />
      )}

      {currentScreen === 'dashboard' && (
        <DashboardScreen
          machines={machines}
          activeMachine={activeMachine}
          machineInfo={machineInfo}
          projects={projects}
          aggregatedProjects={aggregatedProjects}
          pendingApprovalsCount={approvals.length}
          onOpenApprovals={() => setCurrentScreen('approvals')}
          viewMode={viewMode}
          onToggleViewMode={setViewMode}
          onSelectMachine={handleSelectMachine}
          loading={loading}
          onRefresh={refreshMachineData}
          onSelectProject={handleSelectProject}
          onSelectAggregatedProject={handleSelectAggregatedProject}
          onAddMachine={() => setCurrentScreen('pairing')}
          onOpenScreen={handleOpenScreen}
          onOpenAudit={handleOpenAudit}
          onRescan={handleTriggerRescan}
        />
      )}

      {currentScreen === 'detail' && selectedProject && (
        <ProjectDetailScreen
          project={selectedProject}
          copies={selectedAggregated?.copies}
          divergenceFlags={selectedAggregated?.divergenceFlags}
          latestMachine={selectedAggregated?.latestMachine}
          ideStatus={ideStatus}
          diagnostics={diagnostics}
          verificationHistory={verificationHistory}
          verificationTrend={verificationTrend}
          onRunTask={activeMachine ? (task) => runProjectTask(activeMachine, selectedProject.id, task) : undefined}
          onRunVerification={activeMachine ? (cmdId) => runVerification(activeMachine, selectedProject.id, cmdId) : undefined}
          onOpenInIde={activeMachine ? async (file) => {
            try {
              await openInIde(activeMachine, selectedProject.id, file || '');
              Alert.alert('IDE Bridge', `Opened "${selectedProject.name}" in host editor (VS Code / Antigravity IDE) on your Mac.`);
            } catch (err: any) {
              Alert.alert('IDE Bridge', err?.message || 'Failed to open project in IDE');
            }
          } : undefined}
          onStartSession={activeMachine ? (agent, cmd) => startAgentSession(activeMachine, { projectId: selectedProject.id, agent, command: cmd }) : undefined}
          onStopSession={activeMachine ? (sId) => stopAgentSession(activeMachine, sId) : undefined}
          onFetchSessionOutput={activeMachine ? (sId) => fetchSessionOutput(activeMachine, sId) : undefined}
          onOpenScreen={activeMachine ? () => handleOpenScreen(activeMachine) : undefined}
          onBack={() => setCurrentScreen('dashboard')}
        />
      )}

      {currentScreen === 'approvals' && (
        <ApprovalsScreen
          approvals={approvals}
          onDecide={handleDecideApproval}
          onBack={() => setCurrentScreen('dashboard')}
        />
      )}

      {currentScreen === 'audit' && (
        <AuditLogScreen
          entries={auditEntries}
          loading={loading}
          onRefresh={handleRefreshAudit}
          onBack={() => setCurrentScreen('dashboard')}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0d1117'
  }
});
