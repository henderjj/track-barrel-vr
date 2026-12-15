import { repairTank } from './damage-system.js';
import { parkDriveAtStart } from './drive-system.js';
import { parkDriverControls } from './driver-station-system.js';
import { resetLoading } from './loading-system.js';
import { netLink } from './net-system.js';
import { ownsTurret, turretForward } from './turret-system.js';

/** How many times this page has parked its share of the tank (tests). */
let parks = 0;

/**
 * Leaving a game for HQ (John, 15 December 2026; docs/tank-park.md): the
 * tank goes back to how it is found, at the start of the map it is on, so
 * nothing runs on behind HQ. The host decides: it mends the tank, parks
 * the drive (at rest, neutral, engine stopped and cold) and does its own
 * page's share, then sends `tank-park` so the guest does its share. Each
 * page's share is what that page owns: the driver's controls (the
 * driver's page drives with them), and the turret forward and every shell
 * back in the rack on the page that lays the gun. A guest's call does
 * nothing: its Leave to HQ asks the host, which parks for both.
 */
export function parkTank(): void {
  if (!netLink.isHost) return;
  // Mended first: a repaired engine that a hit stopped restarts (DamageSystem), and the park after stops it again.
  repairTank();
  parkDriveAtStart();
  parkOwnShare();
  if (netLink.connected) {
    const event = { t: 'tank-park' };
    netLink.sendEvent(event);
  }
  console.info('[Park] the tank parked for HQ');
}

/** This page's share of the park (see parkTank). */
function parkOwnShare(): void {
  parkDriverControls();
  if (ownsTurret()) turretForward();
  // Only the page that lays the gun keeps the loading; the other draws it from that page's packets.
  resetLoading();
  parks++;
}

/** A guest hears the host's park (StartScreenSystem listens, as it shares HQ). Returns the teardown. */
export function listenForTankPark(): () => void {
  netLink.events.set('tank-park', () => {
    if (!netLink.isHost) parkOwnShare();
  });
  return () => netLink.events.delete('tank-park');
}

/** How many times this page has parked its share (window.__startScreen.parks). */
export function tankParks(): number {
  return parks;
}
