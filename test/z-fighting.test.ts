import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  Quaternion,
  type SkinnedMesh,
  Vector3,
} from '@iwsdk/core';
import { afterEach, describe, expect, it } from 'vitest';
import * as cabin from '../src/scene-assets/cabin.scene-asset.js';
import * as ride from '../src/scene-assets/ride.scene-asset.js';
import * as loading from '../src/scene-assets/loading.scene-asset.js';
import * as smoke from '../src/scene-assets/smoke.scene-asset.js';
import { AMMO_KINDS, MIXED_RACK } from '../src/sim/ammo.js';
import { BREECH_MOUTH, casingRest, CASINGS_KEPT, LEVER_CLOSED, LEVER_PIVOT, RACK_SLOTS, RECOIL, SHELL_LENGTH } from '../src/sim/loading.js';
import { mergeParts } from '../src/scene-assets/lowpoly.js';
import { markerParts, targetParts } from '../src/scene-assets/range.scene-asset.js';
import { MARKER_RANGES, RANGE_TARGETS } from '../src/sim/range.js';
import * as sight from '../src/scene-assets/sight.scene-asset.js';
import { createTerrain } from '../src/scene-assets/terrain.scene-asset.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { DEFAULT_MAP, MAPS } from '../src/sim/maps/map-list.js';
import { GROUND_Y } from '../src/sim/cabin.js';
import { insideCabin } from '../src/sim/interior.js';
import { hipPoint, SEATS } from '../src/sim/cabin.js';
import { TURRET } from '../src/sim/cabin.js';
import { EYEPIECE } from '../src/sim/gunsight.js';
import {
  ELEVATION_WHEEL,
  MAX_ELEVATION,
  MIN_ELEVATION,
  POWER_GRIP,
  STATION,
  STATION_CONTROLS,
  type StationMount,
  TRAVERSE_CRANK,
  TRUNNION,
} from '../src/sim/turret.js';
import * as leverRig from '../src/scene-assets/lever-rig.scene-asset.js';
import * as mechanism from '../src/scene-assets/mechanism.scene-asset.js';
import * as bench from '../src/sim/mechanism-bench.js';
import { coplanarOverlaps, describeOverlaps, trianglesOf } from './support/coplanar.js';
import { Crewman } from '../src/scene-assets/crewman.js';
import { crewmanGeometry, crewmanHeadgearGeometry } from '../src/scene-assets/crewman.scene-asset.js';
import { CREW_COLORS } from '../src/scene-assets/avatar.scene-asset.js';
import { createSeatedBody, solveSeatedBody } from '../src/sim/seated-body.js';

/**
 * Z-fighting: two differently coloured faces facing the same way, in (nearly)
 * the same plane and overlapping, flicker through each other in the headset
 * as the head moves (in the game this template came from, a crate's edges,
 * a hatch's edges and a jetty's root all did). Keep faces like that at least this
 * far apart: 3 mm in and around the tank (seen from 0.3 to 3 m), 8 mm out in
 * the world (seen from 5 m and further). Docs: docs/testing.md#z-fighting.
 */
const CABIN_GAP = 0.003;
const WORLD_GAP = 0.008;

const material = new MeshLambertMaterial({ vertexColors: true });
function mesh(geometry: BufferGeometry, name: string): Mesh {
  const m = new Mesh(geometry, material);
  m.name = name;
  return m;
}

/** A skinned body as drawn: its posed triangles baked into a plain mesh in world space. */
function posedCopy(root: Object3D): Mesh {
  root.updateMatrixWorld(true);
  let out: Mesh | undefined;
  root.traverse((o) => {
    const skinned = o as SkinnedMesh;
    if (!skinned.isSkinnedMesh) return;
    skinned.skeleton.update();
    const pos = skinned.geometry.getAttribute('position');
    const posed = new Float32Array(pos.count * 3);
    const v = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      skinned.getVertexPosition(i, v);
      v.applyMatrix4(skinned.matrixWorld);
      posed.set([v.x, v.y, v.z], i * 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(posed, 3));
    g.setAttribute('color', skinned.geometry.getAttribute('color'));
    out = mesh(g, 'crewman (posed)');
  });
  if (!out) throw new Error('no skinned mesh');
  return out;
}

function expectNone(objects: Object3D[], gap: number, ignore?: (at: Vector3, n: Vector3) => boolean): void {
  const found = coplanarOverlaps(
    objects.flatMap((o) => trianglesOf(o)),
    gap,
    2e-5,
    ignore,
  );
  expect(found.length, `faces sharing a plane:\n${describeOverlaps(found)}`).toBe(0);
}

/**
 * The turret turned `yaw`, with its gun elevated `elevation` and the
 * gunner's controls on their mounts, the wheels turned `turn` and the grip
 * twisted to match (F1.8), and the gunsight's two halves on the turret and
 * the gun (F1.9), as TurretSystem and SightSystem draw them.
 */
function turretWith(yaw: number, elevation: number, turn: number, load: Loading = OPEN): Object3D {
  const turret = cabin.createTurret();
  turret.position.set(0, 0, TURRET.z);
  turret.rotation.y = yaw;
  const gun = cabin.createGun();
  gun.position.set(0, TRUNNION.y, TRUNNION.z);
  gun.rotation.x = elevation;
  turret.add(gun);
  addLoading(turret, gun, load);
  gun.add(sight.createSightHead());
  const eyepiece = sight.createSightEyepiece();
  eyepiece.position.set(...EYEPIECE);
  eyepiece.add(mesh(sight.createSightLensGeometry(), 'Sight Lens'));
  turret.add(eyepiece);
  const parts = {
    elevation: mechanism.createWheel(ELEVATION_WHEEL),
    crank: mechanism.createWheel(TRAVERSE_CRANK),
    twist: mechanism.createTwistGrip(POWER_GRIP),
  };
  for (const key of STATION_CONTROLS) {
    const mount = new Group();
    mount.position.set(...STATION[key].at);
    const m: StationMount = STATION[key];
    mount.rotation.set(m.tilt, m.yaw ?? 0, 0, 'YXZ');
    const part = parts[key];
    if (key === 'twist') part.rotation.y = Math.max(-POWER_GRIP.max, Math.min(POWER_GRIP.max, turn / 3));
    else part.rotation.z = turn;
    mount.add(part);
    turret.add(mount);
  }
  turret.updateMatrixWorld(true);
  return turret;
}

/** How the loading is drawn (F1.10): the breech open or closed, a shell rammed in it, the gun recoiled, casings in the bin. */
interface Loading {
  closed: boolean;
  rammed: boolean;
  recoil: number;
  casings: number;
}
const OPEN: Loading = { closed: false, rammed: false, recoil: 0, casings: 0 };

/** The loading's moving parts as LoadingSystem draws them: the block and lever on the gun's recoiling part, the shells in the rack (or one in the breech), the casings in the bin. */
function addLoading(turret: Object3D, gun: Object3D, load: Loading): void {
  const recoil = gun.getObjectByName('Gun Recoil')!;
  recoil.position.z = load.recoil;
  const block = loading.createBreechBlock();
  block.position.set(0, load.closed ? loading.BLOCK_CLOSED_Y : loading.BLOCK_OPEN_Y, loading.BLOCK_Z);
  const lever = loading.createBreechLever();
  lever.position.set(...LEVER_PIVOT);
  lever.rotation.x = load.closed ? LEVER_CLOSED : 0;
  recoil.add(block, lever);
  RACK_SLOTS.forEach((slot, i) => {
    // The mixed rack (F3.1): each slot's round in its own colours.
    const shell = loading.createShell(i, MIXED_RACK[i]);
    if (load.rammed && i === 0) {
      // Home in the breech, gun space.
      shell.position.set(BREECH_MOUTH[0], BREECH_MOUTH[1], BREECH_MOUTH[2] - SHELL_LENGTH / 2);
      recoil.add(shell);
    } else {
      shell.position.set(...slot);
      turret.add(shell);
    }
  });
  for (let n = 0; n < load.casings; n++) {
    const casing = loading.createCasing(n);
    casing.position.set(...casingRest(n, [0, 0, 0]));
    casing.rotation.y = Math.PI;
    turret.add(casing);
  }
}

describe('no faces that flicker through each other (z-fighting)', () => {
  afterEach(() => useMap(DEFAULT_MAP));
  // Add every new model here: static scenery with what stands on it, and
  // each moving part in each of the poses it is drawn in.
  it('in the tank: hull, and the turret facing every way it turns', () => {
    const hull = cabin.createHull();
    expectNone([hull], CABIN_GAP);
    for (const yaw of [0, Math.PI / 4, Math.PI / 2, Math.PI, -Math.PI / 3]) {
      expectNone([hull, turretWith(yaw, 0, 0)], CABIN_GAP);
    }
  });

  it("on the callout cards (F2.6): the driver's on the hull's left wall, the gunner's on the turret's front wall as it turns, the gun at both ends of its elevation", async () => {
    const card = await import('../src/scene-assets/callout-card.scene-asset.js');
    const { CARDS } = await import('../src/sim/callout-card.js');
    const hull = cabin.createHull();
    hull.add(card.createCalloutCard(CARDS.driver));
    hull.updateMatrixWorld(true);
    expectNone([card.createCalloutCard(CARDS.driver)], CABIN_GAP);
    for (const [yaw, elevation] of [
      [0, MIN_ELEVATION],
      [Math.PI / 2, MAX_ELEVATION],
      [Math.PI, 0],
      [-Math.PI / 3, 0],
    ]) {
      const turret = turretWith(yaw, elevation, 0);
      turret.add(card.createCalloutCard(CARDS.gunner));
      turret.updateMatrixWorld(true);
      expectNone([hull, turret], CABIN_GAP);
    }
  });

  it("on the crew boards (F6.5): the driver's at their front right, the gunner's on the turret's right wall as it turns, the gun at both ends of its elevation", async () => {
    const board = await import('../src/scene-assets/crew-board.scene-asset.js');
    const { BOARDS } = await import('../src/sim/crew-board.js');
    const hull = cabin.createHull();
    hull.add(board.createCrewBoard(BOARDS.driver));
    hull.updateMatrixWorld(true);
    expectNone([board.createCrewBoard(BOARDS.driver)], CABIN_GAP);
    for (const [yaw, elevation] of [
      [0, MIN_ELEVATION],
      [Math.PI / 2, MAX_ELEVATION],
      [Math.PI, 0],
      [-Math.PI / 3, 0],
    ]) {
      const turret = turretWith(yaw, elevation, 0);
      turret.add(board.createCrewBoard(BOARDS.gunner));
      turret.updateMatrixWorld(true);
      expectNone([hull, turret], CABIN_GAP);
    }
  });

  it('on the training marker (F4.5): the arrow and its tag, alone (drawn over the cabin, so it never meets its faces)', async () => {
    const { createTrainingMarker } = await import('../src/scene-assets/training-marker.scene-asset.js');
    const marker = createTrainingMarker();
    marker.updateMatrixWorld(true);
    expectNone([marker], CABIN_GAP);
    // Drawn over the cabin: neither the arrow nor the tag tests the depth buffer.
    marker.traverse((o) => {
      const material = (o as { material?: { depthTest: boolean } }).material;
      if (material) expect(material.depthTest).toBe(false);
    });
  });

  it('with the hatches shut: the lids in their holes, the turret facing every way it turns', () => {
    const shut = (o: Object3D, hatch: 'driver' | 'gunner') => {
      o.getObjectByName(cabin.HATCH_LID_NAMES[hatch].open)!.visible = false;
      o.getObjectByName(cabin.HATCH_LID_NAMES[hatch].closed)!.visible = true;
      return o;
    };
    const hull = shut(cabin.createHull(), 'driver');
    for (const yaw of [0, Math.PI / 4, Math.PI, -Math.PI / 3]) {
      expectNone([hull, shut(turretWith(yaw, 0, 0), 'gunner')], CABIN_GAP);
    }
  });

  it('with the hatch latches (docs/hatches.md): each on its base shut, half way and open, its lid swung to match, the turret turned', async () => {
    const { Matrix4, Vector3 } = await import('@iwsdk/core');
    const hatches = await import('../src/sim/hatches.js');
    const { createHatchLatchBase, createHatchLatchHandle } = await import('../src/scene-assets/hatch.scene-asset.js');
    const { x, y, z } = hatches.LATCH_AXES;
    const basis = new Matrix4().makeBasis(new Vector3(...x), new Vector3(...y), new Vector3(...z));
    const withLatch = (root: Object3D, hatch: 'driver' | 'gunner', openness: number) => {
      const names = cabin.HATCH_LID_NAMES[hatch];
      const lid = root.getObjectByName(names.open)!;
      lid.visible = openness > 0;
      root.getObjectByName(names.closed)!.visible = openness <= 0;
      if (hatch === 'driver') lid.rotation.y = hatches.driverLidTurn(openness);
      else lid.rotation.x = hatches.gunnerLidTurn(openness);
      const holder = new Group();
      holder.position.set(...hatches.latchPivot(hatch, [0, 0, 0]));
      holder.add(createHatchLatchBase());
      const mount = new Group();
      mount.position.y = -hatches.KNOB_DROP;
      mount.quaternion.setFromRotationMatrix(basis);
      const handle = createHatchLatchHandle();
      handle.rotation.x = -(hatches.HATCH_SHUT + (hatches.HATCH_OPEN - hatches.HATCH_SHUT) * openness);
      mount.add(handle);
      holder.add(mount);
      root.add(holder);
      root.updateMatrixWorld(true);
      return root;
    };
    for (const openness of [0, 0.5, 1]) {
      const hull = withLatch(cabin.createHull(), 'driver', openness);
      for (const yaw of [0, Math.PI / 4, -Math.PI / 3]) {
        expectNone([hull, withLatch(turretWith(yaw, 0, 0), 'gunner', openness)], CABIN_GAP);
      }
    }
  });

  it("in the turret: the gun at each end of its elevation, and the gunner's controls turned (F1.8)", () => {
    const hull = cabin.createHull();
    for (const [elevation, turn] of [
      [MIN_ELEVATION, 0],
      [MAX_ELEVATION, 1.3],
      [0.05, -2.2],
      [-0.1, Math.PI],
    ]) {
      expectNone([hull, turretWith(0.3, elevation, turn)], CABIN_GAP);
    }
  });

  it("on the driver's station (F1.5): its levers at both ends and in their notches, its needles, and the switch strip's caps in and out (F1.17) and its toggles both ways", async () => {
    const { Group } = await import('@iwsdk/core');
    const station = await import('../src/sim/driver-station.js');
    const { createDialFaceGeometry, createGearReadout, createLamp, createNeedle, createTripCounter, tripCounterCentre } =
      await import('../src/scene-assets/driver-station.scene-asset.js');
    const fittings = await import('../src/sim/interior-fittings.js');
    const { createClutchPushRod, createPedal } = await import('../src/scene-assets/interior-fittings.js');
    const hull = cabin.createHull();
    for (const pose of ['min', 'rest', 'max'] as const) {
      const root = new Group();
      for (const id of station.DRIVER_CONTROL_IDS) {
        const { spec, pivot } = station.DRIVER_CONTROLS[id];
        const lever = mechanism.createLever(spec);
        lever.position.set(pivot[0], pivot[1], pivot[2]);
        lever.rotation.x = -spec[pose];
        // The parking brake's release latch (20 November 2026): out, half and fully squeezed.
        if (spec.latch) {
          const latch = mechanism.createLeverLatch();
          latch.position.fromArray(mechanism.latchHinge(spec, [0, 0, 0]));
          latch.rotation.x = -mechanism.LATCH.squeeze * (pose === 'min' ? 0 : pose === 'rest' ? 0.5 : 1);
          lever.add(latch);
        }
        root.add(lever);
      }
      // The pedals let go, half and fully pressed, and the clutch's push rod.
      for (const id of fittings.PEDAL_IDS) {
        const pedal = createPedal(id);
        const { x, pivot } = fittings.PEDALS[id];
        pedal.position.set(x, pivot[0], pivot[1]);
        pedal.rotation.x = fittings.pedalTurn(id, pose === 'min' ? 0 : pose === 'rest' ? 0.5 : 1);
        if (id === 'clutch') {
          const rod = createClutchPushRod();
          rod.position.set(0, -fittings.PEDALS.clutch.clevis, 0);
          rod.rotation.x = -pedal.rotation.x;
          pedal.add(rod);
        }
        root.add(pedal);
      }
      const panel = new Group();
      panel.position.set(...station.PANEL.centre);
      panel.rotation.set(-station.PANEL.tilt, station.PANEL.yaw, 0, 'YXZ');
      const at: [number, number] = [0, 0];
      station.DIALS.forEach((dial, i) => {
        const needle = createNeedle();
        station.dialCentre(i, at);
        needle.position.set(at[0], at[1], 0);
        needle.rotation.z = -station.needleAngle(dial, pose === 'min' ? dial.min : pose === 'max' ? dial.max : (dial.min + dial.max) / 2);
        panel.add(needle);
      });
      // The gear indicator's window in the gear plate (headset feedback, 31 October 2026).
      const readout = createGearReadout();
      station.dialCentre(station.GEAR_PLATE, at);
      readout.position.set(at[0], at[1] + station.GEAR_READOUT.y, 0);
      panel.add(readout);
      // The dials' face, the trip counter's window cut in it (4 December 2026), as DriverStationSystem paints it.
      panel.add(new Mesh(createDialFaceGeometry(), new MeshBasicMaterial({ color: 0xefe6c8 })));
      // The trip counter (map orders, 1 December 2026): its drums sunk in the window between the face and the housing,
      // under the needle at every reading.
      const trip = createTripCounter();
      tripCounterCentre(at);
      trip.position.set(at[0], at[1], 0);
      panel.add(trip);
      // The switch strip: the voltmeter's needle, the lamps, and each cap out, half in (a switch on) or fully in.
      const volt = createNeedle();
      station.onSwitchPanel(station.VOLTMETER.x, 0, at);
      volt.position.set(at[0], at[1], 0);
      volt.scale.set(0.55, 0.55, 1);
      volt.rotation.z = -station.needleAngle(station.VOLT_DIAL, pose === 'min' ? 0 : pose === 'max' ? 32 : 24);
      panel.add(volt);
      for (const lamp of station.LAMPS) {
        const mesh = createLamp(lamp.color);
        station.onSwitchPanel(lamp.x, lamp.y, at);
        mesh.position.set(at[0], at[1], 0);
        panel.add(mesh);
      }
      for (const id of station.ENGINE_CONTROL_IDS) {
        const c = station.ENGINE_CONTROLS[id];
        station.onSwitchPanel(c.x, c.y ?? station.SWITCH_PANEL.capY, at);
        if (c.kind === 'pull') {
          // The choke's T-handle on its plate pushed in, half out and out (31 October 2026; the handle 1 November).
          const knob = mechanism.createPullKnob(c.spec, c.color);
          knob.position.set(at[0], at[1], station.KNOB_PROUD + (pose === 'min' ? 0 : pose === 'rest' ? c.spec.travel / 2 : c.spec.travel));
          panel.add(knob);
        } else if (c.kind === 'toggle') {
          // A toggle's nut, and its bat down, straight out or up (headset feedback, 31 October 2026).
          const nut = mechanism.createToggleNut();
          nut.position.set(at[0], at[1], 0);
          panel.add(nut);
          const bat = mechanism.createToggleBat(c.spec, c.color);
          bat.position.set(at[0], at[1], 0);
          bat.rotation.x = pose === 'min' ? c.spec.lean : pose === 'rest' ? 0 : -c.spec.lean;
          panel.add(bat);
        } else {
          const cap = mechanism.createButtonCap(c.spec, c.color);
          const depth = pose === 'min' ? 0 : pose === 'rest' ? c.spec.travel / 2 : c.spec.travel;
          cap.position.set(at[0], at[1], station.CAP_PROUD + c.spec.travel - depth);
          panel.add(cap);
        }
      }
      root.add(panel);
      root.updateMatrixWorld(true);
      expectNone([hull, root], CABIN_GAP);
    }
  });

  it("on the driver's turret position dial (F2.3): its case on the hull, the face in it and the pointer turned every way", async () => {
    const { Group } = await import('@iwsdk/core');
    const { TURRET_DIAL, pointerAngle } = await import('../src/sim/turret-dial.js');
    const { createDialPointer, createTurretDialFace } = await import('../src/scene-assets/turret-dial.scene-asset.js');
    const hull = cabin.createHull();
    for (const yaw of [0, 0.4, -Math.PI / 2, Math.PI, 2.5]) {
      const mount = new Group();
      mount.position.set(TURRET_DIAL.x, TURRET_DIAL.y, TURRET_DIAL.z);
      mount.rotation.y = TURRET_DIAL.yaw;
      mount.add(createTurretDialFace());
      const pointer = createDialPointer();
      pointer.rotation.z = pointerAngle(yaw);
      mount.add(pointer);
      mount.updateMatrixWorld(true);
      expectNone([hull, mount], CABIN_GAP);
    }
  });

  it('on the compasses (F2.9): their boxes on the hull and turret, the cards behind the windows, the lubber lines and the course crank', async () => {
    const { Group } = await import('@iwsdk/core');
    const compass = await import('../src/sim/compass.js');
    const asset = await import('../src/scene-assets/compass.scene-asset.js');
    const { createWheel } = await import('../src/scene-assets/mechanism.scene-asset.js');
    // The cards turn by sliding their painted strips, not their meshes: one pose each is enough.
    const mountOf = (p: typeof compass.DRIVER_COMPASS) => {
      const mount = new Group();
      mount.position.set(p.x, p.y, p.z);
      mount.rotation.y = p.yaw;
      p.cards.forEach((_, i) => mount.add(asset.createCardEdge(p, i)));
      mount.add(asset.createLubber(p));
      return mount;
    };
    for (const turn of [0, 37, 200]) {
      const hull = cabin.createHull();
      hull.add(mountOf(compass.DRIVER_COMPASS));
      const crank = createWheel(compass.COURSE_CRANK);
      crank.position.set(...compass.COURSE_CRANK_HUB);
      crank.rotation.z = turn * (Math.PI / 180);
      hull.add(crank);
      hull.updateMatrixWorld(true);
      expectNone([hull], CABIN_GAP);
      const turret = cabin.createTurret();
      turret.position.set(0, 0, TURRET.z);
      turret.rotation.y = turn * (Math.PI / 180);
      turret.add(mountOf(compass.GUNNER_COMPASS));
      turret.updateMatrixWorld(true);
      expectNone([turret], CABIN_GAP);
    }
  });

  it('on the map case (F2.10): the case on its clips on the turret wall, the map in its window, and the case held alone with its order strip (F5.23)', async () => {
    const { Group } = await import('@iwsdk/core');
    const { CASE_CLIPPED } = await import('../src/sim/map-case.js');
    const asset = await import('../src/scene-assets/map-case.scene-asset.js');
    const mapCase = () => {
      const group = new Group();
      group.add(asset.createMapCase(), asset.createMapSheet());
      return group;
    };
    for (const yaw of [0, 2.2]) {
      const turret = cabin.createTurret();
      turret.position.set(0, 0, TURRET.z);
      turret.rotation.y = yaw;
      const clipped = mapCase();
      clipped.position.set(CASE_CLIPPED.x, CASE_CLIPPED.y, CASE_CLIPPED.z);
      clipped.rotation.set(CASE_CLIPPED.tilt, CASE_CLIPPED.yaw, 0, 'YXZ');
      turret.add(clipped);
      turret.updateMatrixWorld(true);
      expectNone([turret], CABIN_GAP);
    }
    // Held, with the order strip under it (F5.23: only drawn while held in an AI fight).
    const held = mapCase();
    held.add(asset.createOrderStrip(), asset.createStripSheet());
    held.rotation.set(0.4, -0.7, 0.3);
    held.updateMatrixWorld(true);
    expectNone([held], CABIN_GAP);
  });

  it('on the firing lamp (F2.5): its lens in its bezel on the slit frame, and the repeater on the turret turned two ways', async () => {
    const { MeshBasicMaterial } = await import('@iwsdk/core');
    const { FIRING_LAMP, LAMP_REPEATER } = await import('../src/sim/firing-lamp.js');
    const { createLampLens } = await import('../src/scene-assets/firing-lamp.scene-asset.js');
    const material = new MeshBasicMaterial({ color: 0xffa21f });
    const hull = cabin.createHull();
    hull.add(createLampLens(FIRING_LAMP, material, 'Firing Lamp'));
    hull.updateMatrixWorld(true);
    expectNone([hull], CABIN_GAP);
    for (const yaw of [0, 2.2]) {
      const turret = cabin.createTurret();
      turret.position.set(0, 0, TURRET.z);
      turret.rotation.y = yaw;
      turret.add(createLampLens(LAMP_REPEATER, material, 'Firing Lamp Repeater'));
      turret.updateMatrixWorld(true);
      expectNone([turret], CABIN_GAP);
    }
  });

  it("on the crew's periscopes (F1.6, F1.19): eyepieces, windows and cranks fixed, shafts and heads turned every way, the gunner's in the turning turret", async () => {
    const periscope = await import('../src/scene-assets/periscope.scene-asset.js');
    const { PERISCOPE_CRANK, PERISCOPES } = await import('../src/sim/periscope.js');
    const build = (id: 'driver' | 'gunner', angle: number, crank: number): Group => {
      const s = PERISCOPES[id];
      const mount = new Group();
      mount.position.set(s.axis[0], s.lens[1], s.axis[1]);
      mount.add(periscope.createPeriscopeBody(s));
      const window = mesh(periscope.createPeriscopeWindowGeometry(), 'Periscope Window');
      window.position.set(...periscope.lensInPeriscope(s));
      mount.add(window);
      const turning = periscope.createPeriscopeTurning(s);
      turning.rotation.y = angle;
      mount.add(turning);
      const wheel = mechanism.createWheel(PERISCOPE_CRANK);
      wheel.position.set(...periscope.crankInPeriscope(s));
      wheel.rotation.z = crank;
      mount.add(wheel);
      return mount;
    };
    const hull = cabin.createHull();
    for (const angle of [0, 0.4, Math.PI / 4, Math.PI / 2, 2.2, Math.PI, -1.1]) {
      const crank = angle * 4;
      // With the turret turned so the gun passes over the driver's head.
      const turret = turretWith(0.32, 0, 0);
      turret.add(build('gunner', angle, crank));
      const driver = build('driver', angle, crank);
      driver.updateMatrixWorld(true);
      turret.updateMatrixWorld(true);
      expectNone([hull, turret, driver], CABIN_GAP);
    }
    for (const yaw of [0, Math.PI / 4, Math.PI, -Math.PI / 3]) {
      const turret = turretWith(yaw, 0, 0);
      turret.add(build('gunner', -0.7, 1.3));
      turret.updateMatrixWorld(true);
      expectNone([hull, turret], CABIN_GAP);
    }
  });

  it("in the driver's convoy position (docs/convoy-seat.md): the seat raised, the lid swung aside, the periscope down, the convoy grips on the levers at both ends, and the seat lever", async () => {
    const periscope = await import('../src/scene-assets/periscope.scene-asset.js');
    const { PERISCOPES } = await import('../src/sim/periscope.js');
    const station = await import('../src/sim/driver-station.js');
    const convoy = await import('../src/sim/convoy-seat.js');
    const { createConvoyGrip, DRIVER_SEAT_NAME } = await import('../src/scene-assets/convoy-seat.scene-asset.js');
    for (const up of [false, true]) {
      const hull = cabin.createHull();
      hull.getObjectByName(DRIVER_SEAT_NAME)!.position.set(...(up ? convoy.CONVOY_MOVE : ([0, 0, 0] as const)));
      const s = PERISCOPES.driver;
      const scope = new Group();
      scope.position.set(s.axis[0], s.lens[1], s.axis[1]);
      scope.add(periscope.createPeriscopeBody(s));
      const turning = periscope.createPeriscopeTurning(s);
      turning.position.y = up ? -convoy.periscopeLowered(s.head) : 0;
      scope.add(turning);
      for (const pose of ['min', 'rest', 'max'] as const) {
        const root = new Group();
        for (const id of ['tillerLeft', 'tillerRight', 'gear'] as const) {
          const { spec, pivot } = station.DRIVER_CONTROLS[id];
          const mount = new Group();
          mount.position.set(pivot[0], pivot[1], pivot[2]);
          const lever = mechanism.createLever(spec);
          lever.rotation.x = -spec[pose];
          mount.add(lever);
          if (up) {
            const grip = createConvoyGrip();
            grip.position.set(0, spec.length * Math.cos(spec[pose]), -spec.length * Math.sin(spec[pose]));
            mount.add(grip);
          }
          root.add(mount);
        }
        const seatLever = mechanism.createLever(convoy.SEAT_LEVER);
        seatLever.position.set(...convoy.seatLeverPivot(up, [0, 0, 0]));
        seatLever.rotation.x = -convoy.SEAT_LEVER[pose];
        root.add(seatLever, scope);
        root.updateMatrixWorld(true);
        hull.updateMatrixWorld(true);
        expectNone([hull, root], CABIN_GAP);
      }
    }
  });

  /** The active map's ground (F1.4, F1.7, F5.12) where the scene puts it, under the hull parked at the start. */
  const ground = () => {
    const terrain = createTerrain();
    terrain.position.y = GROUND_Y;
    terrain.updateMatrixWorld(true);
    return terrain;
  };

  // Every map's ground (F5.12, docs/map-framework.md), with what stands on it: a new map is checked by being in MAPS.
  for (const map of MAPS) {
    it(`on the ${map.name}: the ground with its fixtures (${map.fixtures.join(', ') || 'none'}), rocks, walls and houses, and the tank parked on it`, () => {
      useMap(map);
      try {
        // Faces inside the crew compartment are only seen from inside it, from 0.3 to 3 m: the cabin's 3 mm rule (above) holds for them.
        expectNone([ground(), cabin.createHull()], WORLD_GAP, (at) => insideCabin([at.x, at.y, at.z], 0));
      } finally {
        useMap(DEFAULT_MAP);
      }
    });
  }

  it("on each of the test range's targets and markers on their own (F1.7)", () => {
    RANGE_TARGETS.forEach((target, i) => {
      expectNone([mesh(mergeParts(targetParts(i)), `Target ${target.range} m`)], WORLD_GAP);
    });
    for (const range of MARKER_RANGES) {
      expectNone([mesh(mergeParts(markerParts(range)), `Marker ${range} m`)], WORLD_GAP);
    }
  });

  it('on the biathlon course (F5.3a): each gate, the start and finish, both firing boxes and every board on its own, and the tracks with them where they meet', async () => {
    // On the biathlon ground, the course's own map (F5.13).
    useMap((await import('../src/sim/maps/biathlon.js')).BIATHLON);
    const course = await import('../src/scene-assets/course.scene-asset.js');
    const { BOX_Z, COURSE_TARGETS, GATES, PENALTY_GATE } = await import('../src/sim/course.js');
    GATES.forEach((gate, i) => expectNone([mesh(mergeParts(course.gateParts(gate)), `Gate ${i}`)], WORLD_GAP));
    expectNone([mesh(mergeParts(course.gateParts(PENALTY_GATE, true)), 'Penalty gate')], WORLD_GAP);
    BOX_Z.forEach((_, k) => expectNone([mesh(mergeParts(course.boxParts(k)), `Firing box ${k + 1}`)], WORLD_GAP));
    COURSE_TARGETS.forEach((t, j) => expectNone([mesh(mergeParts(course.boardParts(j)), t.name)], WORLD_GAP));
    // The tracks, the finish line and the boxes painted on them, all in one: the paint on the gravel, and the penalty loop's track under the loop's where they meet.
    const parts = [...course.trackParts().map((p) => p.part), ...course.courseFixtureParts().flatMap((p) => p.parts)];
    expectNone([mesh(mergeParts(parts), 'Course')], WORLD_GAP);
  });

  it("on the biathlon's driving challenge (F5.3d): the bridge, the water, a slalom post standing and knocked over, and all of them on the course", async () => {
    // On the biathlon ground, the course's own map (F5.13).
    useMap((await import('../src/sim/maps/biathlon.js')).BIATHLON);
    const course = await import('../src/scene-assets/course.scene-asset.js');
    const { SLALOM_POSTS } = await import('../src/sim/course.js');
    const { groundHeight } = await import('../src/sim/terrain.js');
    expectNone([mesh(mergeParts(course.bridgeParts()), 'Bridge')], WORLD_GAP);
    expectNone([mesh(mergeParts(course.waterParts().map((p) => p.part)), 'Water')], WORLD_GAP);
    expectNone([mesh(mergeParts(course.slalomPostParts(0, 1)), 'Slalom post red')], WORLD_GAP);
    expectNone([mesh(mergeParts(course.slalomPostParts(1, -1)), 'Slalom post blue')], WORLD_GAP);
    // Every post where it stands on the gravel, and one knocked flat on it, as the course system draws them.
    const posts = SLALOM_POSTS.map(([x, z], k) => {
      const post = course.createSlalomPost(k);
      post.position.set(x, groundHeight(x, z), z);
      if (k === 0) {
        post.rotation.z = Math.PI / 2;
        post.position.y += course.SLALOM_FOOT;
      }
      post.updateMatrixWorld(true);
      return post;
    });
    const tracks = mesh(
      mergeParts([...course.trackParts().map((p) => p.part), ...course.courseFixtureParts().flatMap((p) => p.parts)]),
      'Course',
    );
    expectNone([tracks, ...posts], WORLD_GAP);
  });

  it("on the biathlon course's road signs: each on its own, and all of them on the course", async () => {
    const course = await import('../src/scene-assets/course.scene-asset.js');
    const { COURSE_SIGNS } = await import('../src/sim/course-signs.js');
    for (const kind of ['ford', 'mud', 'penalty', 'chevron', 'slalom'] as const) {
      expectNone([mesh(mergeParts(course.signLocalParts(kind)), `Sign ${kind}`)], WORLD_GAP);
    }
    // The words' quads (a textured mesh of their own) over the signs' faces.
    const labels = mesh(mergeParts([{ geometry: course.signLabelGeometry([[0, 0]]), color: 0x101010 }]), 'Sign labels');
    expectNone([mesh(mergeParts(COURSE_SIGNS.flatMap((sign) => course.signParts(sign))), 'Signs'), labels], WORLD_GAP);
  });

  it("on the range run's hit flags (F1.11), on their own and raised beside each target on the ground", async () => {
    const run = await import('../src/scene-assets/range-run.scene-asset.js');
    const { hitFlagFoot, hitFlagYaw } = await import('../src/sim/range-run.js');
    const { groundHeight } = await import('../src/sim/terrain.js');
    expectNone([run.createHitFlag()], WORLD_GAP);
    const terrain = ground();
    const flags = RANGE_TARGETS.map((_, i) => {
      const flag = run.createHitFlag();
      const [x, z] = hitFlagFoot(i);
      flag.position.set(x, GROUND_Y + groundHeight(x, z), z);
      flag.rotation.y = hitFlagYaw(i);
      flag.updateMatrixWorld(true);
      return flag;
    });
    expectNone([terrain, ...flags], WORLD_GAP);
  });

  it("on the biathlon race's board covers (F5.3b), on their own and over every board's disc on the ground", async () => {
    const run = await import('../src/scene-assets/range-run.scene-asset.js');
    const { COURSE_TARGETS } = await import('../src/sim/course.js');
    expectNone([run.createBoardCover()], WORLD_GAP);
    const terrain = ground();
    const covers = COURSE_TARGETS.map((_, j) => {
      const cover = run.createBoardCover();
      const [x, y, z, yaw] = run.boardCoverSpot(j, [0, 0, 0, 0]);
      cover.position.set(x, GROUND_Y + y, z);
      cover.rotation.y = yaw;
      cover.updateMatrixWorld(true);
      return cover;
    });
    expectNone([terrain, ...covers], WORLD_GAP);
  });

  it("on the biathlon race's board flags, on their own and over every board on the ground", async () => {
    const run = await import('../src/scene-assets/range-run.scene-asset.js');
    const course = await import('../src/scene-assets/course.scene-asset.js');
    const { COURSE_TARGETS } = await import('../src/sim/course.js');
    const { groundHeight } = await import('../src/sim/terrain.js');
    expectNone([run.createBoardFlag()], WORLD_GAP);
    COURSE_TARGETS.forEach((t, j) => {
      const flag = run.createBoardFlag();
      flag.position.set(t.x, groundHeight(t.x, t.z), t.z);
      flag.rotation.y = t.yaw;
      flag.updateMatrixWorld(true);
      expectNone([mesh(mergeParts(course.boardParts(j)), t.name), flag], WORLD_GAP);
    });
  });

  it('on the gunsight (F1.9): its eyepiece fixed in the turret and its objective on the gun, through the whole elevation', () => {
    const hull = cabin.createHull();
    for (let elevation = MIN_ELEVATION; elevation <= MAX_ELEVATION + 1e-9; elevation += (MAX_ELEVATION - MIN_ELEVATION) / 6) {
      expectNone([hull, turretWith(0, elevation, 0)], CABIN_GAP);
    }
  });

  it('in the turret with the loading drawn (F1.10): breech open and closed, a shell rammed, recoiled, casings in the bin', () => {
    const hull = cabin.createHull();
    const loads: Loading[] = [
      { closed: false, rammed: false, recoil: 0, casings: 0 },
      { closed: true, rammed: true, recoil: 0, casings: CASINGS_KEPT },
      { closed: false, rammed: false, recoil: RECOIL.length, casings: 3 },
    ];
    for (const elevation of [MIN_ELEVATION, 0, MAX_ELEVATION]) {
      for (const load of loads) {
        expectNone([hull, turretWith(0, elevation, 0, load)], CABIN_GAP);
      }
    }
  });

  it('with the loading board and the run clocks shown (their backings are their own meshes, shown only while a test is on)', async () => {
    const run = await import('../src/scene-assets/range-run.scene-asset.js');
    const hull = cabin.createHull();
    hull.add(run.createClockBacking('driver'));
    const turret = turretWith(0, 0, 0);
    turret.add(loading.createBoardBacking(), run.createClockBacking('gunner'));
    turret.updateMatrixWorld(true);
    hull.updateMatrixWorld(true);
    expectNone([hull, turret], CABIN_GAP);
  });

  it('on a shell of each round (F3.1) and a casing', () => {
    for (const kind of AMMO_KINDS) expectNone([loading.createShell(0, kind)], CABIN_GAP);
    expectNone([loading.createCasing(0)], CABIN_GAP);
  });

  it('on an HE burst and a smoke cloud (F3.1)', () => {
    expectNone([loading.createBurst('he')], WORLD_GAP);
    expectNone([smoke.createSmokeCloud(0)], WORLD_GAP);
  });

  it("on a battle effects' puff (F6.2, docs/effects.md): one ball, each puff turned its own way", async () => {
    const { createPuffGeometry } = await import('../src/scene-assets/puff.scene-asset.js');
    const { Mesh, MeshBasicMaterial } = await import('@iwsdk/core');
    expectNone([new Mesh(createPuffGeometry(), new MeshBasicMaterial())], WORLD_GAP);
  });

  it("on capture the flag's masts with their flags and rings, the ring filled as it is taken, and each team's pennant and dropped flag with its ring of stakes (F5.22, docs/ctf-zone.md)", async () => {
    const { createDropRing, createDroppedFlag, createMast, createMastFlag, createPennant, createRingFill } =
      await import('../src/scene-assets/ctf-flag.scene-asset.js');
    for (const team of [0, 1]) {
      expectNone([createMast(team), createMastFlag(team), createRingFill(team)], WORLD_GAP);
      expectNone([createPennant(team)], WORLD_GAP);
      expectNone([createDroppedFlag(team), createDropRing(team)], WORLD_GAP);
    }
  });

  it('in the blob shadow under things on the ground (docs/sun.md; its flicker against the ground is test/sun.test.ts)', async () => {
    const { InstancedMesh } = await import('@iwsdk/core');
    const { createBlobShadows } = await import('../src/scene-assets/blob-shadows.js');
    const blobs = createBlobShadows();
    expect(blobs).toBeInstanceOf(InstancedMesh);
    expectNone([mesh(blobs.geometry, 'Blob Shadow')], WORLD_GAP);
  });

  it('on an enemy anti-tank gun, whole and knocked out (F3.2)', async () => {
    const { createEnemyGun } = await import('../src/scene-assets/enemy-gun.scene-asset.js');
    expectNone([createEnemyGun(0)], WORLD_GAP);
    expectNone([createEnemyGun(0, true)], WORLD_GAP);
  });

  it('on an enemy tank, its turret turned every way, and knocked out (F3.3)', async () => {
    const { Group } = await import('@iwsdk/core');
    const { createEnemyTank, createEnemyTankWreck } = await import('../src/scene-assets/enemy-tank.scene-asset.js');
    for (const turn of [0, 0.8, Math.PI / 2, 2.4, Math.PI]) {
      const { hull, turret } = createEnemyTank(0);
      turret.rotation.y = turn;
      const tank = new Group();
      tank.add(hull);
      hull.add(turret);
      tank.updateMatrixWorld(true);
      expectNone([tank], WORLD_GAP);
    }
    expectNone([createEnemyTankWreck(0)], WORLD_GAP);
  });

  it('on an allied Sherman, its turret turned every way, and knocked out (F5.19)', async () => {
    const { createAllyTank, createAllyTankWreck } = await import('../src/scene-assets/ally-tank.scene-asset.js');
    for (const turn of [0, 0.8, Math.PI / 2, 2.4, Math.PI]) {
      const { hull, turret } = createAllyTank();
      turret.rotation.y = turn;
      const tank = new Group();
      tank.add(hull);
      hull.add(turret);
      tank.updateMatrixWorld(true);
      expectNone([tank], WORLD_GAP);
    }
    expectNone([createAllyTankWreck()], WORLD_GAP);
  });

  it("on a replaced tank's remains, either side's (capture the flag)", async () => {
    const { createTankRemains } = await import('../src/scene-assets/tank-remains.scene-asset.js');
    expectNone([createTankRemains(0)], WORLD_GAP);
    expectNone([createTankRemains(1)], WORLD_GAP);
  });

  it('on an enemy lorry, whole and knocked out (F5.10)', async () => {
    const { createEnemyTruck } = await import('../src/scene-assets/enemy-truck.scene-asset.js');
    expectNone([createEnemyTruck(0)], WORLD_GAP);
    expectNone([createEnemyTruck(0, true)], WORLD_GAP);
  });

  it('on a convoy truck, whole and knocked out (F5.8)', async () => {
    const { createTruck, createTruckWreck } = await import('../src/scene-assets/escort-truck.scene-asset.js');
    expectNone([createTruck(0)], WORLD_GAP);
    expectNone([createTruckWreck(0)], WORLD_GAP);
  });

  it('on the lever test rig, with its tillers upright and at both limits', async () => {
    const { Group } = await import('@iwsdk/core');
    const { LEVER_RIG, TILLER } = await import('../src/sim/lever.js');
    for (const angle of [0, TILLER.min, TILLER.max]) {
      const rig = new Group();
      rig.add(leverRig.createLeverRig());
      for (const side of [-1, 1]) {
        const tiller = mechanism.createLever(TILLER);
        tiller.position.x = side * LEVER_RIG.side;
        tiller.rotation.x = -angle;
        rig.add(tiller);
      }
      rig.updateMatrixWorld(true);
      expectNone([rig], CABIN_GAP);
    }
  });

  it("on the mechanism kit's test bench, with every control at its ends and in between", async () => {
    const { Group } = await import('@iwsdk/core');
    const { MOUNTS, NOTCHED_LEVER, CRANK, HANDWHEEL, TWIST, YOKE, BUTTON, SWITCH } = bench;
    const DEG = Math.PI / 180;
    const poses = [
      { lever: NOTCHED_LEVER.min, crank: 0, wheel: 0, twist: -TWIST.max, yoke: 0, button: 0, switch: 0 },
      { lever: 0, crank: 50 * DEG, wheel: 100 * DEG, twist: 0, yoke: 35 * DEG, button: BUTTON.travel, switch: SWITCH.travel / 2 },
      {
        lever: NOTCHED_LEVER.max,
        crank: 200 * DEG,
        wheel: -170 * DEG,
        twist: TWIST.max,
        yoke: 90 * DEG,
        button: BUTTON.travel / 2,
        switch: SWITCH.travel,
      },
      { lever: 12 * DEG, crank: -95 * DEG, wheel: 7 * DEG, twist: 17 * DEG, yoke: -150 * DEG, button: 0, switch: 0 },
    ];
    for (const pose of poses) {
      const root = new Group();
      root.add(mechanism.createBench());
      const part = (key: keyof typeof MOUNTS, mesh: Object3D) => {
        const mount = new Group();
        mount.position.set(MOUNTS[key].at[0], MOUNTS[key].at[1], MOUNTS[key].at[2]);
        mount.rotation.x = MOUNTS[key].tilt;
        mount.add(mesh);
        root.add(mount);
        return mesh;
      };
      part('lever', mechanism.createLever(NOTCHED_LEVER)).rotation.x = -pose.lever;
      part('crank', mechanism.createWheel(CRANK)).rotation.z = pose.crank;
      part('wheel', mechanism.createWheel(HANDWHEEL)).rotation.z = pose.wheel;
      part('twist', mechanism.createTwistGrip(TWIST)).rotation.y = pose.twist;
      part('yoke', mechanism.createYoke(YOKE)).rotation.y = pose.yoke;
      part('button', mechanism.createButtonCap(BUTTON, 0xa83228)).position.z = -pose.button;
      part('switch', mechanism.createButtonCap(SWITCH, 0x3a8a3a)).position.z = -pose.switch;
      root.updateMatrixWorld(true);
      expectNone([root], CABIN_GAP);
    }
  });

  it('on the low-poly crewman and his headgear, as made and seated with his hands at the controls (F6.3c)', () => {
    // As made: the headgear is made in the body's space.
    expectNone([mesh(crewmanGeometry(CREW_COLORS[0]), 'crewman'), mesh(crewmanHeadgearGeometry(), 'headgear')], CABIN_GAP);
    // Seated as the game draws him: the skinned body baked to its pose, the headgear at the head, an arm resting.
    const crew = new Crewman(CREW_COLORS[0], 0);
    const seat = SEATS.gunner;
    const hip = hipPoint(seat, [0, 0, 0]);
    for (const [lean, turn] of [
      [0, 0],
      [0.12, 0.5],
    ] as const) {
      const eye = new Vector3(seat.eye[0], seat.eye[1] - lean * 0.3, seat.eye[2] - lean);
      const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn);
      const seated = solveSeatedBody(eye.toArray(), [q.x, q.y, q.z, q.w], hip, 0, 0, createSeatedBody());
      crew.pose(hip, hip[1] - seat.floorY, 0, eye, q, seated);
      crew.reach('left', new Vector3(hip[0] + 0.2, hip[1] + 0.2, hip[2] - 0.4), new Vector3(0, 0, 1));
      crew.reach('right', null, null);
      crew.head.position.copy(eye);
      crew.head.quaternion.copy(q);
      expectNone([posedCopy(crew.body), crew.head], CABIN_GAP);
    }
  });

  it("in the riding spike's hull and turret, open and closed, with the turret turned", () => {
    const turned = (mesh: Object3D, angle: number) => {
      mesh.rotation.y = angle;
      mesh.position.set(0, 0, 0.1);
      mesh.updateMatrixWorld(true);
      return mesh;
    };
    for (const angle of [0, 0.7, Math.PI / 2]) {
      expectNone([ride.createRideHull(), turned(ride.createRideTurret(), angle), turned(ride.createRideTurretOpen(), angle)], CABIN_GAP);
      expectNone(
        [
          ride.createRideHull(),
          ride.createRideHullRoof(),
          turned(ride.createRideTurret(), angle),
          turned(ride.createRideTurretClosed(), angle),
        ],
        CABIN_GAP,
      );
    }
  });

  it("on the riding spike's ground and trees", () => {
    expectNone([ride.createRideGround()], WORLD_GAP);
    // One tree, as each instance draws it.
    expectNone([ride.createRideTrees()], WORLD_GAP);
  });

  it('catches two boxes painted different colours sharing a face', async () => {
    const { BoxGeometry } = await import('@iwsdk/core');
    const { mergeParts } = await import('../src/scene-assets/lowpoly.js');
    const flush = mesh(
      mergeParts([
        { geometry: new BoxGeometry(1, 0.1, 1), color: 0x804020, position: [0, -0.05, 0] },
        { geometry: new BoxGeometry(0.2, 0.1, 0.2), color: 0x202020, position: [0, -0.05, 0] },
      ]),
      'flush',
    );
    expect(coplanarOverlaps(trianglesOf(flush), CABIN_GAP).length).toBeGreaterThan(0);
    const proud = mesh(
      mergeParts([
        { geometry: new BoxGeometry(1, 0.1, 1), color: 0x804020, position: [0, -0.05, 0] },
        { geometry: new BoxGeometry(0.2, 0.108, 0.2), color: 0x202020, position: [0, -0.05, 0] },
      ]),
      'proud',
    );
    expect(coplanarOverlaps(trianglesOf(proud), CABIN_GAP).length).toBe(0);
  });
});
