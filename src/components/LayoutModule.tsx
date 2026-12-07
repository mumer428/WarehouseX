import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Lock,
  Plus,
  Route as RouteIcon,
  Search,
  Trash2,
  Unlock,
} from 'lucide-react';
import { LocationType, PathStatus, Route } from '../engine/types';
import { WarehouseEngine } from '../engine/warehouseEngine';

interface Props {
  engine: WarehouseEngine;
  onAction: (ok: boolean, module: string, msg: string) => void;
}

const NODE_COORDS: Record<string, { x: number; y: number }> = {
  L01: { x: 80, y: 180 },
  L02: { x: 210, y: 95 },
  L03: { x: 210, y: 245 },
  L04: { x: 180, y: 365 },
  L05: { x: 355, y: 310 },
  L06: { x: 360, y: 100 },
  L07: { x: 360, y: 25 },
  L08: { x: 520, y: 170 },
  L09: { x: 645, y: 245 },
  L10: { x: 625, y: 365 },
  L11: { x: 475, y: 375 },
  L12: { x: 315, y: 195 },
  L13: { x: 455, y: 225 },
  L14: { x: 585, y: 100 },
  L15: { x: 660, y: 155 },
  L16: { x: 75, y: 45 },
  L17: { x: 195, y: 32 },
};

function getNodePos(id: string, idx: number): { x: number; y: number } {
  if (NODE_COORDS[id]) return NODE_COORDS[id];
  const col = idx % 6;
  const row = Math.floor(idx / 6);
  return { x: 90 + col * 115, y: 420 + row * 65 };
}

export const LayoutModule: React.FC<Props> = ({ engine, onAction }) => {
  const locations = engine.graph.getLocations();
  const pathways = engine.graph.getUniquePathways();
  const robots = engine.robots.getAll();
  const racks = engine.racks.getAll();
  const chargers = engine.chargers.getAll();

  const [selectedLoc, setSelectedLoc] = useState<string>('L01');
  const [fromId, setFromId] = useState('L01');
  const [toId, setToId] = useState('L08');
  const [highlightedRoute, setHighlightedRoute] = useState<Route | null>(null);
  const [bfsResult, setBfsResult] = useState<{ connected: boolean; message: string } | null>(null);

  const [newLocId, setNewLocId] = useState('');
  const [newLocName, setNewLocName] = useState('');
  const [newLocType, setNewLocType] = useState<LocationType>(LocationType.RACK);

  const [edgeA, setEdgeA] = useState('L01');
  const [edgeB, setEdgeB] = useState('L06');
  const [edgeDist, setEdgeDist] = useState('4');

  const routeEdges = useMemo(() => {
    const set = new Set<string>();
    if (!highlightedRoute) return set;
    for (let i = 0; i < highlightedRoute.stops.length - 1; i++) {
      const a = highlightedRoute.stops[i];
      const b = highlightedRoute.stops[i + 1];
      set.add(`${a}-${b}`);
      set.add(`${b}-${a}`);
    }
    return set;
  }, [highlightedRoute]);

  const activeLoc = engine.graph.findLocation(selectedLoc);
  const maxY = Math.max(415, ...locations.map((l, i) => getNodePos(l.id, i).y + 45));

  const runDijkstra = () => {
    if (!engine.graph.locationExists(fromId)) {
      onAction(false, 'M1:Graph', `Start location ${fromId} does not exist.`);
      return;
    }
    if (!engine.graph.locationExists(toId)) {
      onAction(false, 'M1:Graph', `End location ${toId} does not exist.`);
      return;
    }
    const route = engine.graph.shortestRoute(fromId, toId);
    setHighlightedRoute(route);
    setBfsResult(null);
    if (!route) {
      onAction(false, 'M1:Graph', `No open route exists between ${fromId} and ${toId}.`);
    } else {
      onAction(
        true,
        'M1:Graph',
        `Shortest route: ${route.stops.join(' -> ')} (total ${route.totalDistance} units)`
      );
    }
  };

  const runBfs = () => {
    const res = engine.graph.isConnected(fromId, toId);
    setHighlightedRoute(null);
    setBfsResult({ connected: res.connected, message: res.message });
    onAction(res.ok && res.connected, 'M1:Graph', res.message);
  };

  const handleAddLocation = (e: React.FormEvent) => {
    e.preventDefault();
    const res = engine.graph.addLocation(newLocId, newLocName, newLocType);
    onAction(res.ok, 'M1:Graph', res.message);
    if (res.ok) {
      setSelectedLoc(newLocId.trim().toUpperCase());
      setNewLocId('');
      setNewLocName('');
    }
  };

  const handleAddPathway = (e: React.FormEvent) => {
    e.preventDefault();
    const d = Number.parseInt(edgeDist, 10);
    const res = engine.graph.addPathway(edgeA, edgeB, d);
    onAction(res.ok, 'M1:Graph', res.message);
  };

  const handleBlock = (a: string, b: string) => {
    const res = engine.graph.blockPathway(a, b);
    if (res.ok) {
      engine.undo.recordBlockPath(a, b);
    }
    onAction(res.ok, 'M1:Graph', res.message);
  };

  const handleReopen = (a: string, b: string) => {
    const res = engine.graph.reopenPathway(a, b);
    onAction(res.ok, 'M1:Graph', res.message);
  };

  const handleRemove = (a: string, b: string) => {
    const res = engine.graph.removePathway(a, b);
    onAction(res.ok, 'M1:Graph', res.message);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-lg p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Warehouse Topology Map ({locations.length} nodes, {pathways.length} pathways)
              </h2>
              <p className="text-xs text-slate-500">
                Click any node to inspect adjacency edges, racks, chargers, and stationed robots.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-blue-100 border border-blue-600 inline-block" />
                RACK
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-emerald-100 border border-emerald-600 inline-block" />
                PACKING
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-amber-100 border border-amber-600 inline-block" />
                CHARGING
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-2 border-dashed border-rose-500 inline-block" />
                BLOCKED
              </span>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md overflow-auto">
            <svg viewBox={`0 0 730 ${maxY}`} className="w-full min-w-[600px] h-auto select-none">
              {pathways.map((p) => {
                const idxA = locations.findIndex((l) => l.id === p.a);
                const idxB = locations.findIndex((l) => l.id === p.b);
                const posA = getNodePos(p.a, idxA);
                const posB = getNodePos(p.b, idxB);
                const isHighlighted = routeEdges.has(`${p.a}-${p.b}`);
                const isBlocked = p.status === PathStatus.BLOCKED;
                const midX = (posA.x + posB.x) / 2;
                const midY = (posA.y + posB.y) / 2;

                return (
                  <g key={`${p.a}-${p.b}`}>
                    <line
                      x1={posA.x}
                      y1={posA.y}
                      x2={posB.x}
                      y2={posB.y}
                      stroke={isHighlighted ? '#2563eb' : isBlocked ? '#f43f5e' : '#94a3b8'}
                      strokeWidth={isHighlighted ? 3.5 : isBlocked ? 2 : 1.75}
                      strokeDasharray={isBlocked ? '5 4' : undefined}
                    />
                    <rect
                      x={midX - 10}
                      y={midY - 8}
                      width={20}
                      height={16}
                      rx={3}
                      fill={isHighlighted ? '#dbeafe' : isBlocked ? '#ffe4e6' : '#ffffff'}
                      stroke={isHighlighted ? '#2563eb' : isBlocked ? '#f43f5e' : '#cbd5e1'}
                      strokeWidth={1}
                    />
                    <text
                      x={midX}
                      y={midY + 3.5}
                      textAnchor="middle"
                      fontSize="10"
                      fontFamily="monospace"
                      fontWeight="600"
                      fill={isBlocked ? '#be123c' : '#334155'}
                    >
                      {p.distance}
                    </text>
                  </g>
                );
              })}

              {locations.map((loc, idx) => {
                const pos = getNodePos(loc.id, idx);
                const isSel = loc.id === selectedLoc;
                const inRoute = highlightedRoute?.stops.includes(loc.id);
                const botsHere = robots.filter((r) => r.locationId === loc.id);

                const colors =
                  loc.type === LocationType.PACKING
                    ? { fill: '#dcfce7', stroke: '#16a34a', text: '#14532d' }
                    : loc.type === LocationType.CHARGING
                    ? { fill: '#fef3c7', stroke: '#d97706', text: '#78350f' }
                    : { fill: '#dbeafe', stroke: '#2563eb', text: '#1e3a8a' };

                return (
                  <g
                    key={loc.id}
                    onClick={() => setSelectedLoc(loc.id)}
                    className="cursor-pointer"
                  >
                    {isSel && (
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={24}
                        fill="none"
                        stroke="#0f172a"
                        strokeWidth={2}
                        strokeDasharray="3 2"
                      />
                    )}
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={19}
                      fill={colors.fill}
                      stroke={inRoute ? '#1d4ed8' : colors.stroke}
                      strokeWidth={inRoute ? 3 : 1.75}
                    />
                    <text
                      x={pos.x}
                      y={pos.y + 4}
                      textAnchor="middle"
                      fontSize="11"
                      fontFamily="monospace"
                      fontWeight="700"
                      fill={colors.text}
                    >
                      {loc.id}
                    </text>
                    {botsHere.length > 0 && (
                      <g>
                        <rect
                          x={pos.x + 10}
                          y={pos.y - 25}
                          width={botsHere.length === 1 ? 34 : 42}
                          height={15}
                          rx={3}
                          fill="#0f172a"
                        />
                        <text
                          x={pos.x + 10 + (botsHere.length === 1 ? 17 : 21)}
                          y={pos.y - 14.5}
                          textAnchor="middle"
                          fontSize="9"
                          fontFamily="monospace"
                          fontWeight="600"
                          fill="#f8fafc"
                        >
                          {botsHere.length === 1 ? botsHere[0].id : `${botsHere.length} bots`}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-md flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <RouteIcon className="w-4 h-4 text-blue-600" />
              Routing &amp; Reachability:
            </div>
            <select
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
              className="px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded"
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.id} ({l.type})
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-400">to</span>
            <select
              value={toId}
              onChange={(e) => setToId(e.target.value)}
              className="px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded"
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.id} ({l.type})
                </option>
              ))}
            </select>
            <button
              onClick={runDijkstra}
              className="px-2.5 py-1 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-700 cursor-pointer"
            >
              Shortest Route (Dijkstra)
            </button>
            <button
              onClick={runBfs}
              className="px-2.5 py-1 text-xs font-medium bg-slate-800 text-white rounded hover:bg-slate-900 cursor-pointer"
            >
              Check Connected (BFS)
            </button>
            {highlightedRoute && (
              <div className="w-full text-xs font-mono text-blue-800 bg-blue-50 border border-blue-200 rounded px-2.5 py-1.5">
                {highlightedRoute.stops.join(' -> ')} (total {highlightedRoute.totalDistance} units)
              </div>
            )}
            {bfsResult && (
              <div
                className={`w-full text-xs rounded px-2.5 py-1.5 border flex items-center gap-1.5 ${
                  bfsResult.connected
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {bfsResult.connected ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                {bfsResult.message}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Search className="w-4 h-4 text-slate-500" />
                Inspect Location
              </h3>
              <select
                value={selectedLoc}
                onChange={(e) => setSelectedLoc(e.target.value)}
                className="px-2 py-1 text-xs font-mono border border-slate-300 rounded"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.id}
                  </option>
                ))}
              </select>
            </div>
            {activeLoc ? (
              <div className="space-y-2 text-xs">
                <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-sm text-slate-900">{activeLoc.id}</span>
                    <span className="px-2 py-0.5 font-mono font-medium rounded bg-slate-200 text-slate-800">
                      {activeLoc.type}
                    </span>
                  </div>
                  <div className="text-slate-600 mt-0.5">{activeLoc.name}</div>
                  <div className="mt-1.5 text-slate-500">
                    Racks:{' '}
                    <span className="font-mono text-slate-800">
                      {racks
                        .filter((r) => r.locationId === activeLoc.id)
                        .map((r) => r.rackId)
                        .join(', ') || 'none'}
                    </span>
                  </div>
                  <div className="text-slate-500">
                    Charger:{' '}
                    <span className="font-mono text-slate-800">
                      {chargers.find((c) => c.locationId === activeLoc.id)?.id || 'none'}
                    </span>
                  </div>
                </div>
                <div className="font-medium text-slate-700 pt-1">
                  Adjacent Pathways ({activeLoc.edges.length}):
                </div>
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {activeLoc.edges.length === 0 && (
                    <div className="text-slate-400 italic">(no connections)</div>
                  )}
                  {activeLoc.edges.map((e) => (
                    <div
                      key={e.toId}
                      className="flex items-center justify-between px-2 py-1.5 rounded border border-slate-200 bg-white"
                    >
                      <span className="font-mono">
                        {activeLoc.id} — {e.toId}{' '}
                        <span className="text-slate-500">({e.distance}u)</span>
                      </span>
                      <div className="flex items-center gap-1">
                        {e.status === PathStatus.OPEN ? (
                          <button
                            onClick={() => handleBlock(activeLoc.id, e.toId)}
                            title="Block pathway (Undoable)"
                            className="px-1.5 py-0.5 text-[11px] bg-amber-50 text-amber-800 border border-amber-300 rounded hover:bg-amber-100 cursor-pointer flex items-center gap-0.5"
                          >
                            <Lock className="w-3 h-3" /> Block
                          </button>
                        ) : (
                          <button
                            onClick={() => handleReopen(activeLoc.id, e.toId)}
                            className="px-1.5 py-0.5 text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-300 rounded hover:bg-emerald-100 cursor-pointer flex items-center gap-0.5"
                          >
                            <Unlock className="w-3 h-3" /> Reopen
                          </button>
                        )}
                        <button
                          onClick={() => handleRemove(activeLoc.id, e.toId)}
                          title="Permanently delete pathway"
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <form
            onSubmit={handleAddLocation}
            className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-2.5"
          >
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-slate-500" />
              Add Location Node
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="ID (e.g. L18)"
                value={newLocId}
                onChange={(e) => setNewLocId(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
              <select
                value={newLocType}
                onChange={(e) => setNewLocType(e.target.value as LocationType)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded"
              >
                <option value={LocationType.RACK}>RACK</option>
                <option value={LocationType.PACKING}>PACKING</option>
                <option value={LocationType.CHARGING}>CHARGING</option>
              </select>
            </div>
            <input
              type="text"
              placeholder="Location Name"
              value={newLocName}
              onChange={(e) => setNewLocName(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
            />
            <button
              type="submit"
              className="w-full py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
            >
              Add Location
            </button>
          </form>

          <form
            onSubmit={handleAddPathway}
            className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-2.5"
          >
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <GitBranch className="w-4 h-4 text-slate-500" />
              Add Undirected Pathway
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <select
                value={edgeA}
                onChange={(e) => setEdgeA(e.target.value)}
                className="px-2 py-1.5 text-xs font-mono border border-slate-300 rounded"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.id}
                  </option>
                ))}
              </select>
              <select
                value={edgeB}
                onChange={(e) => setEdgeB(e.target.value)}
                className="px-2 py-1.5 text-xs font-mono border border-slate-300 rounded"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.id}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={edgeDist}
                onChange={(e) => setEdgeDist(e.target.value)}
                placeholder="Dist"
                className="px-2 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
            </div>
            <button
              type="submit"
              className="w-full py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
            >
              Add Pathway
            </button>
          </form>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs">
        <h3 className="text-sm font-semibold text-slate-900 mb-2">All Pathways ({pathways.length})</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {pathways.map((p) => (
            <div
              key={`${p.a}-${p.b}`}
              className={`flex items-center justify-between px-2.5 py-1.5 rounded border text-xs ${
                p.status === PathStatus.BLOCKED
                  ? 'bg-rose-50 border-rose-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div>
                <span className="font-mono font-semibold text-slate-900">
                  {p.a} — {p.b}
                </span>
                <span className="text-slate-500 ml-1.5 font-mono">({p.distance}u)</span>
              </div>
              <div className="flex items-center gap-1">
                {p.status === PathStatus.OPEN ? (
                  <button
                    onClick={() => handleBlock(p.a, p.b)}
                    className="px-1.5 py-0.5 text-[11px] bg-white border border-amber-300 text-amber-800 rounded hover:bg-amber-50 cursor-pointer"
                  >
                    Block
                  </button>
                ) : (
                  <button
                    onClick={() => handleReopen(p.a, p.b)}
                    className="px-1.5 py-0.5 text-[11px] bg-white border border-emerald-300 text-emerald-800 rounded hover:bg-emerald-50 cursor-pointer"
                  >
                    Reopen
                  </button>
                )}
                <button
                  onClick={() => handleRemove(p.a, p.b)}
                  className="p-0.5 text-rose-600 hover:bg-rose-100 rounded cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
