import {
  ActionResult,
  LocationNode,
  LocationType,
  NO_ROUTE,
  PathStatus,
  RackLocMapping,
  Route,
} from './types';
import {
  compareIds,
  isValidId,
  parseIntStrict,
  parseLocationType,
  splitLine,
} from './utils';

interface DijkstraScratch {
  dist: number;
  hops: number;
  done: boolean;
  prev: string | null;
}

export class Graph {
  private locations: LocationNode[] = [];

  clear(): void {
    this.locations = [];
  }

  getLocations(): LocationNode[] {
    return this.locations;
  }

  findLocation(id: string): LocationNode | undefined {
    return this.locations.find((l) => l.id === id);
  }

  locationExists(id: string): boolean {
    return this.findLocation(id) !== undefined;
  }

  getLocationType(id: string): LocationType | null {
    return this.findLocation(id)?.type ?? null;
  }

  getPathwayStatus(a: string, b: string): PathStatus | null {
    const loc = this.findLocation(a);
    if (!loc) return null;
    const edge = loc.edges.find((e) => e.toId === b);
    return edge ? edge.status : null;
  }

  loadLocations(
    content: string,
    fileName = 'locations.txt',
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
      if (parts.length !== 3) {
        onLog?.(
          'warn',
          `[${fileName} line ${lineNo}] REJECTED: expected 3 fields (ID,TYPE,Name) but found ${parts.length}: ${line}`
        );
        rejected++;
        return;
      }

      const id = parts[0].toUpperCase();
      const type = parseLocationType(parts[1]);
      if (!isValidId(id, 'L')) {
        onLog?.(
          'warn',
          `[${fileName} line ${lineNo}] REJECTED: invalid ID '${parts[0]}' (must be L + digits)`
        );
        rejected++;
      } else if (!type) {
        onLog?.(
          'warn',
          `[${fileName} line ${lineNo}] REJECTED: invalid type '${parts[1]}' (use RACK, PACKING or CHARGING)`
        );
        rejected++;
      } else if (!parts[2]) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: location name is empty`);
        rejected++;
      } else if (this.findLocation(id)) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: duplicate ID ${id}`);
        rejected++;
      } else {
        this.locations.push({ id, name: parts[2], type, edges: [] });
        loaded++;
      }
    });
    onLog?.('info', `${fileName}: ${loaded} location(s) loaded, ${rejected} line(s) rejected.`);
    return { loaded, rejected };
  }

  loadPathways(
    content: string,
    fileName = 'pathways.txt',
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
      if (parts.length !== 4) {
        onLog?.(
          'warn',
          `[${fileName} line ${lineNo}] REJECTED: expected 4 fields (ID1,ID2,distance,STATUS) but found ${parts.length}: ${line}`
        );
        rejected++;
        return;
      }

      const a = parts[0].toUpperCase();
      const b = parts[1].toUpperCase();
      const statusText = parts[3].toUpperCase();
      const la = this.findLocation(a);
      const lb = this.findLocation(b);
      const parsedDist = parseIntStrict(parts[2]);

      if (!la) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: location ${a} does not exist (missing endpoint)`);
        rejected++;
      } else if (!lb) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: location ${b} does not exist (missing endpoint)`);
        rejected++;
      } else if (a === b) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: self-connection ${a}-${b} is not allowed`);
        rejected++;
      } else if (!parsedDist.ok) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: distance '${parts[2]}' is not a whole number`);
        rejected++;
      } else if (parsedDist.value <= 0) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: distance must be greater than 0 (found ${parsedDist.value})`);
        rejected++;
      } else if (statusText !== 'OPEN' && statusText !== 'BLOCKED') {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: invalid status '${parts[3]}' (use OPEN or BLOCKED)`);
        rejected++;
      } else if (la.edges.some((e) => e.toId === b)) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: duplicate pathway ${a}-${b}`);
        rejected++;
      } else {
        const status = statusText === 'OPEN' ? PathStatus.OPEN : PathStatus.BLOCKED;
        la.edges.unshift({ toId: b, distance: parsedDist.value, status });
        lb.edges.unshift({ toId: a, distance: parsedDist.value, status });
        loaded++;
      }
    });

    onLog?.('info', `${fileName}: ${loaded} pathway(s) loaded, ${rejected} line(s) rejected.`);
    return { loaded, rejected };
  }

  addLocation(rawId: string, rawName: string, type: LocationType): ActionResult {
    const id = rawId.trim().toUpperCase();
    const name = rawName.trim();
    if (!isValidId(id, 'L')) {
      return { ok: false, message: `Cannot add location: ID '${id}' must be 'L' followed by digits.` };
    }
    if (!name) {
      return { ok: false, message: 'Cannot add location: name is empty.' };
    }
    if (this.findLocation(id)) {
      return { ok: false, message: `Cannot add location: ID ${id} already exists.` };
    }
    this.locations.push({ id, name, type, edges: [] });
    return { ok: true, message: `Location ${id} (${name}) added.` };
  }

  addPathway(rawA: string, rawB: string, distance: number): ActionResult {
    const a = rawA.trim().toUpperCase();
    const b = rawB.trim().toUpperCase();
    const la = this.findLocation(a);
    const lb = this.findLocation(b);
    if (!la) return { ok: false, message: `Cannot add pathway: location ${a} does not exist.` };
    if (!lb) return { ok: false, message: `Cannot add pathway: location ${b} does not exist.` };
    if (a === b) return { ok: false, message: 'Cannot add pathway: a location cannot connect to itself.' };
    if (!Number.isInteger(distance) || distance <= 0) {
      return { ok: false, message: 'Cannot add pathway: distance must be a positive integer.' };
    }
    if (la.edges.some((e) => e.toId === b)) {
      return { ok: false, message: `Cannot add pathway: ${a}-${b} already exists.` };
    }
    la.edges.unshift({ toId: b, distance, status: PathStatus.OPEN });
    lb.edges.unshift({ toId: a, distance, status: PathStatus.OPEN });
    return { ok: true, message: `Pathway ${a} - ${b} (${distance}) added.` };
  }

  removePathway(rawA: string, rawB: string): ActionResult {
    const a = rawA.trim().toUpperCase();
    const b = rawB.trim().toUpperCase();
    const la = this.findLocation(a);
    const lb = this.findLocation(b);
    if (!la || !lb) {
      return { ok: false, message: `Cannot remove pathway: location ${!la ? a : b} does not exist.` };
    }
    if (!la.edges.some((e) => e.toId === b)) {
      return { ok: false, message: `Cannot remove pathway: ${a}-${b} does not exist.` };
    }
    la.edges = la.edges.filter((e) => e.toId !== b);
    lb.edges = lb.edges.filter((e) => e.toId !== a);
    return { ok: true, message: `Pathway ${a} - ${b} permanently removed.` };
  }

  blockPathway(rawA: string, rawB: string): ActionResult {
    const a = rawA.trim().toUpperCase();
    const b = rawB.trim().toUpperCase();
    const st = this.getPathwayStatus(a, b);
    if (st === null) {
      return { ok: false, message: `Cannot block: pathway ${a}-${b} does not exist.` };
    }
    if (st === PathStatus.BLOCKED) {
      return { ok: false, message: `Cannot block: pathway ${a}-${b} is already blocked.` };
    }
    this.setStatusBothWays(a, b, PathStatus.BLOCKED);
    return { ok: true, message: `Pathway ${a} - ${b} is now BLOCKED.` };
  }

  reopenPathway(rawA: string, rawB: string): ActionResult {
    const a = rawA.trim().toUpperCase();
    const b = rawB.trim().toUpperCase();
    const st = this.getPathwayStatus(a, b);
    if (st === null) {
      return { ok: false, message: `Cannot reopen: pathway ${a}-${b} does not exist.` };
    }
    if (st === PathStatus.OPEN) {
      return { ok: false, message: `Cannot reopen: pathway ${a}-${b} is not blocked.` };
    }
    this.setStatusBothWays(a, b, PathStatus.OPEN);
    return { ok: true, message: `Pathway ${a} - ${b} reopened to OPEN.` };
  }

  private setStatusBothWays(a: string, b: string, status: PathStatus): boolean {
    const la = this.findLocation(a);
    const lb = this.findLocation(b);
    const ab = la?.edges.find((e) => e.toId === b);
    const ba = lb?.edges.find((e) => e.toId === a);
    if (!ab || !ba) return false;
    ab.status = status;
    ba.status = status;
    return true;
  }

  // BFS reachability ignoring BLOCKED pathways
  isConnected(rawFrom: string, rawTo: string): { ok: boolean; connected: boolean; message: string } {
    const from = rawFrom.trim().toUpperCase();
    const to = rawTo.trim().toUpperCase();
    if (!this.findLocation(from)) {
      return { ok: false, connected: false, message: `Start location ${from} does not exist.` };
    }
    if (!this.findLocation(to)) {
      return { ok: false, connected: false, message: `End location ${to} does not exist.` };
    }
    if (from === to) {
      return { ok: true, connected: true, message: `${from} and ${to} are connected (same node).` };
    }

    const visited = new Set<string>([from]);
    const queue: string[] = [from];
    while (queue.length > 0) {
      const uId = queue.shift()!;
      const u = this.findLocation(uId);
      if (!u) continue;
      for (const e of u.edges) {
        if (e.status === PathStatus.BLOCKED) continue;
        if (visited.has(e.toId)) continue;
        if (e.toId === to) {
          return {
            ok: true,
            connected: true,
            message: `${from} and ${to} are connected (using OPEN pathways only).`,
          };
        }
        visited.add(e.toId);
        queue.push(e.toId);
      }
    }
    return {
      ok: true,
      connected: false,
      message: `${from} and ${to} are NOT connected.`,
    };
  }

  private runDijkstra(startId: string, targetId: string | null): Map<string, DijkstraScratch> {
    const scratch = new Map<string, DijkstraScratch>();
    for (const loc of this.locations) {
      scratch.set(loc.id, { dist: Infinity, hops: Infinity, done: false, prev: null });
    }
    const startState = scratch.get(startId);
    if (!startState) return scratch;
    startState.dist = 0;
    startState.hops = 1;

    while (true) {
      let bestId: string | null = null;
      let bestState: DijkstraScratch | null = null;
      for (const loc of this.locations) {
        const st = scratch.get(loc.id)!;
        if (st.done || st.dist === Infinity) continue;
        if (
          !bestState ||
          st.dist < bestState.dist ||
          (st.dist === bestState.dist && st.hops < bestState.hops) ||
          (st.dist === bestState.dist && st.hops === bestState.hops && compareIds(loc.id, bestId!) < 0)
        ) {
          bestId = loc.id;
          bestState = st;
        }
      }
      if (!bestId || !bestState) break;
      bestState.done = true;
      if (targetId && bestId === targetId) break;

      const uLoc = this.findLocation(bestId)!;
      for (const e of uLoc.edges) {
        if (e.status === PathStatus.BLOCKED) continue;
        const vState = scratch.get(e.toId);
        if (!vState || vState.done) continue;
        const newDist = bestState.dist + e.distance;
        const newHops = bestState.hops + 1;
        if (newDist < vState.dist || (newDist === vState.dist && newHops < vState.hops)) {
          vState.dist = newDist;
          vState.hops = newHops;
          vState.prev = bestId;
        }
      }
    }
    return scratch;
  }

  shortestRoute(rawFrom: string, rawTo: string): Route | null {
    const from = rawFrom.trim().toUpperCase();
    const to = rawTo.trim().toUpperCase();
    if (!this.findLocation(from) || !this.findLocation(to)) return null;

    const scratch = this.runDijkstra(from, to);
    const targetState = scratch.get(to);
    if (!targetState || targetState.dist === Infinity) return null;

    const stops: string[] = [];
    let cur: string | null = to;
    while (cur !== null) {
      stops.unshift(cur);
      cur = scratch.get(cur)?.prev ?? null;
    }
    return { stops, totalDistance: targetState.dist };
  }

  shortestDistance(from: string, to: string): number {
    const route = this.shortestRoute(from, to);
    return route ? route.totalDistance : NO_ROUTE;
  }

  findNearestOfType(from: string, type: LocationType): { id: string; dist: number } | null {
    if (!this.findLocation(from)) return null;
    const scratch = this.runDijkstra(from, null);
    let bestId: string | null = null;
    let bestDist = Infinity;

    for (const loc of this.locations) {
      if (loc.type !== type) continue;
      const st = scratch.get(loc.id);
      if (!st || st.dist === Infinity) continue;
      if (
        bestId === null ||
        st.dist < bestDist ||
        (st.dist === bestDist && compareIds(loc.id, bestId) < 0)
      ) {
        bestId = loc.id;
        bestDist = st.dist;
      }
    }
    return bestId !== null ? { id: bestId, dist: bestDist } : null;
  }

  isRouteOpen(route: Route | null): boolean {
    if (!route || route.stops.length === 0) return false;
    for (let i = 0; i < route.stops.length - 1; i++) {
      const st = this.getPathwayStatus(route.stops[i], route.stops[i + 1]);
      if (st !== PathStatus.OPEN) return false;
    }
    return true;
  }

  getUniquePathways(): Array<{ a: string; b: string; distance: number; status: PathStatus }> {
    const seen = new Set<string>();
    const list: Array<{ a: string; b: string; distance: number; status: PathStatus }> = [];
    for (const loc of this.locations) {
      for (const edge of loc.edges) {
        const key = compareIds(loc.id, edge.toId) < 0 ? `${loc.id}-${edge.toId}` : `${edge.toId}-${loc.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const [a, b] = compareIds(loc.id, edge.toId) < 0 ? [loc.id, edge.toId] : [edge.toId, loc.id];
        list.push({ a, b, distance: edge.distance, status: edge.status });
      }
    }
    return list;
  }
}

export class RackRegistry {
  private racks: RackLocMapping[] = [];

  clear(): void {
    this.racks = [];
  }

  getAll(): RackLocMapping[] {
    return this.racks;
  }

  rackExists(rackId: string): boolean {
    return this.racks.some((r) => r.rackId === rackId);
  }

  getLocationOfRack(rackId: string): string | null {
    return this.racks.find((r) => r.rackId === rackId)?.locationId ?? null;
  }

  loadRacks(
    content: string,
    graph: Graph,
    fileName = 'racks.txt',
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
      const rackId = (parts[0] ?? '').toUpperCase();
      const locId = (parts[1] ?? '').toUpperCase();
      let reason = '';

      if (parts.length !== 2) {
        reason = `expected 2 fields (RackID,LocationID) but found ${parts.length}`;
      } else if (!isValidId(rackId, 'RK')) {
        reason = `invalid rack ID '${parts[0]}' (must be RK + digits)`;
      } else if (this.rackExists(rackId)) {
        reason = `duplicate rack ID ${rackId}`;
      } else if (!graph.locationExists(locId)) {
        reason = `location ${locId} does not exist`;
      } else if (graph.getLocationType(locId) !== LocationType.RACK) {
        reason = `location ${locId} is not of type RACK`;
      }

      if (reason) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: ${reason}`);
        rejected++;
        return;
      }

      this.racks.push({ rackId, locationId: locId });
      loaded++;
    });

    onLog?.('info', `${fileName}: ${loaded} rack(s) loaded, ${rejected} line(s) rejected.`);
    return { loaded, rejected };
  }
}
