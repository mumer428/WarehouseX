import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Play,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { nextUndoneTrip } from '../engine/plannerExecutor';
import { Order, OrderStatus, PickingPlan, SAFETY_RESERVE, Trip } from '../engine/types';
import { WarehouseEngine } from '../engine/warehouseEngine';

interface Props {
  engine: WarehouseEngine;
  onAction: (ok: boolean, module: string, msg: string) => void;
}

const TripCard: React.FC<{ trip: Trip; engine: WarehouseEngine }> = ({ trip, engine }) => {
  // Group consecutive stops at the same rack just like PickingPlan::display()
  const rackGroups: Array<{ rackId: string; stops: Trip['stops']; legIdx: number }> = [];
  let legIdx = 0;
  let i = 0;
  while (i < trip.stops.length) {
    const rackId = trip.stops[i].rackId;
    const stops: Trip['stops'] = [];
    while (i < trip.stops.length && trip.stops[i].rackId === rackId) {
      stops.push(trip.stops[i]);
      i++;
    }
    rackGroups.push({ rackId, stops, legIdx });
    legIdx++;
  }
  const finalLeg = trip.legs[legIdx];

  return (
    <div
      className={`p-3 rounded-md border text-xs space-y-2 ${
        trip.done ? 'bg-emerald-50/50 border-emerald-200' : 'bg-slate-50 border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono font-bold text-slate-900">Trip {trip.tripNo}</span>
          <span className="font-mono text-slate-500">Start: {trip.startLoc}</span>
          {trip.done && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono text-[10px] font-semibold">
              [DONE]
            </span>
          )}
        </div>
        <div className="font-mono text-slate-600">
          {trip.totalDistance} units • {trip.totalWeight.toFixed(1)} kg •{' '}
          <span className="font-semibold text-slate-900">{trip.batteryUse.toFixed(1)}%</span> bat
        </div>
      </div>

      <div className="space-y-1.5 pl-2 border-l-2 border-slate-200">
        {rackGroups.map((grp, idx) => {
          const leg = trip.legs[grp.legIdx];
          const routeOpen = leg ? engine.graph.isRouteOpen(leg.route) : false;
          return (
            <div key={`${grp.rackId}-${idx}`} className="space-y-0.5">
              <div className="font-semibold text-slate-800">Visit Rack {grp.rackId}</div>
              {leg && (
                <div
                  className={`font-mono text-[11px] ${
                    routeOpen ? 'text-slate-600' : 'text-rose-700 font-semibold'
                  }`}
                >
                  Route:{' '}
                  {leg.route.stops.length <= 1
                    ? `already at ${leg.route.stops[0] ?? '?'} (0 units)`
                    : `${leg.route.stops.join(' -> ')} (${leg.route.totalDistance} units)`}
                  {!routeOpen && ' [BLOCKED]'}
                </div>
              )}
              {grp.stops.map((s, sIdx) => (
                <div key={`${s.productId}-${sIdx}`} className="font-mono text-slate-700 pl-2">
                  • Collect {s.productId}: {s.qty} units{' '}
                  {s.collected && <span className="text-emerald-700 font-semibold">(collected)</span>}
                </div>
              ))}
            </div>
          );
        })}

        <div className="space-y-0.5 pt-0.5">
          <div className="font-semibold text-emerald-800">
            Destination: Packing Station {trip.packingId}
          </div>
          {finalLeg && (
            <div
              className={`font-mono text-[11px] ${
                engine.graph.isRouteOpen(finalLeg.route)
                  ? 'text-slate-600'
                  : 'text-rose-700 font-semibold'
              }`}
            >
              Route: {finalLeg.route.stops.join(' -> ')} ({finalLeg.route.totalDistance} units)
              {!engine.graph.isRouteOpen(finalLeg.route) && ' [BLOCKED]'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const PlanningExecutionModule: React.FC<Props> = ({ engine, onAction }) => {
  const assignedPlans = engine.plans.getAll();
  const pendingOrders = engine.orders
    .getAllOrders()
    .filter((o) => o.status === OrderStatus.PENDING);

  const [proposed, setProposed] = useState<{
    order: Order;
    plan: PickingPlan;
    notes: string[];
  } | null>(null);
  const [shortageOffer, setShortageOffer] = useState<{
    order: Order;
    notes: string[];
  } | null>(null);
  const [partialOrderId, setPartialOrderId] = useState(pendingOrders[0]?.id ?? '');
  const [selectedPlanOrderId, setSelectedPlanOrderId] = useState(assignedPlans[0]?.orderId ?? '');

  const effectivePartialOrderId = pendingOrders.some((o) => o.id === partialOrderId)
    ? partialOrderId
    : (pendingOrders[0]?.id ?? '');

  const activePlan =
    engine.plans.findByOrder(selectedPlanOrderId) ?? assignedPlans[0] ?? null;

  const handleFindNext = () => {
    setShortageOffer(null);
    const res = engine.builder.findNextProcessableOrder(engine.orders, engine.robots);
    if (res.order && res.plan) {
      setProposed({ order: res.order, plan: res.plan, notes: res.notes });
      onAction(
        true,
        'M5:Plan',
        `Proposed plan for ${res.order.id} using ${res.plan.robotId} (${res.plan.tripCount} trip(s), ${res.plan.totalDistance} units, ${res.plan.totalBattery.toFixed(1)}% battery).`
      );
      return;
    }

    setProposed(null);
    if (res.shortageOrder && !res.reason) {
      setShortageOffer({ order: res.shortageOrder, notes: res.notes });
      onAction(
        false,
        'M5:Plan',
        `Order ${res.shortageOrder.id} has a stock shortage and no later order could be planned. You may build a partial plan.`
      );
      return;
    }

    onAction(false, 'M5:Plan', res.reason || 'No order could be planned right now.');
  };

  const handlePlanPartial = (orderId: string) => {
    const order = engine.orders.findOrder(orderId);
    if (!order) {
      onAction(false, 'M5:Plan', `Order ${orderId} does not exist.`);
      return;
    }
    if (order.status !== OrderStatus.PENDING) {
      onAction(
        false,
        'M5:Plan',
        `Order ${order.id} is ${order.status}; only a Pending order can be planned.`
      );
      return;
    }
    const res = engine.builder.planPartial(order, engine.robots);
    if (!res.plan) {
      onAction(false, 'M5:Plan', `Order ${order.id} cannot be planned: ${res.reason}.`);
      return;
    }
    setShortageOffer(null);
    setProposed({
      order,
      plan: res.plan,
      notes: res.shortageNote ? [`Partial-plan shortage: ${res.shortageNote}`] : [],
    });
    onAction(
      true,
      'M5:Plan',
      `Proposed ${res.plan.partial ? 'PARTIAL ' : ''}plan for ${order.id} using ${res.plan.robotId}.`
    );
  };

  const handleConfirm = () => {
    if (!proposed) return;
    const res = engine.builder.confirmAssignment(
      proposed.order,
      proposed.plan,
      engine.robots,
      engine.orders,
      engine.plans
    );
    onAction(res.ok, 'M5:Plan', res.message);
    if (res.ok) {
      setSelectedPlanOrderId(proposed.order.id);
      setProposed(null);
    }
  };

  const handleExecuteTrip = (orderId: string) => {
    const res = engine.executor.executeTrip(orderId);
    onAction(res.ok, 'M6:Exec', res.message);
  };

  const handleRecalc = (orderId: string) => {
    const res = engine.executor.recalculateRoute(orderId);
    onAction(res.ok, 'M6:Exec', res.message);
  };

  const handleCancelAssignment = (orderId: string) => {
    const res = engine.executor.cancelAssignment(orderId);
    onAction(res.ok, 'M6:Exec', res.message);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Module 5: Plan Generator */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Module 5 — Picking Plan Builder
              </h2>
              <p className="text-xs text-slate-500">
                Strict FCFS queue scan, nearest-reachable-rack heuristic, fewest trips → distance → ID.
              </p>
            </div>
            <button
              onClick={handleFindNext}
              className="px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Find Next Order (FCFS)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="text-slate-600 font-medium">Plan Specific / Shortage Order:</span>
            <select
              value={effectivePartialOrderId}
              onChange={(e) => setPartialOrderId(e.target.value)}
              className="px-2 py-1 font-mono border border-slate-300 rounded bg-white"
            >
              {pendingOrders.length === 0 && <option value="">(no pending orders)</option>}
              {pendingOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.id} ({o.items.map((it) => `${it.productId}:${it.qty - it.delivered}`).join(';')})
                </option>
              ))}
            </select>
            <button
              disabled={!effectivePartialOrderId}
              onClick={() => handlePlanPartial(effectivePartialOrderId)}
              className="px-2.5 py-1 font-medium bg-slate-900 text-white rounded hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Build Plan (Partial OK)
            </button>
          </div>

          {shortageOffer && (
            <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs space-y-2">
              <div className="font-medium text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Order {shortageOffer.order.id} has a stock shortage and no full order can be processed.
              </div>
              {shortageOffer.notes.map((n, i) => (
                <div key={i} className="text-amber-800 font-mono text-[11px]">
                  • {n}
                </div>
              ))}
              <button
                onClick={() => handlePlanPartial(shortageOffer.order.id)}
                className="px-2.5 py-1 bg-amber-600 text-white font-medium rounded hover:bg-amber-700 cursor-pointer"
              >
                Reserve Only Available Qty for {shortageOffer.order.id}
              </button>
            </div>
          )}

          {proposed ? (
            <div className="p-3 rounded-md border-2 border-blue-200 bg-blue-50/30 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-slate-900">
                      Proposed Plan: {proposed.plan.orderId}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-mono text-[11px] font-semibold">
                      Robot {proposed.plan.robotId}
                    </span>
                    {proposed.plan.partial && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-mono text-[11px] font-semibold">
                        PARTIAL
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-600 font-mono mt-0.5">
                    {proposed.plan.tripCount} trip(s) • {proposed.plan.totalDistance} total units •{' '}
                    {proposed.plan.totalBattery.toFixed(1)}% battery (+{SAFETY_RESERVE}% reserve)
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleConfirm}
                    className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700 flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Confirm &amp; Assign
                  </button>
                  <button
                    onClick={() => setProposed(null)}
                    className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 bg-white rounded hover:bg-slate-50 cursor-pointer"
                  >
                    Discard
                  </button>
                </div>
              </div>

              {proposed.notes.length > 0 && (
                <div className="text-[11px] font-mono text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 space-y-0.5">
                  {proposed.notes.map((n, i) => (
                    <div key={i}>• {n}</div>
                  ))}
                </div>
              )}

              <div className="space-y-2 max-h-96 overflow-y-auto">
                {proposed.plan.trips.map((t) => (
                  <TripCard key={t.tripNo} trip={t} engine={engine} />
                ))}
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-400 italic py-6 text-center border border-dashed border-slate-200 rounded">
              Click &ldquo;Find Next Order (FCFS)&rdquo; or select a pending order to preview a picking plan.
            </div>
          )}
        </div>

        {/* Module 6: Assigned Plans & Execution */}
        <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <ClipboardList className="w-4 h-4 text-slate-600" />
                Module 6 — Assigned Plans &amp; Execution ({assignedPlans.length})
              </h2>
              <p className="text-xs text-slate-500">
                Validate-first trip execution, live route recalculation on blocked pathways, and assignment rollback.
              </p>
            </div>
          </div>

          {assignedPlans.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {assignedPlans.map((p) => {
                const doneCount = p.trips.filter((t) => t.done).length;
                const isSel = activePlan?.orderId === p.orderId;
                return (
                  <button
                    key={p.orderId}
                    onClick={() => setSelectedPlanOrderId(p.orderId)}
                    className={`px-2.5 py-1.5 rounded border text-xs font-mono cursor-pointer ${
                      isSel
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {p.orderId} • {p.robotId} ({doneCount}/{p.tripCount})
                  </button>
                );
              })}
            </div>
          )}

          {activePlan ? (
            <div className="space-y-3">
              {(() => {
                const robot = engine.robots.findRobot(activePlan.robotId);
                const nextTrip = nextUndoneTrip(activePlan);
                const validation =
                  robot && nextTrip ? engine.executor.validateTrip(activePlan, nextTrip, robot) : null;

                return (
                  <>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-mono font-bold text-slate-900">
                          Order {activePlan.orderId} → Robot {activePlan.robotId}
                        </div>
                        {robot && (
                          <div className="font-mono text-slate-600 mt-0.5">
                            Robot at {robot.locationId} • Battery {robot.battery.toFixed(1)}% • Cap{' '}
                            {robot.maxCapacity} kg
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          onClick={() => handleExecuteTrip(activePlan.orderId)}
                          className="px-2.5 py-1.5 font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700 flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" /> Execute Trip {nextTrip?.tripNo ?? ''}
                        </button>
                        <button
                          onClick={() => handleRecalc(activePlan.orderId)}
                          className="px-2.5 py-1.5 font-medium bg-blue-600 text-white rounded hover:bg-blue-700 flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Recalculate Route
                        </button>
                        <button
                          onClick={() => handleCancelAssignment(activePlan.orderId)}
                          className="px-2.5 py-1.5 font-medium bg-white border border-rose-300 text-rose-700 rounded hover:bg-rose-50 flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Cancel Assignment
                        </button>
                      </div>
                    </div>

                    {validation && !validation.ok && (
                      <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>Preflight blocked: {validation.reason}</span>
                      </div>
                    )}

                    <div className="space-y-2 max-h-96 overflow-y-auto">
                      {activePlan.trips.map((t) => (
                        <TripCard key={t.tripNo} trip={t} engine={engine} />
                      ))}
                    </div>
                  </>
                );
              })()}
            </div>
          ) : (
            <div className="text-xs text-slate-400 italic py-10 text-center border border-dashed border-slate-200 rounded">
              No assigned picking plans waiting for execution.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
