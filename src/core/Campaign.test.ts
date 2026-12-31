import { describe, expect, it } from 'vitest';
import {
  canTriggerVictory,
  computeVentPressure,
  createInitialCampaignState,
  getCurrentChapter,
  getEndingSummary,
  getShortObjective,
  isPressureSafe,
  isWestHazardCleared,
  sanitizeCampaignState,
} from './Campaign';

describe('Campaign 8-chapter state machine', () => {
  it('blocks early victory until all mandatory milestones and evac door are met', () => {
    const s = createInitialCampaignState(1);
    expect(canTriggerVictory(s)).toBe(false);
    s.powerOn = true;
    s.loadingDoorOpened = true;
    // Eksik görevler (depo yük, laboratuvar basınç, asansör, veri merkezi seçimi) varken zafer tetiklenmez
    expect(canTriggerVictory(s)).toBe(false);

    s.freightRerouted = true;
    s.pressureStabilized = true;
    s.elevatorCalled = true;
    expect(canTriggerVictory(s)).toBe(false); // veri merkezi kararı eksik

    s.dataChoice = 'broadcast';
    expect(canTriggerVictory(s)).toBe(true);
  });

  it('solves ventilation pressure reversibly and supports both west maintenance routes', () => {
    const s = createInitialCampaignState(0);
    expect(computeVentPressure(s)).toBe(20);
    expect(isPressureSafe(s)).toBe(false);
    // Vana A'yı 2'ye çıkar -> 40 + 40 - 20 = 60 kPa
    s.valveA = 2;
    expect(computeVentPressure(s)).toBe(60);
    expect(isPressureSafe(s)).toBe(true);
    // Yanlış çevirip geri alma
    s.valveA = 3;
    expect(isPressureSafe(s)).toBe(false);
    s.valveA = 2;
    expect(isPressureSafe(s)).toBe(true);

    // Batı bakım: su tahliyesi VEYA elektrik kesme yeterli
    expect(isWestHazardCleared(s)).toBe(false);
    s.westPowerCut = true;
    expect(isWestHazardCleared(s)).toBe(true);
  });

  it('advances chapter numbers and keeps short Turkish objectives', () => {
    const s = createInitialCampaignState(2);
    expect(getCurrentChapter(s)).toBe(1);
    s.terminalUsed = true;
    expect(getCurrentChapter(s)).toBe(2);
    s.powerOn = true;
    expect(getCurrentChapter(s)).toBe(3);
    s.freightRerouted = true;
    expect(getCurrentChapter(s)).toBe(4);
    s.pressureStabilized = true;
    s.elevatorCalled = true;
    expect(getCurrentChapter(s)).toBe(5);
    s.waterDrained = true;
    expect(getCurrentChapter(s)).toBe(6);
    s.dataChoice = 'shutdown';
    s.breachActive = true;
    expect(getCurrentChapter(s)).toBe(7);
    s.breachCleared = true;
    expect(getCurrentChapter(s)).toBe(8);
    expect(getShortObjective(s).length).toBeGreaterThan(8);
    expect(getEndingSummary(s)).toContain('yerel olarak kapatıldı');
  });

  it('migrates legacy v1 checkpoint world flags cleanly', () => {
    const migrated = sanitizeCampaignState(undefined, {
      terminalUsed: true,
      powerOn: true,
      elevatorCalled: true,
      logRead: true,
      shortcutOpened: true,
    });
    expect(migrated.powerOn).toBe(true);
    expect(migrated.circuitMode).toBe('both');
    expect(migrated.freightRerouted).toBe(true);
    expect(migrated.pressureStabilized).toBe(true);
    expect(migrated.shortcutOpened).toBe(true);
  });

  it('tracks generator progress even when security terminal was skipped', () => {
    const s = createInitialCampaignState(0);
    s.terminalUsed = false;
    s.fusePicked = true;
    expect(getCurrentChapter(s)).toBe(2);
    expect(getShortObjective(s)).toContain('sigortayı');
    s.powerOn = true;
    expect(getCurrentChapter(s)).toBe(3);
    expect(getShortObjective(s)).toContain('Depoda');
  });
});
