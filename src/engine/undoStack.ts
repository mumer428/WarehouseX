import { Graph } from './graph';
import { ProductTree } from './productTree';
import { RobotList } from './robotList';
import { ActionResult, OpRecord, PathStatus, RobotStatus } from './types';

export class UndoManager {
  private stack: OpRecord[] = [];
  private seq = 1;

  clear(): void {
    this.stack = [];
  }

  getAll(): OpRecord[] {
    return this.stack;
  }

  peek(): OpRecord | null {
    return this.stack[0] ?? null;
  }

  private now(): string {
    return new Date().toLocaleTimeString([], { hour12: false });
  }

  recordQtyUpdate(productId: string, rackId: string, oldQty: number, newQty: number): void {
    this.stack.unshift({
      id: `OP-${this.seq++}`,
      type: 'OP_QTY_UPDATE',
      productId,
      rackId,
      oldQty,
      newQty,
      timestamp: this.now(),
    });
  }

  recordBlockPath(locA: string, locB: string): void {
    this.stack.unshift({
      id: `OP-${this.seq++}`,
      type: 'OP_BLOCK_PATH',
      locA,
      locB,
      timestamp: this.now(),
    });
  }

  recordRobotMaintenance(robotId: string, oldRobotStatus: RobotStatus): void {
    this.stack.unshift({
      id: `OP-${this.seq++}`,
      type: 'OP_ROBOT_MAINT',
      robotId,
      oldRobotStatus,
      timestamp: this.now(),
    });
  }

  undoLast(tree: ProductTree, graph: Graph, robots: RobotList): ActionResult {
    const rec = this.stack[0];
    if (!rec) {
      return { ok: false, message: 'Nothing to undo: the undo stack is empty.' };
    }

    if (rec.type === 'OP_QTY_UPDATE') {
      const res = tree.setQuantityChecked(rec.productId!, rec.rackId!, rec.oldQty!);
      if (!res.ok) {
        return { ok: false, message: `Undo rejected: ${res.message}. Entry kept on stack.` };
      }
      this.stack.shift();
      return {
        ok: true,
        message: `Undo applied: Product ${rec.productId} on Rack ${rec.rackId} restored to quantity ${rec.oldQty}.`,
      };
    }

    if (rec.type === 'OP_BLOCK_PATH') {
      const st = graph.getPathwayStatus(rec.locA!, rec.locB!);
      if (st !== PathStatus.BLOCKED) {
        this.stack.shift();
        return {
          ok: false,
          message: `Pathway ${rec.locA} - ${rec.locB}: nothing to restore (pathway was removed or is already OPEN). Entry popped.`,
        };
      }
      graph.reopenPathway(rec.locA!, rec.locB!);
      this.stack.shift();
      return {
        ok: true,
        message: `Undo applied: Pathway ${rec.locA} - ${rec.locB} reopened to OPEN.`,
      };
    }

    if (rec.type === 'OP_ROBOT_MAINT') {
      const robot = robots.findRobot(rec.robotId!);
      if (!robot) {
        return { ok: false, message: `Undo rejected: robot ${rec.robotId} no longer exists.` };
      }
      if (robot.assignedTask || robot.status === RobotStatus.ASSIGNED) {
        return {
          ok: false,
          message: `Undo rejected: robot ${rec.robotId} currently has an active task.`,
        };
      }
      if (robot.status === RobotStatus.CHARGING) {
        return { ok: false, message: `Undo rejected: robot ${rec.robotId} is currently Charging.` };
      }
      if (robot.status === RobotStatus.WAIT_CHARGE) {
        return {
          ok: false,
          message: `Undo rejected: robot ${rec.robotId} is currently Waiting for Charging.`,
        };
      }
      robot.status = rec.oldRobotStatus!;
      this.stack.shift();
      return {
        ok: true,
        message: `Undo applied: Robot ${rec.robotId} status restored to ${rec.oldRobotStatus}.`,
      };
    }

    return { ok: false, message: 'Unknown operation type.' };
  }

  discardTop(): ActionResult {
    if (this.stack.length === 0) {
      return { ok: false, message: 'Undo history is already empty.' };
    }
    this.stack.shift();
    return { ok: true, message: 'Top undo entry discarded permanently.' };
  }
}
