import { Graph, RackRegistry } from './graph';
import {
  findOrderItem,
  itemRemaining,
  orderHasRemaining,
  orderHeaviestRemainingUnit,
  orderIsFullyDelivered,
  orderRemainingWeight,
  OrderSystem,
} from './orderSystem';
import { ProductTree } from './productTree';
import {
  canRobotCarryUnit,
  getRobotBatteryRate,
  isRobotEligibleForOrder,
  RobotList,
} from './robotList';
import {
  ActionResult,
  EPS,
  Leg,
  LocationType,
  NO_ROUTE,
  Order,
  OrderStatus,
  PickingPlan,
  Robot,
  RobotStatus,
  SAFETY_RESERVE,
  Stop,
  Trip,
} from './types';
import { compareIds, legConsumption, oneDecimal } from './utils';

interface PlannedPick {
  productId: string;
  rackId: string;
  rackLocation: string;
  qty: number;
  unitWeight: number;
  used: boolean;
}

export class PlanRegistry {
  private plans: PickingPlan[] = [];

  clear(): void {
    this.plans = [];
  }

  getAll(): PickingPlan[] {
    return this.plans;
  }

  size(): number {
    return this.plans.length;
  }

  findByOrder(orderId: string): PickingPlan | undefined {
    return this.plans.find((p) => p.orderId === orderId);
  }

  add(plan: PickingPlan): ActionResult {
    if (!plan.orderId) return { ok: false, message: 'Cannot register a plan without an order ID.' };
    if (this.findByOrder(plan.orderId)) {
      return { ok: false, message: `Order ${plan.orderId} already has a picking plan.` };
    }
    this.plans.push(plan);
    return { ok: true, message: `Plan registered for ${plan.orderId}.` };
  }

  removeByOrder(orderId: string): boolean {
    const idx = this.plans.findIndex((p) => p.orderId === orderId);
    if (idx === -1) return false;
    this.plans.splice(idx, 1);
    return true;
  }
}

export function recomputePlanTotals(plan: PickingPlan): void {
  plan.tripCount = plan.trips.length;
  plan.totalDistance = plan.trips.reduce((sum, t) => sum + t.totalDistance, 0);
  plan.totalBattery = plan.trips.reduce((sum, t) => sum + t.batteryUse, 0);
}

export function nextUndoneTrip(plan: PickingPlan): Trip | undefined {
  return plan.trips.find((t) => !t.done);
}

export function allTripsDone(plan: PickingPlan): boolean {
  return nextUndoneTrip(plan) === undefined;
}

export class PlanBuilder {
  constructor(
    private graph: Graph,
    private tree: ProductTree,
    private racks: RackRegistry
  ) {}

  private missingProduct(o: Order): string {
    for (const it of o.items) {
      if (itemRemaining(it) > 0 && !this.tree.searchProduct(it.productId)) {
        return it.productId;
      }
    }
    return '';
  }

  hasFullStock(o: Order): { ok: boolean; reason: string } {
    for (const it of o.items) {
      const rem = itemRemaining(it);
      if (rem <= 0) continue;
      const available = this.tree.availableStock(it.productId);
      if (available < 0) {
        return { ok: false, reason: `product ${it.productId} does not exist` };
      }
      if (available < rem) {
        return {
          ok: false,
          reason: `stock shortage of ${it.productId}: need ${rem}, only ${available} available`,
        };
      }
    }
    return { ok: true, reason: '' };
  }

  private allocatePicks(
    o: Order,
    robotLoc: string,
    allowPartial: boolean
  ): { picks: PlannedPick[] | null; reason: string } {
    const picks: PlannedPick[] = [];
    for (const it of o.items) {
      const rem = itemRemaining(it);
      if (rem <= 0) continue;
      const product = this.tree.searchProduct(it.productId);
      if (!product) {
        return { picks: null, reason: `product ${it.productId} does not exist` };
      }
      const { allocations, shortfall } = this.tree.allocateStock(
        it.productId,
        rem,
        robotLoc,
        this.graph,
        this.racks
      );
      if (shortfall > 0 && !allowPartial) {
        return {
          picks: null,
          reason: `product ${it.productId} cannot be fully supplied: ${shortfall} unit(s) are missing or on racks that cannot be reached`,
        };
      }
      for (const a of allocations) {
        const loc = this.racks.getLocationOfRack(a.rackId);
        if (!loc) continue;
        picks.push({
          productId: it.productId,
          rackId: a.rackId,
          rackLocation: loc,
          qty: a.qty,
          unitWeight: product.unitWeight,
          used: false,
        });
      }
    }
    if (picks.length === 0) {
      return { picks: null, reason: 'nothing can be picked: no available stock can be reached' };
    }
    return { picks, reason: '' };
  }

  private nextNearestPick(picks: PlannedPick[], current: string): PlannedPick | null {
    let best: PlannedPick | null = null;
    let bestDist = 0;

    for (const p of picks) {
      if (p.used || p.qty <= 0) continue;
      const d = this.graph.shortestDistance(current, p.rackLocation);
      if (d === NO_ROUTE) continue;

      let better = false;
      if (!best) better = true;
      else if (d !== bestDist) better = d < bestDist;
      else {
        const c = compareIds(p.rackId, best.rackId);
        better = c !== 0 ? c < 0 : compareIds(p.productId, best.productId) < 0;
      }
      if (better) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  private nextPickAtRack(picks: PlannedPick[], rackId: string): PlannedPick | null {
    let best: PlannedPick | null = null;
    for (const p of picks) {
      if (p.used || p.qty <= 0 || p.rackId !== rackId) continue;
      if (!best || compareIds(p.productId, best.productId) < 0) {
        best = p;
      }
    }
    return best;
  }

  private buildNextTrip(
    picks: PlannedPick[],
    robot: Robot,
    startLoc: string,
    tripNo: number
  ): { trip: Trip | null; endLoc: string; reason: string } {
    const trip: Trip = {
      tripNo,
      startLoc,
      stops: [],
      legs: [],
      packingId: '',
      totalDistance: 0,
      totalWeight: 0,
      batteryUse: 0,
      done: false,
    };

    let capacityLeft = robot.maxCapacity;
    let current = startLoc;
    let lastRackLoc = startLoc;
    let closeTrip = false;

    while (!closeTrip) {
      const nearest = this.nextNearestPick(picks, current);
      if (!nearest) {
        if (trip.stops.length === 0 && picks.some((p) => !p.used && p.qty > 0)) {
          const remPick = picks.find((p) => !p.used && p.qty > 0)!;
          return {
            trip: null,
            endLoc: '',
            reason: `rack ${remPick.rackId} (${remPick.rackLocation}) cannot be reached from ${current}`,
          };
        }
        break;
      }

      const rackId = nearest.rackId;
      const rackLoc = nearest.rackLocation;

      while (!closeTrip) {
        const q = this.nextPickAtRack(picks, rackId);
        if (!q) break;
        const unitsFit = Math.floor((capacityLeft + EPS) / q.unitWeight);
        const take = Math.min(unitsFit, q.qty);
        if (take <= 0) {
          if (trip.stops.length === 0) {
            return {
              trip: null,
              endLoc: '',
              reason: `robot ${robot.id} cannot carry even one unit of ${q.productId} (${oneDecimal(q.unitWeight)} kg, capacity ${oneDecimal(robot.maxCapacity)} kg)`,
            };
          }
          closeTrip = true;
          break;
        }

        trip.stops.push({
          rackId,
          rackLocation: rackLoc,
          productId: q.productId,
          qty: take,
          collected: false,
        });

        capacityLeft -= take * q.unitWeight;
        trip.totalWeight += take * q.unitWeight;
        lastRackLoc = rackLoc;
        q.qty -= take;
        if (q.qty === 0) {
          q.used = true;
        } else {
          closeTrip = true;
        }
      }

      if (!closeTrip) current = rackLoc;
    }

    if (trip.stops.length === 0) {
      return { trip: null, endLoc: '', reason: `no pickup could be planned for trip ${tripNo}` };
    }

    const nearestPacking = this.graph.findNearestOfType(lastRackLoc, LocationType.PACKING);
    if (!nearestPacking) {
      return {
        trip: null,
        endLoc: '',
        reason: `no packing station can be reached from ${lastRackLoc}`,
      };
    }

    trip.packingId = nearestPacking.id;
    return { trip, endLoc: nearestPacking.id, reason: '' };
  }

  private fillTripLegs(trip: Trip, robot: Robot, startLoc: string): boolean {
    let carried = 0;
    let distance = 0;
    let battery = 0;
    let current = startLoc;
    const rate = getRobotBatteryRate(robot.type);

    let i = 0;
    while (i < trip.stops.length) {
      const rackId = trip.stops[i].rackId;
      const rackLoc = trip.stops[i].rackLocation;
      const route = this.graph.shortestRoute(current, rackLoc);
      if (!route) return false;

      trip.legs.push({ route, weightCarried: carried });
      distance += route.totalDistance;
      battery += legConsumption(route.totalDistance, rate, carried, robot.maxCapacity);

      while (i < trip.stops.length && trip.stops[i].rackId === rackId) {
        const p = this.tree.searchProduct(trip.stops[i].productId);
        if (p) carried += trip.stops[i].qty * p.unitWeight;
        i++;
      }
      current = rackLoc;
    }

    const lastRoute = this.graph.shortestRoute(current, trip.packingId);
    if (!lastRoute) return false;
    trip.legs.push({ route: lastRoute, weightCarried: carried });
    distance += lastRoute.totalDistance;
    battery += legConsumption(lastRoute.totalDistance, rate, carried, robot.maxCapacity);

    trip.totalDistance = distance;
    trip.totalWeight = carried;
    trip.batteryUse = battery;
    return true;
  }

  isFeasible(plan: PickingPlan, robot: Robot): boolean {
    return robot.battery + EPS >= plan.totalBattery + SAFETY_RESERVE;
  }

  isBetterPlan(a: PickingPlan, b: PickingPlan): boolean {
    if (a.tripCount !== b.tripCount) return a.tripCount < b.tripCount;
    if (a.totalDistance !== b.totalDistance) return a.totalDistance < b.totalDistance;
    return compareIds(a.robotId, b.robotId) < 0;
  }

  buildPlanForRobot(
    o: Order,
    robot: Robot,
    allowPartial: boolean
  ): { plan: PickingPlan | null; reason: string } {
    const { picks, reason } = this.allocatePicks(o, robot.locationId, allowPartial);
    if (!picks) return { plan: null, reason };

    const plan: PickingPlan = {
      orderId: o.id,
      robotId: robot.id,
      partial: allowPartial,
      trips: [],
      tripCount: 0,
      totalDistance: 0,
      totalBattery: 0,
    };

    let current = robot.locationId;
    let tripNo = 1;
    while (picks.some((p) => !p.used && p.qty > 0)) {
      const nextTripRes = this.buildNextTrip(picks, robot, current, tripNo);
      if (!nextTripRes.trip) {
        return { plan: null, reason: nextTripRes.reason };
      }
      if (!this.fillTripLegs(nextTripRes.trip, robot, current)) {
        return {
          plan: null,
          reason: `no route exists for trip ${tripNo} of robot ${robot.id} (a pathway may be blocked)`,
        };
      }
      plan.trips.push(nextTripRes.trip);
      current = nextTripRes.endLoc;
      tripNo++;
    }

    recomputePlanTotals(plan);
    return { plan, reason: '' };
  }

  selectBestPlan(
    o: Order,
    robots: RobotList,
    allowPartial: boolean
  ): { plan: PickingPlan | null; reason: string } {
    const totalWeight = orderRemainingWeight(o, this.tree);
    const heaviest = orderHeaviestRemainingUnit(o, this.tree);

    let best: PickingPlan | null = null;
    let availableCount = 0;
    let eligibleCount = 0;
    let canCarryCount = 0;
    let buildFailure = '';
    let bestTooWeak: PickingPlan | null = null;
    let batteryRobot = '';
    let bestTooWeakBattery = 0;

    for (const r of robots.getAll()) {
      if (r.status !== RobotStatus.AVAILABLE) continue;
      availableCount++;
      if (!isRobotEligibleForOrder(r.type, totalWeight, heaviest)) continue;
      eligibleCount++;
      if (!canRobotCarryUnit(r, heaviest)) continue;
      canCarryCount++;

      const { plan, reason } = this.buildPlanForRobot(o, r, allowPartial);
      if (!plan) {
        if (!buildFailure) buildFailure = reason;
        continue;
      }

      if (!this.isFeasible(plan, r)) {
        if (!bestTooWeak || this.isBetterPlan(plan, bestTooWeak)) {
          bestTooWeak = plan;
          batteryRobot = r.id;
          bestTooWeakBattery = r.battery;
        }
        continue;
      }

      if (!best || this.isBetterPlan(plan, best)) {
        best = plan;
      }
    }

    if (best) {
      return { plan: best, reason: '' };
    }

    if (availableCount === 0) {
      return {
        plan: null,
        reason: 'no robot is available (every robot is assigned, charging, waiting for charging or unavailable)',
      };
    }
    if (eligibleCount === 0) {
      return {
        plan: null,
        reason: `no available robot is allowed to carry this order (total ${oneDecimal(totalWeight)} kg, heaviest unit ${oneDecimal(heaviest)} kg)`,
      };
    }
    if (canCarryCount === 0) {
      return {
        plan: null,
        reason: `no eligible robot can carry the heaviest single unit (${oneDecimal(heaviest)} kg): capacity too small`,
      };
    }
    if (bestTooWeak) {
      return {
        plan: null,
        reason: `not enough battery: robot ${batteryRobot} has ${oneDecimal(bestTooWeakBattery)}% but its plan needs ${oneDecimal(bestTooWeak.totalBattery)}% plus the ${oneDecimal(SAFETY_RESERVE)}% safety reserve. Suggest charging ${batteryRobot}`,
      };
    }
    return { plan: null, reason: buildFailure || 'no plan could be built for this order' };
  }

  findNextProcessableOrder(
    os: OrderSystem,
    robots: RobotList
  ): {
    order: Order | null;
    plan: PickingPlan | null;
    shortageOrder: Order | null;
    reason: string;
    notes: string[];
  } {
    const notes: string[] = [];
    let shortageOrder: Order | null = null;

    if (os.queue.isEmpty()) {
      return {
        order: null,
        plan: null,
        shortageOrder: null,
        reason: 'The order queue is empty.',
        notes,
      };
    }

    for (const o of os.queue.getAll()) {
      if (!orderHasRemaining(o)) {
        notes.push(`Order ${o.id} skipped: nothing left to deliver.`);
        continue;
      }
      const missing = this.missingProduct(o);
      if (missing) {
        notes.push(`Order ${o.id} skipped: product ${missing} does not exist.`);
        continue;
      }
      const stockCheck = this.hasFullStock(o);
      if (!stockCheck.ok) {
        notes.push(`Order ${o.id} skipped: ${stockCheck.reason} (it keeps its place in the queue).`);
        if (!shortageOrder) shortageOrder = o;
        continue;
      }

      const { plan, reason } = this.selectBestPlan(o, robots, false);
      if (plan) {
        return { order: o, plan, shortageOrder, reason: '', notes };
      }

      notes.push(`Order ${o.id} cannot be planned: ${reason}.`);
      return { order: null, plan: null, shortageOrder, reason, notes };
    }

    return {
      order: null,
      plan: null,
      shortageOrder,
      reason: shortageOrder ? '' : 'No eligible pending order could be planned.',
      notes,
    };
  }

  planPartial(
    o: Order,
    robots: RobotList
  ): { plan: PickingPlan | null; reason: string; shortageNote: string } {
    if (!orderHasRemaining(o)) {
      return { plan: null, reason: 'the order has nothing left to deliver', shortageNote: '' };
    }
    const missing = this.missingProduct(o);
    if (missing) {
      return { plan: null, reason: `product ${missing} does not exist`, shortageNote: '' };
    }
    let availableUnits = 0;
    for (const it of o.items) {
      if (itemRemaining(it) <= 0) continue;
      const a = this.tree.availableStock(it.productId);
      if (a > 0) availableUnits += a;
    }
    if (availableUnits === 0) {
      return {
        plan: null,
        reason: 'nothing is available: no product of this order has available stock',
        shortageNote: '',
      };
    }

    const stockCheck = this.hasFullStock(o);
    const shortage = !stockCheck.ok;
    const { plan, reason } = this.selectBestPlan(o, robots, shortage);
    if (!plan) {
      return { plan: null, reason: reason || stockCheck.reason, shortageNote: '' };
    }
    return {
      plan,
      reason: '',
      shortageNote: shortage ? stockCheck.reason : '',
    };
  }

  reservePlan(p: PickingPlan): boolean {
    for (const t of p.trips) {
      for (const s of t.stops) {
        if (s.collected) continue;
        const res = this.tree.reserveStock(s.productId, s.rackId, s.qty, p.orderId);
        if (!res.ok) {
          this.tree.releaseOrderReservations(p.orderId);
          return false;
        }
      }
    }
    return true;
  }

  confirmAssignment(
    o: Order,
    p: PickingPlan,
    robots: RobotList,
    os: OrderSystem,
    plans: PlanRegistry
  ): ActionResult {
    if (!this.reservePlan(p)) {
      return { ok: false, message: 'Failed to reserve stock for the picking plan.' };
    }
    if (!os.setStatus(o.id, OrderStatus.RESERVED).ok) {
      this.tree.releaseOrderReservations(o.id);
      return { ok: false, message: `Order ${o.id} cannot transition to Reserved.` };
    }
    if (!robots.assignRobot(p.robotId, o.id).ok) {
      this.tree.releaseOrderReservations(o.id);
      os.setStatus(o.id, OrderStatus.PENDING);
      return { ok: false, message: `Robot ${p.robotId} cannot be assigned.` };
    }
    if (!plans.add(p).ok) {
      robots.releaseRobot(p.robotId);
      this.tree.releaseOrderReservations(o.id);
      os.setStatus(o.id, OrderStatus.PENDING);
      return { ok: false, message: `Plan registry rejected plan for ${o.id}.` };
    }
    os.setStatus(o.id, OrderStatus.ASSIGNED);
    os.queue.removeById(o.id);
    o.assignedRobotId = p.robotId;
    return {
      ok: true,
      message: `Order ${o.id} assigned to robot ${p.robotId} (${p.tripCount} trip${p.tripCount > 1 ? 's' : ''}, stock reserved).`,
    };
  }
}

export class Executor {
  constructor(
    private graph: Graph,
    private tree: ProductTree,
    private orders: OrderSystem,
    private robots: RobotList,
    private plans: PlanRegistry
  ) {}

  private buildLegsFor(
    t: Trip,
    r: Robot
  ): { ok: boolean; legs: Leg[]; distance: number; battery: number; reason: string } {
    const legs: Leg[] = [];
    let distance = 0;
    let battery = 0;
    let carried = 0;
    let current = t.startLoc;
    const rate = getRobotBatteryRate(r.type);

    let i = 0;
    while (i < t.stops.length) {
      const rackId = t.stops[i].rackId;
      const rackLoc = t.stops[i].rackLocation;
      const route = this.graph.shortestRoute(current, rackLoc);
      if (!route) {
        return {
          ok: false,
          legs: [],
          distance: 0,
          battery: 0,
          reason: `rack ${rackId} (${rackLoc}) cannot be reached from ${current}`,
        };
      }
      legs.push({ route, weightCarried: carried });
      distance += route.totalDistance;
      battery += legConsumption(route.totalDistance, rate, carried, r.maxCapacity);

      while (i < t.stops.length && t.stops[i].rackId === rackId) {
        const p = this.tree.searchProduct(t.stops[i].productId);
        if (p) carried += t.stops[i].qty * p.unitWeight;
        i++;
      }
      current = rackLoc;
    }

    const lastRoute = this.graph.shortestRoute(current, t.packingId);
    if (!lastRoute) {
      return {
        ok: false,
        legs: [],
        distance: 0,
        battery: 0,
        reason: `packing station ${t.packingId} cannot be reached from ${current}`,
      };
    }
    legs.push({ route: lastRoute, weightCarried: carried });
    distance += lastRoute.totalDistance;
    battery += legConsumption(lastRoute.totalDistance, rate, carried, r.maxCapacity);

    return { ok: true, legs, distance, battery, reason: '' };
  }

  validateTrip(p: PickingPlan, t: Trip, r: Robot): { ok: boolean; reason: string } {
    const o = this.orders.findOrder(p.orderId);
    if (!o) return { ok: false, reason: `order ${p.orderId} does not exist` };
    if (o.status === OrderStatus.CANCELLED) return { ok: false, reason: `order ${o.id} is Cancelled` };
    if (r.assignedTask !== p.orderId) {
      return { ok: false, reason: `robot ${r.id} is not assigned to order ${p.orderId}` };
    }
    if (t.done) return { ok: false, reason: `trip ${t.tripNo} was already executed` };

    for (const leg of t.legs) {
      if (!this.graph.isRouteOpen(leg.route)) {
        const from = leg.route.stops[0] ?? '?';
        const to = leg.route.stops[leg.route.stops.length - 1] ?? '?';
        return {
          ok: false,
          reason: `a pathway on the planned route ${from} -> ${to} is blocked or missing (use Recalculate Route)`,
        };
      }
    }

    if (r.battery + EPS < t.batteryUse + SAFETY_RESERVE) {
      return {
        ok: false,
        reason: `battery too low: ${oneDecimal(r.battery)}% but the trip needs ${oneDecimal(t.batteryUse)}% plus the ${oneDecimal(SAFETY_RESERVE)}% safety reserve (charge ${r.id} first)`,
      };
    }

    if (t.totalWeight > r.maxCapacity + EPS) {
      return {
        ok: false,
        reason: `the trip weighs ${oneDecimal(t.totalWeight)} kg but ${r.id} carries at most ${oneDecimal(r.maxCapacity)} kg`,
      };
    }

    for (const s of t.stops) {
      if (s.collected) continue;
      if (s.qty <= 0) return { ok: false, reason: 'the plan has a non-positive collection quantity' };
      const product = this.tree.searchProduct(s.productId);
      if (!product) return { ok: false, reason: `product ${s.productId} no longer exists` };
      const rack = product.racks.find((rk) => rk.rackId === s.rackId);
      if (!rack) return { ok: false, reason: `product ${s.productId} no longer has rack ${s.rackId}` };

      const required = t.stops
        .filter((other) => !other.collected && other.productId === s.productId && other.rackId === s.rackId)
        .reduce((acc, other) => acc + other.qty, 0);

      const rec = rack.reservations.find((res) => res.orderId === p.orderId);
      if (rack.total < required || rack.reserved < required || !rec || rec.qty < required) {
        return {
          ok: false,
          reason: `the reserved stock is gone: ${s.productId} on rack ${s.rackId} needs ${required} but only ${rec?.qty ?? 0} is reserved`,
        };
      }
      const item = findOrderItem(o, s.productId);
      if (!item || itemRemaining(item) < required) {
        return {
          ok: false,
          reason: `the plan exceeds the remaining quantity of ${s.productId} in order ${p.orderId}`,
        };
      }
    }

    if (r.locationId !== t.startLoc) {
      return {
        ok: false,
        reason: `robot ${r.id} is at ${r.locationId} but the trip starts at ${t.startLoc}`,
      };
    }

    return { ok: true, reason: '' };
  }

  executeTrip(orderId: string): ActionResult<{ completedPlan: boolean; needsCharging: boolean }> {
    const p = this.plans.findByOrder(orderId);
    if (!p) return { ok: false, message: `Order ${orderId} has no assigned plan.` };
    const t = nextUndoneTrip(p);
    if (!t) return { ok: false, message: 'Every trip of this plan has already been executed.' };
    const r = this.robots.findRobot(p.robotId);
    const o = this.orders.findOrder(p.orderId);
    if (!r || !o) {
      return { ok: false, message: `Trip ${t.tripNo} cannot be executed: robot or order missing.` };
    }

    const check = this.validateTrip(p, t, r);
    if (!check.ok) {
      return {
        ok: false,
        message: `Trip ${t.tripNo} cannot be executed: ${check.reason}. Nothing was changed.`,
      };
    }

    for (const s of t.stops) {
      if (s.collected) continue;
      if (!this.tree.collectStock(s.productId, s.rackId, s.qty, p.orderId)) {
        return { ok: false, message: `Unexpected collection failure on ${s.productId} @ ${s.rackId}.` };
      }
      s.collected = true;
      const item = findOrderItem(o, s.productId)!;
      item.delivered += s.qty;
    }

    r.battery = Math.max(0, Math.min(100, r.battery - t.batteryUse));
    r.locationId = t.packingId;
    t.done = true;

    const lastTrip = allTripsDone(p);
    if (orderIsFullyDelivered(o)) {
      this.orders.setStatus(o.id, OrderStatus.COMPLETED);
    } else if (o.status === OrderStatus.ASSIGNED) {
      this.orders.setStatus(o.id, OrderStatus.PARTIAL);
    }

    let needsCharging = false;
    if (lastTrip) {
      const rel = this.robots.releaseRobot(r.id);
      needsCharging = rel.data?.needsCharging ?? false;
      o.assignedRobotId = '';
      this.plans.removeByOrder(o.id);
    }

    return {
      ok: true,
      message: `Trip ${t.tripNo} executed: ${oneDecimal(t.totalWeight)} kg delivered to ${t.packingId} (${t.totalDistance} units, ${oneDecimal(t.batteryUse)}% battery). Robot ${r.id} now at ${r.locationId} (${oneDecimal(r.battery)}%). Order ${o.id} is ${o.status}.`,
      data: { completedPlan: lastTrip, needsCharging },
    };
  }

  recalculateRoute(orderId: string): ActionResult {
    const p = this.plans.findByOrder(orderId);
    if (!p) return { ok: false, message: 'There is no plan to recalculate.' };
    const r = this.robots.findRobot(p.robotId);
    if (!r) return { ok: false, message: `Cannot recalculate: robot ${p.robotId} no longer exists.` };
    if (!nextUndoneTrip(p)) {
      return { ok: false, message: 'Every trip is already executed; nothing to recalculate.' };
    }

    const newResults: Array<{ trip: Trip; legs: Leg[]; distance: number; battery: number }> = [];
    for (const t of p.trips) {
      if (t.done) continue;
      const res = this.buildLegsFor(t, r);
      if (!res.ok) {
        return {
          ok: false,
          message: `Trip ${t.tripNo} cannot be routed any more: ${res.reason}. Plan unchanged; use Cancel Assignment to replan.`,
        };
      }
      newResults.push({ trip: t, legs: res.legs, distance: res.distance, battery: res.battery });
    }

    const diffs: string[] = [];
    for (const item of newResults) {
      diffs.push(
        `Trip ${item.trip.tripNo}: dist ${item.trip.totalDistance}->${item.distance}, bat ${oneDecimal(item.trip.batteryUse)}%->${oneDecimal(item.battery)}%`
      );
      item.trip.legs = item.legs;
      item.trip.totalDistance = item.distance;
      item.trip.batteryUse = item.battery;
    }
    recomputePlanTotals(p);

    return { ok: true, message: `Routes recalculated (${diffs.join('; ')}).` };
  }

  cancelAssignment(orderId: string): ActionResult {
    const p = this.plans.findByOrder(orderId);
    if (!p) return { ok: false, message: 'There is no plan to cancel.' };
    const o = this.orders.findOrder(p.orderId);
    if (!o) return { ok: false, message: `Order ${p.orderId} does not exist.` };

    const released = this.tree.releaseOrderReservations(o.id);
    this.robots.releaseRobot(p.robotId);
    o.assignedRobotId = '';
    this.orders.setStatus(o.id, OrderStatus.PENDING);
    if (!this.orders.queue.contains(o.id)) {
      this.orders.queue.enqueueFront(o);
    }
    this.plans.removeByOrder(o.id);

    return {
      ok: true,
      message: `Assignment of order ${o.id} cancelled: ${released} reserved unit(s) released, robot ${p.robotId} freed, order returned to FRONT of queue.`,
    };
  }
}
