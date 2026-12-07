import React, { useState } from 'react';
import { AlertTriangle, BatteryCharging, CheckCircle2, Clock, Plus, XCircle } from 'lucide-react';
import { LOW_BATTERY, RobotStatus } from '../engine/types';
import { WarehouseEngine } from '../engine/warehouseEngine';

interface Props {
  engine: WarehouseEngine;
  onAction: (ok: boolean, module: string, msg: string) => void;
}

export const ChargingModule: React.FC<Props> = ({ engine, onAction }) => {
  const stations = engine.chargers.getAll();
  const robots = engine.robots.getAll();
  const lowBatRobots = engine.chargers.getRobotsNeedingCharge(engine.robots);

  const [selectedRobotId, setSelectedRobotId] = useState(robots[0]?.id ?? 'RB05');
  const [queueStationId, setQueueStationId] = useState(stations[0]?.id ?? 'C01');

  const selectedRobot = engine.robots.findRobot(selectedRobotId);

  const handleRequestCharging = (robotId: string) => {
    const r = engine.robots.findRobot(robotId);
    if (!r) return;
    const res = engine.chargers.requestCharging(engine.graph, r);
    onAction(res.ok, 'M7:Chargers', res.message);
  };

  const handleFindStation = () => {
    if (!selectedRobot) return;
    const found = engine.chargers.findStationForRobot(engine.graph, selectedRobot);
    if (!found) {
      onAction(
        false,
        'M7:Chargers',
        `${selectedRobot.id} cannot reach any charging station (no open route or insufficient battery).`
      );
      return;
    }
    onAction(
      true,
      'M7:Chargers',
      `Best station for ${selectedRobot.id}: ${found.station.id} at ${found.station.locationId} (distance ${found.distance}u, ${
        found.freeSlot ? 'free slot available' : 'slots full — queue will be used'
      }).`
    );
  };

  const handleAddToQueue = () => {
    if (!selectedRobot) return;
    const res = engine.chargers.addToQueue(queueStationId, selectedRobot);
    onAction(res.ok, 'M7:Chargers', res.message);
  };

  const handleCompleteCharging = (robotId: string) => {
    const res = engine.chargers.completeCharging(robotId, engine.robots);
    onAction(res.ok, 'M7:Chargers', res.message);
  };

  const handleRemoveFromQueue = (robotId: string) => {
    const res = engine.chargers.removeFromQueue(robotId, engine.robots);
    onAction(res.ok, 'M7:Chargers', res.message);
  };

  return (
    <div className="space-y-4">
      {lowBatRobots.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-rose-900 font-medium">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              Robots needing charging (&lt; {LOW_BATTERY}%):{' '}
              <span className="font-mono">
                {lowBatRobots.map((r) => `${r.id} (${r.battery.toFixed(1)}%, ${r.status})`).join(', ')}
              </span>
            </span>
          </div>
          <div className="flex gap-1.5">
            {lowBatRobots
              .filter((r) => r.status === RobotStatus.AVAILABLE)
              .map((r) => (
                <button
                  key={r.id}
                  onClick={() => handleRequestCharging(r.id)}
                  className="px-2.5 py-1 bg-rose-600 text-white rounded font-medium hover:bg-rose-700 cursor-pointer"
                >
                  Charge {r.id}
                </button>
              ))}
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs flex flex-wrap items-center gap-3 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
          <BatteryCharging className="w-4 h-4 text-amber-600" />
          Dispatch Robot to Charging:
        </div>
        <select
          value={selectedRobotId}
          onChange={(e) => setSelectedRobotId(e.target.value)}
          className="px-2.5 py-1.5 font-mono border border-slate-300 rounded bg-white"
        >
          {robots.map((r) => (
            <option key={r.id} value={r.id}>
              {r.id} ({r.battery.toFixed(1)}%, {r.status}, @{r.locationId})
            </option>
          ))}
        </select>
        <button
          onClick={() => handleRequestCharging(selectedRobotId)}
          className="px-3 py-1.5 font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
        >
          Start / Auto-Queue Charging
        </button>
        <button
          onClick={handleFindStation}
          className="px-3 py-1.5 font-medium border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
        >
          Find Nearest Station
        </button>
        <div className="flex items-center gap-1.5 ml-auto">
          <select
            value={queueStationId}
            onChange={(e) => setQueueStationId(e.target.value)}
            className="px-2 py-1.5 font-mono border border-slate-300 rounded bg-white"
          >
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} ({s.locationId})
              </option>
            ))}
          </select>
          <button
            onClick={handleAddToQueue}
            className="px-2.5 py-1.5 font-medium border border-amber-300 bg-amber-50 text-amber-900 rounded hover:bg-amber-100 flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Join Full Queue
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {stations.map((st) => {
          const free = engine.chargers.freeSlotCount(st);
          return (
            <div
              key={st.id}
              className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-mono font-bold text-base text-slate-900">{st.id}</span>
                  <span className="ml-2 font-mono text-slate-500">Location {st.locationId}</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-mono font-medium border ${
                    free > 0
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {free}/{st.totalSlots} free slots
                </span>
              </div>

              <div className="space-y-2">
                <div className="font-medium text-slate-700">Charging Slots</div>
                {st.slots.map((robotId, idx) => {
                  const r = robotId ? engine.robots.findRobot(robotId) : null;
                  return (
                    <div
                      key={idx}
                      className={`p-2.5 rounded border flex items-center justify-between ${
                        robotId
                          ? 'bg-indigo-50/70 border-indigo-200'
                          : 'bg-slate-50 border-slate-200 text-slate-400'
                      }`}
                    >
                      <div className="font-mono">
                        <span className="font-semibold text-slate-700 mr-2">Slot {idx + 1}:</span>
                        {robotId ? (
                          <span className="font-bold text-indigo-900">
                            {robotId} ({r ? `${r.battery.toFixed(1)}%` : ''})
                          </span>
                        ) : (
                          <span>(free)</span>
                        )}
                      </div>
                      {robotId && (
                        <button
                          onClick={() => handleCompleteCharging(robotId)}
                          className="px-2.5 py-1 bg-emerald-600 text-white rounded font-medium hover:bg-emerald-700 flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Complete (100%)
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <div className="font-medium text-slate-700 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  FIFO Waiting Queue ({st.waiting.length})
                </div>
                {st.waiting.length === 0 ? (
                  <div className="font-mono text-slate-400 italic">Front → NULL</div>
                ) : (
                  <div className="space-y-1">
                    {st.waiting.map((rid, qIdx) => (
                      <div
                        key={rid}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded bg-amber-50 border border-amber-200 font-mono"
                      >
                        <span>
                          #{qIdx + 1} {rid}
                          {qIdx === 0 && (
                            <span className="ml-2 text-[10px] bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded">
                              NEXT IN LINE
                            </span>
                          )}
                        </span>
                        <button
                          onClick={() => handleRemoveFromQueue(rid)}
                          className="text-rose-700 hover:text-rose-900 flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
