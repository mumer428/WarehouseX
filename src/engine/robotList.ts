import { Graph } from './graph';
import {
  ActionResult,
  EPS,
  LOW_BATTERY,
  RATE_CARRIER,
  RATE_HEAVY,
  RATE_PICKER,
  Robot,
  RobotStatus,
  RobotType,
} from './types';
import { isValidId, parseDoubleStrict, parseRobotType, splitLine } from './utils';

export function getRobotBatteryRate(type: RobotType): number {
  switch (type) {
    case RobotType.PICKER:
      return RATE_PICKER;
    case RobotType.CARRIER:
      return RATE_CARRIER;
    case RobotType.HEAVY:
      return RATE_HEAVY;
  }
}

export function isRobotCapacityValid(type: RobotType, maxCapacity: number): boolean {
  switch (type) {
    case RobotType.PICKER:
      return maxCapacity > 0 && maxCapacity <= 15.0 + EPS;
    case RobotType.CARRIER:
      return maxCapacity >= 15.0 - EPS && maxCapacity <= 30.0 + EPS;
    case RobotType.HEAVY:
      return maxCapacity > 0 && maxCapacity <= 60.0 + EPS;
  }
}

export function robotCapacityRuleText(type: RobotType): string {
  switch (type) {
    case RobotType.PICKER:
      return 'up to 15 kg';
    case RobotType.CARRIER:
      return '15 to 30 kg';
    case RobotType.HEAVY:
      return 'up to 60 kg';
  }
}

export function isRobotEligibleForOrder(
  type: RobotType,
  totalWeight: number,
  heaviestUnit: number
): boolean {
  switch (type) {
    case RobotType.PICKER:
      return heaviestUnit <= 5.0 + EPS;
    case RobotType.CARRIER:
      return true;
    case RobotType.HEAVY:
      return totalWeight > 15.0 + EPS || heaviestUnit > 10.0 + EPS;
  }
}

export function canRobotCarryUnit(robot: Robot, unitWeight: number): boolean {
  return unitWeight <= robot.maxCapacity + EPS;
}

export function robotNeedsCharging(robot: Robot): boolean {
  return robot.battery < LOW_BATTERY;
}

export class RobotList {
  private robots: Robot[] = [];

  clear(): void {
    this.robots = [];
  }

  getAll(): Robot[] {
    return this.robots;
  }

  getAvailable(): Robot[] {
    return this.robots.filter((r) => r.status === RobotStatus.AVAILABLE);
  }

  findRobot(rawId: string): Robot | undefined {
    const id = rawId.trim().toUpperCase();
    return this.robots.find((r) => r.id === id);
  }

  private robotProblem(id: string, battery: number, loc: string, graph: Graph): string {
    if (!isValidId(id, 'RB')) return `invalid robot ID '${id}' (must be RB + digits)`;
    if (this.findRobot(id)) return `duplicate robot ID ${id}`;
    if (battery < 0 || battery > 100) return 'battery must be between 0 and 100';
    if (!graph.locationExists(loc)) return `location ${loc} does not exist`;
    return '';
  }

  loadRobots(
    content: string,
    graph: Graph,
    fileName = 'robots.txt',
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
      if (parts.length !== 5) {
        onLog?.(
          'warn',
          `[${fileName} line ${lineNo}] REJECTED: expected 5 fields (ID,TYPE,battery,capacity,location) but found ${parts.length}`
        );
        rejected++;
        return;
      }

      const id = parts[0].toUpperCase();
      const loc = parts[4].toUpperCase();
      const type = parseRobotType(parts[1]);
      if (!type) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: unknown robot type '${parts[1]}' (use PICKER, CARRIER or HEAVY)`);
        rejected++;
        return;
      }

      const batRes = parseDoubleStrict(parts[2]);
      if (!batRes.ok) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: battery '${parts[2]}' is not a number`);
        rejected++;
        return;
      }
      const capRes = parseDoubleStrict(parts[3]);
      if (!capRes.ok) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: capacity '${parts[3]}' is not a number`);
        rejected++;
        return;
      }

      const problem = this.robotProblem(id, batRes.value, loc, graph);
      if (problem) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: ${problem}`);
        rejected++;
        return;
      }
      if (!isRobotCapacityValid(type, capRes.value)) {
        onLog?.(
          'warn',
          `[${fileName} line ${lineNo}] REJECTED: capacity ${parts[3]} kg is not allowed for a ${type} (${robotCapacityRuleText(type)})`
        );
        rejected++;
        return;
      }

      this.robots.push({
        id,
        type,
        locationId: loc,
        battery: Math.max(0, Math.min(100, batRes.value)),
        maxCapacity: capRes.value,
        status: RobotStatus.AVAILABLE,
        assignedTask: '',
      });
      loaded++;
    });

    onLog?.('info', `${fileName}: ${loaded} robot(s) loaded, ${rejected} line(s) rejected.`);
    return { loaded, rejected };
  }

  registerRobot(
    rawId: string,
    type: RobotType,
    battery: number,
    cap: number,
    rawLoc: string,
    graph: Graph
  ): ActionResult {
    const id = rawId.trim().toUpperCase();
    const loc = rawLoc.trim().toUpperCase();
    const problem = this.robotProblem(id, battery, loc, graph);
    if (problem) return { ok: false, message: `Cannot register robot: ${problem}.` };
    if (!isRobotCapacityValid(type, cap)) {
      return {
        ok: false,
        message: `Cannot register robot: capacity ${cap} kg is not allowed for a ${type} (${robotCapacityRuleText(type)}).`,
      };
    }
    this.robots.push({
      id,
      type,
      locationId: loc,
      battery: Math.max(0, Math.min(100, battery)),
      maxCapacity: cap,
      status: RobotStatus.AVAILABLE,
      assignedTask: '',
    });
    return { ok: true, message: `Robot ${id} (${type}) registered at ${loc}.` };
  }

  updateBattery(rawId: string, level: number): ActionResult {
    const id = rawId.trim().toUpperCase();
    const robot = this.findRobot(id);
    if (!robot) return { ok: false, message: `Cannot update battery: robot ${id} does not exist.` };
    if (robot.status === RobotStatus.CHARGING) {
      return {
        ok: false,
        message: `${id} is charging; its battery cannot be updated now. Complete charging first.`,
      };
    }
    if (!Number.isFinite(level) || level < 0 || level > 100) {
      return { ok: false, message: 'Cannot update battery: the level must be between 0 and 100.' };
    }
    robot.battery = level;
    return { ok: true, message: `Battery of ${id} set to ${level.toFixed(1)}%.` };
  }

  assignRobot(rawId: string, rawTaskId: string): ActionResult {
    const id = rawId.trim().toUpperCase();
    const taskId = rawTaskId.trim().toUpperCase();
    const robot = this.findRobot(id);
    if (!robot) return { ok: false, message: `Cannot assign: robot ${id} does not exist.` };
    if (!taskId) return { ok: false, message: 'Cannot assign: the task/order ID is empty.' };
    if (robot.assignedTask) {
      return { ok: false, message: `Cannot assign: robot ${id} already has task ${robot.assignedTask}.` };
    }
    if (robot.status !== RobotStatus.AVAILABLE) {
      return {
        ok: false,
        message: `Cannot assign: robot ${id} is ${robot.status} (it must be Available).`,
      };
    }
    robot.status = RobotStatus.ASSIGNED;
    robot.assignedTask = taskId;
    return { ok: true, message: `Robot ${id} assigned to ${taskId}.` };
  }

  releaseRobot(rawId: string): ActionResult<{ needsCharging: boolean }> {
    const id = rawId.trim().toUpperCase();
    const robot = this.findRobot(id);
    if (!robot) return { ok: false, message: `Cannot release: robot ${id} does not exist.` };
    if (robot.status !== RobotStatus.ASSIGNED) {
      return {
        ok: false,
        message: `Cannot release: robot ${id} is ${robot.status} (only an Assigned robot can be released).`,
      };
    }
    robot.assignedTask = '';
    robot.status = RobotStatus.AVAILABLE;
    const needs = robotNeedsCharging(robot);
    return {
      ok: true,
      message: needs
        ? `${id} released and Available (NEEDS CHARGING: battery ${robot.battery.toFixed(1)}%).`
        : `${id} released and Available again.`,
      data: { needsCharging: needs },
    };
  }

  setMaintenance(
    rawId: string,
    on: boolean
  ): ActionResult<{ oldStatus: RobotStatus }> {
    const id = rawId.trim().toUpperCase();
    const robot = this.findRobot(id);
    if (!robot) return { ok: false, message: `Cannot change maintenance: robot ${id} does not exist.` };

    const cur = robot.status;
    if (robot.assignedTask || cur === RobotStatus.ASSIGNED) {
      return { ok: false, message: `Cannot change maintenance: robot ${id} has an active task.` };
    }
    if (cur === RobotStatus.CHARGING) {
      return { ok: false, message: `Cannot change maintenance: robot ${id} is charging.` };
    }
    if (cur === RobotStatus.WAIT_CHARGE) {
      return {
        ok: false,
        message: `Cannot change maintenance: robot ${id} is waiting for charging (remove it from the queue first).`,
      };
    }
    if (on && cur === RobotStatus.UNAVAILABLE) {
      return { ok: false, message: `Robot ${id} is already unavailable.` };
    }
    if (!on && cur !== RobotStatus.UNAVAILABLE) {
      return { ok: false, message: `Robot ${id} is not in maintenance.` };
    }
    robot.status = on ? RobotStatus.UNAVAILABLE : RobotStatus.AVAILABLE;
    return {
      ok: true,
      message: on ? `${id} is now Unavailable (maintenance).` : `${id} is Available again.`,
      data: { oldStatus: cur },
    };
  }
}
