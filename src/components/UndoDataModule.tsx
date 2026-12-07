import React from 'react';
import { History, RotateCcw, Terminal, Trash2, Undo2 } from 'lucide-react';
import { OpRecord } from '../engine/types';
import { WarehouseEngine } from '../engine/warehouseEngine';

interface Props {
  engine: WarehouseEngine;
  onAction: (ok: boolean, module: string, msg: string) => void;
  onResetAll: () => void;
}

function describeOp(rec: OpRecord): string {
  switch (rec.type) {
    case 'OP_QTY_UPDATE':
      return `[Quantity Update] ${rec.productId} on ${rec.rackId}: ${rec.oldQty} -> ${rec.newQty}`;
    case 'OP_BLOCK_PATH':
      return `[Block Pathway] ${rec.locA} — ${rec.locB} (OPEN -> BLOCKED)`;
    case 'OP_ROBOT_MAINT':
      return `[Robot Maintenance] ${rec.robotId} (previous status: ${rec.oldRobotStatus})`;
  }
}

export const UndoDataModule: React.FC<Props> = ({ engine, onAction, onResetAll }) => {
  const stack = engine.undo.getAll();
  const logs = engine.getLogs();

  const handleUndo = () => {
    const res = engine.undo.undoLast(engine.products, engine.graph, engine.robots);
    onAction(res.ok, 'M8:Undo', res.message);
  };

  const handleDiscard = () => {
    const res = engine.undo.discardTop();
    onAction(res.ok, 'M8:Undo', res.message);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <History className="w-4 h-4 text-slate-600" />
              Module 8 — LIFO Undo Stack ({stack.length} record{stack.length === 1 ? '' : 's'})
            </h2>
            <p className="text-xs text-slate-500">
              Records manual stock updates, pathway blocks, and robot maintenance toggles with pre-rollback validation.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleUndo}
              disabled={stack.length === 0}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" /> Undo Last
            </button>
            <button
              onClick={handleDiscard}
              disabled={stack.length === 0}
              className="px-2.5 py-1.5 text-xs font-medium border border-rose-300 text-rose-700 bg-white rounded hover:bg-rose-50 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Discard Top
            </button>
          </div>
        </div>

        {stack.length === 0 ? (
          <div className="text-xs text-slate-400 italic py-8 text-center border border-dashed border-slate-200 rounded">
            Undo stack is empty. Perform a quantity edit, pathway block, or robot maintenance toggle to push an operation.
          </div>
        ) : (
          <div className="space-y-2 max-h-[420px] overflow-y-auto">
            {stack.map((rec, idx) => (
              <div
                key={rec.id}
                className={`p-2.5 rounded border text-xs flex items-center justify-between gap-2 ${
                  idx === 0
                    ? 'bg-blue-50 border-blue-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div>
                  <div className="font-mono font-semibold text-slate-900">
                    {idx === 0 && (
                      <span className="mr-2 px-1.5 py-0.5 text-[10px] bg-blue-600 text-white rounded">
                        TOP
                      </span>
                    )}
                    {describeOp(rec)}
                  </div>
                </div>
                <span className="font-mono text-[11px] text-slate-500 shrink-0">
                  {rec.timestamp}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Terminal className="w-4 h-4 text-slate-600" />
              Dataset Bootstrap &amp; Activity Log ({logs.length})
            </h2>
            <p className="text-xs text-slate-500">
              Includes validation diagnostics from the 8 startup .txt files and live module events.
            </p>
          </div>
          <button
            onClick={onResetAll}
            className="px-2.5 py-1.5 text-xs font-medium bg-amber-50 border border-amber-300 text-amber-900 rounded hover:bg-amber-100 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset All Datasets
          </button>
        </div>

        <div className="bg-slate-950 text-slate-100 rounded-md p-3 font-mono text-[11px] space-y-1 max-h-[420px] overflow-y-auto">
          {logs.map((entry) => {
            const color =
              entry.level === 'warn'
                ? 'text-amber-300'
                : entry.level === 'error'
                ? 'text-rose-400'
                : entry.level === 'success'
                ? 'text-emerald-400'
                : 'text-slate-300';
            return (
              <div key={entry.id} className="leading-relaxed">
                <span className="text-slate-500">[{entry.timestamp}]</span>{' '}
                <span className="text-sky-400">[{entry.module}]</span>{' '}
                <span className={color}>{entry.message}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
