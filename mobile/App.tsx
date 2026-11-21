// mobile/App.tsx: Root Expo application component for Project Cockpit.

import React, { useState, useEffect, useCallback } from 'react';
import { StyleSheet, View, StatusBar } from 'react-native';
import { PairingScreen } from './src/screens/PairingScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { ProjectDetailScreen } from './src/screens/ProjectDetailScreen';
import {
  loadPairedMachines,
  getActiveMachineId,
  setActiveMachineId
} from './src/services/storage';
import { fetchMachineInfo, fetchProjects, fetchProjectDetail } from './src/services/api';
import type { PairedMachine, MachineInfo, ProjectSummary, ProjectDetail } from './src/types';

export default function App() {
  const [machines, setMachines] = useState<PairedMachine[]>([]);
  const [activeMachine, setActiveMachine] = useState<PairedMachine | null>(null);
  const [currentScreen, setCurrentScreen] = useState<'pairing' | 'dashboard' | 'detail'>('pairing');
  const [machineInfo, setMachineInfo] = useState<MachineInfo | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProject, setSelectedProject] = useState<ProjectDetail | null>(null);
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
        setCurrentScreen('dashboard');
      } else {
        setCurrentScreen('pairing');
      }
    })();
  }, []);

  // Fetch machine status and projects whenever active machine changes
  const refreshMachineData = useCallback(async () => {
    if (!activeMachine) return;
    setLoading(true);
    try {
      const [info, projList] = await Promise.all([
        fetchMachineInfo(activeMachine).catch(() => null),
        fetchProjects(activeMachine).catch(() => [])
      ]);
      if (info) setMachineInfo(info);
      if (projList) setProjects(projList);
    } catch {
      // network/auth error handled gracefully
    } finally {
      setLoading(false);
    }
  }, [activeMachine]);

  useEffect(() => {
    if (activeMachine) {
      refreshMachineData();
    }
  }, [activeMachine, refreshMachineData]);

  // Handle successful machine pairing
  const handleMachinePaired = (machine: PairedMachine) => {
    setMachines((prev) => [...prev.filter((m) => m.id !== machine.id), machine]);
    setActiveMachine(machine);
    setActiveMachineId(machine.id);
    setCurrentScreen('dashboard');
  };

  // Open project detail
  const handleSelectProject = async (projectId: string) => {
    if (!activeMachine) return;
    try {
      const detail = await fetchProjectDetail(activeMachine, projectId);
      setSelectedProject(detail);
      setCurrentScreen('detail');
    } catch {
      // fallback to summary if detail fetch fails
      const summary = projects.find((p) => p.id === projectId);
      if (summary) {
        setSelectedProject({
          ...summary,
          sessions: []
        });
        setCurrentScreen('detail');
      }
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0d1117" />

      {currentScreen === 'pairing' && (
        <PairingScreen
          onPaired={handleMachinePaired}
          onCancel={machines.length > 0 ? () => setCurrentScreen('dashboard') : undefined}
          hasExistingMachines={machines.length > 0}
        />
      )}

      {currentScreen === 'dashboard' && activeMachine && (
        <DashboardScreen
          machine={activeMachine}
          machineInfo={machineInfo}
          projects={projects}
          loading={loading}
          onRefresh={refreshMachineData}
          onSelectProject={handleSelectProject}
          onAddMachine={() => setCurrentScreen('pairing')}
        />
      )}

      {currentScreen === 'detail' && selectedProject && (
        <ProjectDetailScreen
          project={selectedProject}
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
