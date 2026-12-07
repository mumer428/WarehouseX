import React, { useMemo, useState } from 'react';
import {
  BatteryCharging,
  Bot,
  Boxes,
  ClipboardCheck,
  History,
  ListOrdered,
  Map as MapIcon,
  RotateCcw,
  Warehouse,
} from 'lucide-react';
import { ChargingModule } from './components/ChargingModule';
import { FleetModule } from './components/FleetModule';
import { InventoryModule } from './components/InventoryModule';
import { LayoutModule } from './components/LayoutModule';
import { OrdersModule } from './components/OrdersModule';
import { PlanningExecutionModule } from './components/PlanningExecutionModule';
import { UndoDataModule } from './components/UndoDataModule';
import { OrderStatus, RobotStatus } from './engine/types';
import { WarehouseEngine } from './engine/warehouseEngine';

type ModuleTab =
  | 'layout'
  | 'inventory'
  | 'orders'
  | 'fleet'
  | 'planning'
  | 'charging'
  | 'undo';

export function App() {
  const engine = useMemo(() => new WarehouseEngine(), []);
  const [, setTick] = useState(0);
  const [activeTab, setActiveTab] = useState<ModuleTab>('planning');
  const [banner, setBanner] = useState<{ ok: boolean; module: string; msg: string } | null>(null);

  const refresh = () => setTick((t) => t + 1);

  const handleAction = (ok: boolean, module: string, msg: string) => {
    engine.log(ok ? 'success' : 'error', module, msg);
    setBanner({ ok, module, msg });
    refresh();
  };

  const handleResetAll = () => {
    engine.resetToDefaultDatasets();
    setBanner({ ok: true, module: 'Bootstrap', msg: 'All 8 modules reset from initial .txt datasets.' });
    refresh();
  };

  const locationsCount = engine.graph.getLocations().length;
  const productsCount = engine.products.getAllProducts().length;
  const queueSize = engine.orders.queue.size();
  const availRobots = engine.robots.getAvailable().length;
  const totalRobots = engine.robots.getAll().length;
  const activePlansCount = engine.plans.size();
  const lowBatCount = engine.robots
    .getAll()
    .filter((r) => r.battery < 20 && r.status !== RobotStatus.CHARGING).length;
  const undoCount = engine.undo.getAll().length;
  const completedOrders = engine.orders
    .getAllOrders()
    .filter((o) => o.status === OrderStatus.COMPLETED).length;

  const navItems: Array<{
    id: ModuleTab;
    label: string;
    sub: string;
    badge?: string | number;
    icon: React.ReactNode;
  }> = [
    {
      id: 'layout',
      label: 'Layout & Pathways',
      sub: 'Module 1 • Graph / BFS / Dijkstra',
      badge: locationsCount,
      icon: <MapIcon className="w-4 h-4" />,
    },
    {
      id: 'inventory',
      label: 'Inventory & AVL Tree',
      sub: 'Module 2 • Racks & Reservations',
      badge: productsCount,
      icon: <Boxes className="w-4 h-4" />,
    },
    {
      id: 'orders',
      label: 'Customer Orders',
      sub: 'Module 3 • FCFS Queue',
      badge: `${queueSize} queued`,
      icon: <ListOrdered className="w-4 h-4" />,
    },
    {
      id: 'fleet',
      label: 'Robot Fleet',
      sub: 'Module 4 • Picker / Carrier / Heavy',
      badge: `${availRobots}/${totalRobots} avail`,
      icon: <Bot className="w-4 h-4" />,
    },
    {
      id: 'planning',
      label: 'Planning & Execution',
      sub: 'Modules 5 & 6 • Trips & Routes',
      badge: activePlansCount > 0 ? `${activePlansCount} active` : undefined,
      icon: <ClipboardCheck className="w-4 h-4" />,
    },
    {
      id: 'charging',
      label: 'Charging Stations',
      sub: 'Module 7 • Slots & FIFO Queues',
      badge: lowBatCount > 0 ? `${lowBatCount} low` : undefined,
      icon: <BatteryCharging className="w-4 h-4" />,
    },
    {
      id: 'undo',
      label: 'Undo History & Logs',
      sub: 'Module 8 • LIFO Stack & Datasets',
      badge: undoCount > 0 ? undoCount : undefined,
      icon: <History className="w-4 h-4" />,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 text-slate-900">
      <header className="bg-slate-900 text-white border-b border-slate-800 px-4 py-3">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-md bg-blue-600 text-white">
              <Warehouse className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight">WarehouseX</h1>
                <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[10px] text-slate-300">
                  8-MODULE AUTOMATION ENGINE
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Graph Routing • AVL Inventory • FCFS Orders • Autonomous Fleet • Charging • LIFO Undo
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="hidden md:flex items-center gap-4 font-mono text-slate-300">
              <span>Queue: {queueSize}</span>
              <span>Active Plans: {activePlansCount}</span>
              <span>Completed: {completedOrders}</span>
              <span>
                Fleet: {availRobots}/{totalRobots}
              </span>
            </div>
            <button
              onClick={handleResetAll}
              className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Data
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-[1440px] w-full mx-auto flex-1 flex flex-col lg:flex-row gap-4 p-4">
        <aside className="lg:w-64 shrink-0 space-y-1.5">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full text-left px-3 py-2.5 rounded-lg border transition flex items-start gap-2.5 cursor-pointer ${
                  active
                    ? 'bg-white border-blue-500 shadow-xs ring-1 ring-blue-500/20'
                    : 'bg-white/70 border-slate-200 hover:bg-white'
                }`}
              >
                <div className={`mt-0.5 ${active ? 'text-blue-600' : 'text-slate-500'}`}>
                  {item.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {item.label}
                    </span>
                    {item.badge !== undefined && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] shrink-0 ${
                          active ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{item.sub}</div>
                </div>
              </button>
            );
          })}
        </aside>

        <main className="flex-1 min-w-0 space-y-4">
          {banner && (
            <div
              className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                banner.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div>
                <span className="font-mono font-semibold mr-2">[{banner.module}]</span>
                <span>{banner.msg}</span>
              </div>
              <button
                onClick={() => setBanner(null)}
                className="text-xs opacity-60 hover:opacity-100 font-mono cursor-pointer"
              >
                dismiss
              </button>
            </div>
          )}

          {activeTab === 'layout' && <LayoutModule engine={engine} onAction={handleAction} />}
          {activeTab === 'inventory' && <InventoryModule engine={engine} onAction={handleAction} />}
          {activeTab === 'orders' && <OrdersModule engine={engine} onAction={handleAction} />}
          {activeTab === 'fleet' && <FleetModule engine={engine} onAction={handleAction} />}
          {activeTab === 'planning' && (
            <PlanningExecutionModule engine={engine} onAction={handleAction} />
          )}
          {activeTab === 'charging' && <ChargingModule engine={engine} onAction={handleAction} />}
          {activeTab === 'undo' && (
            <UndoDataModule
              engine={engine}
              onAction={handleAction}
              onResetAll={handleResetAll}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
