import React, { useState } from 'react';
import { BatteryCharging, Bot, Plus, Wrench } from 'lucide-react';
import { getRobotBatteryRate, robotNeedsCharging } from '../engine/robotList';
import { RobotStatus, RobotType } from '../engine/types';
import { isValidId } from '../engine/utils';
import { WarehouseEngine } from '../engine/warehouseEngine';

interface Props {
  engine: WarehouseEngine;
  onAction: (ok: boolean, module: string, msg: string) => void;
}

const ROBOT_STATUS_STYLE: Record<RobotStatus, string> = {
  [RobotStatus.AVAILABLE]: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  [RobotStatus.ASSIGNED]: 'bg-blue-50 text-blue-800 border-blue-200',
  [RobotStatus.WAIT_CHARGE]: 'bg-amber-50 text-amber-800 border-amber-200',
  [RobotStatus.CHARGING]: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  [RobotStatus.UNAVAILABLE]: 'bg-rose-50 text-rose-800 border-rose-200',
};

export const FleetModule: React.FC<Props> = ({ engine, onAction }) => {
  const robots = engine.robots.getAll();
  const locations = engine.graph.getLocations();

  const [newId, setNewId] = useState('');
  const [newType, setNewType] = useState<RobotType>(RobotType.PICKER);
  const [newBat, setNewBat] = useState('100');
  const [newCap, setNewCap] = useState('12');
  const [newLoc, setNewLoc] = useState(locations[0]?.id ?? 'L01');

  const [batteryEdits, setBatteryEdits] = useState<Record<string, string>>({});
  const [manualTasks, setManualTasks] = useState<Record<string, string>>({});

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    const res = engine.robots.registerRobot(
      newId,
      newType,
      Number.parseFloat(newBat),
      Number.parseFloat(newCap),
      newLoc,
      engine.graph
    );
    onAction(res.ok, 'M4:Fleet', res.message);
    if (res.ok) setNewId('');
  };

  const handleMaintenance = (robotId: string, turnOn: boolean, curStatus: RobotStatus) => {
    if (turnOn && curStatus === RobotStatus.WAIT_CHARGE) {
      engine.chargers.removeFromQueue(robotId, engine.robots);
    }
    const res = engine.robots.setMaintenance(robotId, turnOn);
    if (res.ok && res.data) {
      engine.undo.recordRobotMaintenance(robotId, res.data.oldStatus);
    }
    onAction(res.ok, 'M4:Fleet', res.message);
  };

  const handleManualAssign = (robotId: string) => {
    const task = (manualTasks[robotId] ?? '').trim().toUpperCase();
    if (!isValidId(task, 'T')) {
      onAction(
        false,
        'M4:Fleet',
        'Manual task ID must be T followed by digits (e.g. T01). Orders are assigned in Planning & Execution.'
      );
      return;
    }
    const res = engine.robots.assignRobot(robotId, task);
    onAction(res.ok, 'M4:Fleet', res.message);
  };

  const handleManualRelease = (robotId: string, activeTask: string) => {
    if (activeTask && !isValidId(activeTask, 'T')) {
      onAction(
        false,
        'M4:Fleet',
        `Robot ${robotId} works on order ${activeTask}. Execute or cancel that order in Planning & Execution.`
      );
      return;
    }
    const res = engine.robots.releaseRobot(robotId);
    onAction(res.ok, 'M4:Fleet', res.message);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <div className="font-semibold text-slate-900">Picker</div>
          <div className="text-slate-500 mt-0.5">Cap ≤ 15 kg • Drain 0.20%/u • Max item 5 kg</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <div className="font-semibold text-slate-900">Carrier</div>
          <div className="text-slate-500 mt-0.5">Cap 15–30 kg • Drain 0.25%/u • No unit limit</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-3">
          <div className="font-semibold text-slate-900">HeavyDuty</div>
          <div className="text-slate-500 mt-0.5">
            Cap ≤ 60 kg • Drain 0.35%/u • Orders &gt;15 kg or item &gt;10 kg
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-3">
          {robots.map((r) => {
            const needsCharge = robotNeedsCharging(r);
            const batEdit = batteryEdits[r.id] ?? String(r.battery);
            const taskEdit = manualTasks[r.id] ?? '';
            const batColor =
              r.battery < 20 ? 'bg-rose-500' : r.battery < 50 ? 'bg-amber-500' : 'bg-emerald-500';

            return (
              <div
                key={r.id}
                className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Bot className="w-4 h-4 text-slate-600" />
                      <span className="font-mono font-bold text-sm text-slate-900">{r.id}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px]">
                        {r.type}
                      </span>
                    </div>
                    <div className="text-slate-500 mt-1 font-mono">
                      Loc: {r.locationId} • Cap: {r.maxCapacity} kg • Rate: {getRobotBatteryRate(r.type).toFixed(2)}%/u
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-medium ${ROBOT_STATUS_STYLE[r.status]}`}
                  >
                    {r.status}
                  </span>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono font-medium text-slate-700">
                      Battery: {r.battery.toFixed(1)}%
                    </span>
                    {needsCharge && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-mono text-[10px] font-semibold">
                        [NEEDS CHARGING]
                      </span>
                    )}
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full ${batColor}`} style={{ width: `${r.battery}%` }} />
                  </div>
                </div>

                {r.assignedTask && (
                  <div className="px-2.5 py-1.5 rounded bg-blue-50 border border-blue-200 font-mono text-blue-900 flex items-center justify-between">
                    <span>Active Task: {r.assignedTask}</span>
                    {isValidId(r.assignedTask, 'T') && (
                      <button
                        onClick={() => handleManualRelease(r.id, r.assignedTask)}
                        className="px-1.5 py-0.5 bg-white border border-blue-300 rounded text-[11px] hover:bg-blue-100 cursor-pointer"
                      >
                        Release
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={batEdit}
                    onChange={(e) =>
                      setBatteryEdits((prev) => ({ ...prev, [r.id]: e.target.value }))
                    }
                    className="w-18 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                  />
                  <button
                    onClick={() => {
                      const res = engine.robots.updateBattery(r.id, Number.parseFloat(batEdit));
                      onAction(res.ok, 'M4:Fleet', res.message);
                    }}
                    className="px-2 py-1 text-[11px] font-medium border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                  >
                    Set Bat%
                  </button>
                  {r.status !== RobotStatus.UNAVAILABLE ? (
                    <button
                      onClick={() => handleMaintenance(r.id, true, r.status)}
                      className="ml-auto px-2 py-1 text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-300 rounded hover:bg-amber-100 cursor-pointer flex items-center gap-1"
                    >
                      <Wrench className="w-3 h-3" /> Maint.
                    </button>
                  ) : (
                    <button
                      onClick={() => handleMaintenance(r.id, false, r.status)}
                      className="ml-auto px-2 py-1 text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-300 rounded hover:bg-emerald-100 cursor-pointer"
                    >
                      End Maint.
                    </button>
                  )}
                </div>

                {r.status === RobotStatus.AVAILABLE && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      placeholder="Manual Task (T01)"
                      value={taskEdit}
                      onChange={(e) =>
                        setManualTasks((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                    />
                    <button
                      onClick={() => handleManualAssign(r.id)}
                      className="px-2 py-1 text-[11px] font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
                    >
                      Assign Task
                    </button>
                    {r.battery < 100 && (
                      <button
                        onClick={() => {
                          const res = engine.chargers.requestCharging(engine.graph, r);
                          onAction(res.ok, 'M7:Chargers', res.message);
                        }}
                        title="Send to nearest charging station"
                        className="p-1 text-amber-700 bg-amber-50 border border-amber-200 rounded hover:bg-amber-100 cursor-pointer"
                      >
                        <BatteryCharging className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <form
          onSubmit={handleRegister}
          className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-3 h-fit"
        >
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-slate-500" />
            Register New Robot
          </h3>
          <div className="space-y-2 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">Robot ID (RB + digits)</label>
              <input
                type="text"
                placeholder="RB07"
                value={newId}
                onChange={(e) => setNewId(e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Robot Type</label>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as RobotType)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
              >
                <option value={RobotType.PICKER}>Picker (≤ 15 kg)</option>
                <option value={RobotType.CARRIER}>Carrier (15–30 kg)</option>
                <option value={RobotType.HEAVY}>HeavyDuty (≤ 60 kg)</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-600 mb-1">Battery %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={newBat}
                  onChange={(e) => setNewBat(e.target.value)}
                  className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Capacity (kg)</label>
                <input
                  type="number"
                  min={0.1}
                  step="0.5"
                  value={newCap}
                  onChange={(e) => setNewCap(e.target.value)}
                  className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
                />
              </div>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Start Location</label>
              <select
                value={newLoc}
                onChange={(e) => setNewLoc(e.target.value)}
                className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.id} ({l.type})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="submit"
            className="w-full py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
          >
            Register Robot
          </button>
        </form>
      </div>
    </div>
  );
};
