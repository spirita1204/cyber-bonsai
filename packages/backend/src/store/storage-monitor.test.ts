/**
 * Tests for StorageMonitor
 * Requirements: 8.5, 8.6, 8.7
 */

import { StorageMonitor } from './storage-monitor';

describe('StorageMonitor', () => {
  it('starts not paused', () => {
    const monitor = new StorageMonitor();
    expect(monitor.isPaused()).toBe(false);
  });

  it('>90% sets isPaused = true', () => {
    const monitor = new StorageMonitor();
    monitor.checkStorageUsage(91);
    expect(monitor.isPaused()).toBe(true);
  });

  it('exactly 90% does NOT set isPaused', () => {
    const monitor = new StorageMonitor();
    monitor.checkStorageUsage(90);
    expect(monitor.isPaused()).toBe(false);
  });

  it('<70% after pause restores isPaused = false and calls admin alert', () => {
    const alerts: string[] = [];
    const monitor = new StorageMonitor((msg) => alerts.push(msg));

    monitor.checkStorageUsage(95); // triggers pause
    expect(monitor.isPaused()).toBe(true);

    monitor.checkStorageUsage(65); // recovery
    expect(monitor.isPaused()).toBe(false);
    expect(alerts.some((a) => a.includes('recovered'))).toBe(true);
  });

  it('exactly 70% does NOT trigger recovery', () => {
    const monitor = new StorageMonitor();
    monitor.checkStorageUsage(95);
    monitor.checkStorageUsage(70); // boundary — does not recover
    expect(monitor.isPaused()).toBe(true);
  });

  it('80-90% calls admin alert but does not pause', () => {
    const alerts: string[] = [];
    const monitor = new StorageMonitor((msg) => alerts.push(msg));

    monitor.checkStorageUsage(85);
    expect(monitor.isPaused()).toBe(false);
    expect(alerts.some((a) => a.includes('warning'))).toBe(true);
  });

  it('updates usagePercent correctly', () => {
    const monitor = new StorageMonitor();
    monitor.checkStorageUsage(55);
    expect(monitor.getUsagePercent()).toBe(55);
  });
});
