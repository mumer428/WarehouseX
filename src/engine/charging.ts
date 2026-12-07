import { Graph } from './graph';
import { getRobotBatteryRate, robotNeedsCharging, RobotList } from './robotList';
import {
  ActionResult,
  ChargingStation,
  EPS,
  LocationType,
  MAX_SLOTS,
  NO_ROUTE,
  Robot,
  RobotStatus,
} from './types';
import { compareIds, isValidId, legConsumption, parseIntStrict, splitLine } from './utils';

export class ChargerManager {
  private stations: ChargingStation[] = [];

  clear(): void {
    this.stations = [];
  }

  getAll(): ChargingStation[] {
    return this.stations;
  }

  findStation(rawId: string): ChargingStation | undefined {
    const id = rawId.trim().toUpperCase();
    return this.stations.find((s) => s.id === id);
  }

  findStationOfRobot(robotId: string): ChargingStation | undefined {
    return this.stations.find(
      (s) => s.slots.includes(robotId) || s.waiting.includes(robotId)
    );
  }

  freeSlotCount(st: ChargingStation): number {
    return st.slots.filter((s) => s === null).length;
  }

  isSlotAvailable(stationId: string): boolean {
    const st = this.findStation(stationId);
    return st ? this.freeSlotCount(st) > 0 : false;
  }

  loadChargers(
    content: string,
    graph: Graph,
    fileName = 'chargers.txt',
    onLog?: (level: 'info' | 'warn' | 'error', msg: string) => void
  ): { loaded: number; rejected: number } {
    const lines = content.split(/\r?\n/);
    let loaded = 0;
    let rejected = 0;

    lines.forEach((rawLine, idx) => {
      const lineNo = idx + 1;
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) return;

      const parts = splitLine(line, ',', 8);
      const id = (parts[0] ?? '').toUpperCase();
      const locId = (parts[1] ?? '').toUpperCase();
      const slotRes = parseIntStrict(parts[2] ?? '');

      let reason = '';
      if (parts.length !== 3) {
        reason = `expected 3 fields (ID,LocationID,slots) but found ${parts.length}`;
      } else if (!isValidId(id, 'C')) {
        reason = `invalid station ID '${parts[0]}' (must be C + digits)`;
      } else if (this.findStation(id)) {
        reason = `duplicate station ID ${id}`;
      } else if (!graph.locationExists(locId)) {
        reason = `location ${locId} does not exist`;
      } else if (graph.getLocationType(locId) !== LocationType.CHARGING) {
        reason = `location ${locId} is not of type CHARGING`;
      } else if (!slotRes.ok) {
        reason = `slot count '${parts[2]}' is not a whole number`;
      } else if (slotRes.value < 1 || slotRes.value > MAX_SLOTS) {
        reason = `slot count must be between 1 and ${MAX_SLOTS} (found ${slotRes.value})`;
      } else {
        const dupLoc = this.stations.find((s) => s.locationId === locId);
        if (dupLoc) {
          reason = `location ${locId} already has station ${dupLoc.id}`;
        }
      }

      if (reason) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: ${reason}`);
        rejected++;
        return;
      }

      this.stations.push({
        id,
        locationId: locId,
        totalSlots: slotRes.value,
        slots: Array.from({ length: slotRes.value }, () => null),
        waiting: [],
      });
      loaded++;
    });

    onLog?.('info', `${fileName}: ${loaded} charging station(s) loaded, ${rejected} line(s) rejected.`);
    return { loaded, rejected };
  }

  getRobotsNeedingCharge(robots: RobotList): Robot[] {
    return robots
      .getAll()
      .filter(
        (r) =>
          robotNeedsCharging(r) &&
          (r.status === RobotStatus.AVAILABLE || r.status === RobotStatus.WAIT_CHARGE)
      );
  }

  private isEligibleForCharging(robot: Robot): ActionResult {
    if (robot.status === RobotStatus.ASSIGNED || robot.assignedTask) {
      return { ok: false, message: `${robot.id} has an active task and cannot be charged.` };
    }
    if (robot.status === RobotStatus.CHARGING) {
      return { ok: false, message: `${robot.id} is already charging.` };
    }
    if (robot.status === RobotStatus.UNAVAILABLE) {
      return { ok: false, message: `${robot.id} is Unavailable (maintenance) and cannot be charged.` };
    }
    if (robot.battery >= 100.0 - EPS) {
      return { ok: false, message: `${robot.id} already has a full battery (100%).` };
    }
    return { ok: true, message: '' };
  }

  findStationForRobot(
    graph: Graph,
    robot: Robot
  ): { station: ChargingStation; freeSlot: boolean; distance: number } | null {
    let bestFree: ChargingStation | null = null;
    let bestFreeDist = 0;
    let bestAny: ChargingStation | null = null;
    let bestAnyDist = 0;
    const rate = getRobotBatteryRate(robot.type);

    for (const st of this.stations) {
      const d = graph.shortestDistance(robot.locationId, st.locationId);
      if (d === NO_ROUTE) continue;
      const need = legConsumption(d, rate, 0, robot.maxCapacity);
      if (robot.battery + EPS < need) continue;

      if (
        !bestAny ||
        d < bestAnyDist ||
        (d === bestAnyDist && compareIds(st.id, bestAny.id) < 0)
      ) {
        bestAny = st;
        bestAnyDist = d;
      }

      if (
        this.freeSlotCount(st) > 0 &&
        (!bestFree || d < bestFreeDist || (d === bestFreeDist && compareIds(st.id, bestFree.id) < 0))
      ) {
        bestFree = st;
        bestFreeDist = d;
      }
    }

    if (bestFree) return { station: bestFree, freeSlot: true, distance: bestFreeDist };
    if (bestAny) return { station: bestAny, freeSlot: false, distance: bestAnyDist };
    return null;
  }

  private beginCharging(st: ChargingStation, robot: Robot): void {
    const freeIdx = st.slots.findIndex((s) => s === null);
    if (freeIdx !== -1) {
      st.slots[freeIdx] = robot.id;
      robot.status = RobotStatus.CHARGING;
      robot.locationId = st.locationId;
    }
  }

  addToQueue(rawStationId: string, robot: Robot): ActionResult {
    const stationId = rawStationId.trim().toUpperCase();
    const st = this.findStation(stationId);
    if (!st) return { ok: false, message: `Charging station ${stationId} does not exist.` };
    const elig = this.isEligibleForCharging(robot);
    if (!elig.ok) return elig;

    const current = this.findStationOfRobot(robot.id);
    if (current) {
      return { ok: false, message: `${robot.id} is already queued or charging at ${current.id}.` };
    }
    if (this.freeSlotCount(st) > 0) {
      return {
        ok: false,
        message: `Station ${st.id} has a free slot. Use "Start Charging" instead of joining the queue.`,
      };
    }
    st.waiting.push(robot.id);
    robot.status = RobotStatus.WAIT_CHARGE;
    return { ok: true, message: `${robot.id} added to the waiting queue of ${st.id}.` };
  }

  requestCharging(graph: Graph, robot: Robot): ActionResult {
    const elig = this.isEligibleForCharging(robot);
    if (!elig.ok) return elig;
    const current = this.findStationOfRobot(robot.id);
    if (current) {
      return { ok: false, message: `${robot.id} is already queued or charging at ${current.id}.` };
    }

    const found = this.findStationForRobot(graph, robot);
    if (!found) {
      return {
        ok: false,
        message: `${robot.id} cannot reach any charging station (no open route or not enough battery). Set the robot Unavailable and handle manually.`,
      };
    }

    if (found.freeSlot) {
      this.beginCharging(found.station, robot);
      return {
        ok: true,
        message: `${robot.id} started charging at ${found.station.id} (location ${found.station.locationId}).`,
      };
    }

    found.station.waiting.push(robot.id);
    robot.status = RobotStatus.WAIT_CHARGE;
    return {
      ok: true,
      message: `All reachable slots are busy. ${robot.id} joined the queue of ${found.station.id} (position ${found.station.waiting.length}).`,
    };
  }

  completeCharging(rawRobotId: string, robots: RobotList): ActionResult {
    const robotId = rawRobotId.trim().toUpperCase();
    const robot = robots.findRobot(robotId);
    if (!robot) return { ok: false, message: `Robot ${robotId} does not exist.` };
    if (robot.status !== RobotStatus.CHARGING) {
      return { ok: false, message: `${robotId} is not charging (status: ${robot.status}).` };
    }
    const st = this.findStationOfRobot(robotId);
    const slotIdx = st ? st.slots.indexOf(robotId) : -1;
    if (!st || slotIdx === -1) {
      return { ok: false, message: `Error: no charging slot holds ${robotId}.` };
    }

    st.slots[slotIdx] = null;
    robot.battery = 100.0;
    robot.status = RobotStatus.AVAILABLE;
    robot.locationId = st.locationId;

    const promoted: string[] = [];
    while (this.freeSlotCount(st) > 0 && st.waiting.length > 0) {
      const nextId = st.waiting.shift()!;
      const next = robots.findRobot(nextId);
      if (!next || next.status !== RobotStatus.WAIT_CHARGE) continue;
      this.beginCharging(st, next);
      promoted.push(nextId);
    }

    const promoMsg =
      promoted.length > 0
        ? ` Auto-promoted from FIFO queue: ${promoted.join(', ')} now charging at ${st.id}.`
        : '';

    return {
      ok: true,
      message: `${robotId} finished charging (100%) and is Available at ${st.locationId}.${promoMsg}`,
    };
  }

  removeFromQueue(rawRobotId: string, robots: RobotList): ActionResult {
    const robotId = rawRobotId.trim().toUpperCase();
    const robot = robots.findRobot(robotId);
    if (!robot) return { ok: false, message: `Robot ${robotId} does not exist.` };

    for (const st of this.stations) {
      const idx = st.waiting.indexOf(robotId);
      if (idx !== -1) {
        st.waiting.splice(idx, 1);
        robot.status = RobotStatus.AVAILABLE;
        return {
          ok: true,
          message: `${robotId} removed from the queue of ${st.id} and is now Available.`,
        };
      }
    }

    if (robot.status === RobotStatus.WAIT_CHARGE) {
      robot.status = RobotStatus.AVAILABLE;
      return { ok: true, message: `${robotId} was marked Waiting and restored to Available.` };
    }
    return { ok: false, message: `${robotId} is not in any charging queue.` };
  }
}
