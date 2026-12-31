import { describe, expect, it } from 'vitest';
import { PlaytestTracker, PLAYTEST_SESSION_KEY, isPlaytestSearch } from './Playtest';
import { CHECKPOINT_KEY, PLAYTEST_CHECKPOINT_KEY, loadCheckpoint, saveCheckpoint, CheckpointSave } from './Save';

function makeMemStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
    raw: m,
  };
}

describe('PlaytestTracker & Save isolation', () => {
  it('activates only on ?playtest=1', () => {
    expect(isPlaytestSearch('')).toBe(false);
    expect(isPlaytestSearch('?arena=1')).toBe(false);
    expect(isPlaytestSearch('?playtest=0')).toBe(false);
    expect(isPlaytestSearch('?playtest=1')).toBe(true);
    expect(isPlaytestSearch('?foo=bar&playtest=1')).toBe(true);
  });

  it('keeps normal checkpoint isolated from playtest checkpoint', () => {
    const st = makeMemStorage();
    const normalCp: CheckpointSave = {
      version: 1,
      checkpointId: 'warehouse_entry',
      savedAt: 1000,
      elapsed: 120,
      kills: 3,
      objective: 'Normal kayıt',
      player: { x: 1, z: -7, yaw: 0, hp: 90, armor: 10, stamina: 80, flashlightOn: true },
      weapons: { activeIndex: 0, slots: [{ unlocked: true, mag: 12, reserve: 24 }] },
      world: {
        terminalUsed: true, powerOn: true, logRead: false, elevatorCalled: false,
        shortcutOpened: false, loadingDoorOpened: false, quietDoorOpened: false, usedInteractables: [],
      },
      enemies: [],
    };
    const ptCp: CheckpointSave = { ...normalCp, checkpointId: 'research_exit', objective: 'Playtest kaydı', elapsed: 450 };

    saveCheckpoint(normalCp, st, CHECKPOINT_KEY);
    saveCheckpoint(ptCp, st, PLAYTEST_CHECKPOINT_KEY);

    expect(loadCheckpoint(st, CHECKPOINT_KEY)?.objective).toBe('Normal kayıt');
    expect(loadCheckpoint(st, PLAYTEST_CHECKPOINT_KEY)?.objective).toBe('Playtest kaydı');
  });

  it('separates active, terminal, and paused timers and excludes hidden tab time', () => {
    const st = makeMemStorage();
    const tr = new PlaytestTracker(st);
    tr.startNewSession('medium');

    tr.tick(0.1, 'playing', false);
    tr.tick(0.2, 'terminal', false);
    tr.tick(0.15, 'paused', false);
    tr.tick(0.25, 'playing', true); // hidden tab must not count!

    const s = tr.activeSession!;
    expect(s.activePlaySec).toBeCloseTo(0.1, 3);
    expect(s.terminalReadSec).toBeCloseTo(0.2, 3);
    expect(s.pausedSec).toBeCloseTo(0.15, 3);
    expect(s.chapters[1].activeSec).toBeCloseTo(0.1, 3);
  });

  it('resumes same session across reload/continue without double-counting chapters or durations', () => {
    const st = makeMemStorage();
    const tr1 = new PlaytestTracker(st);
    const s1 = tr1.startNewSession('medium');
    tr1.tick(0.2, 'playing', false);
    tr1.setChapter(2);
    tr1.recordDeath();
    tr1.addIssueMarker('Jeneratörü çalıştır');
    tr1.persist(true);

    // Simulate page reload + Devam Et
    const tr2 = new PlaytestTracker(st);
    const s2 = tr2.resumeOrLoadSession('medium', 2);
    expect(s2.sessionId).toBe(s1.sessionId);
    expect(s2.chapters[1].completedAtSec).toBeCloseTo(0.2, 2);
    expect(s2.chapters[2].deaths).toBe(1);
    expect(s2.markers.length).toBe(1);

    // Re-entering chapter 2 does not double-count
    tr2.setChapter(2);
    expect(s2.chapters[2].deaths).toBe(1);
    expect(st.raw.has(PLAYTEST_SESSION_KEY)).toBe(true);
  });

  it('caps hitches at 60 and markers at 50 and generates PII-free Turkish Markdown', () => {
    const st = makeMemStorage();
    const tr = new PlaytestTracker(st);
    tr.startNewSession('high');
    for (let i = 0; i < 80; i++) tr.recordHitch(120 + i, 'test_ev', 'high');
    for (let i = 0; i < 65; i++) tr.addIssueMarker('Test görevi');
    tr.recordWeaponFound('Pompalı Tüfek');
    tr.recordDataChoice('shutdown');
    tr.recordEvacRoute('quiet');
    tr.recordVictory();

    const s = tr.activeSession!;
    expect(s.hitches.length).toBe(60);
    expect(s.markers.length).toBe(50);

    const md = tr.buildMarkdownReport();
    expect(md).toContain('karantina-03 — Yerel Oyuncu Test Raporu');
    expect(md).toContain('45 dakikalık tasarım hedefi');
    expect(md).toContain('genellenemez');
    expect(md).toContain('Bölüm Bazında Özet');
    expect(md).toContain('Pompalı Tüfek');
    expect(md).not.toContain('C:\\Users');
  });
});
