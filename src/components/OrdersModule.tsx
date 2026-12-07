import React, { useState } from 'react';
import { ArrowRight, ListOrdered, Plus, RotateCcw, Trash2, XCircle } from 'lucide-react';
import {
  getAllowedTransitions,
  itemRemaining,
  orderRemainingWeight,
  orderTotalWeight,
} from '../engine/orderSystem';
import { OrderStatus } from '../engine/types';
import { WarehouseEngine } from '../engine/warehouseEngine';

interface Props {
  engine: WarehouseEngine;
  onAction: (ok: boolean, module: string, msg: string) => void;
}

const STATUS_BADGE: Record<OrderStatus, string> = {
  [OrderStatus.PENDING]: 'bg-slate-100 text-slate-800 border-slate-300',
  [OrderStatus.RESERVED]: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  [OrderStatus.ASSIGNED]: 'bg-blue-50 text-blue-800 border-blue-200',
  [OrderStatus.PARTIAL]: 'bg-amber-50 text-amber-800 border-amber-200',
  [OrderStatus.COMPLETED]: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  [OrderStatus.CANCELLED]: 'bg-rose-50 text-rose-700 border-rose-200',
};

export const OrdersModule: React.FC<Props> = ({ engine, onAction }) => {
  const allOrders = engine.orders.getAllOrders();
  const queue = engine.orders.queue.getAll();
  const products = engine.products.getAllProducts();

  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [newOrderId, setNewOrderId] = useState('');
  const [newCustId, setNewCustId] = useState('');
  const [targetOrderId, setTargetOrderId] = useState(allOrders[0]?.id ?? '');
  const [addProdId, setAddProdId] = useState(products[0]?.id ?? 'P01');
  const [addQty, setAddQty] = useState('1');

  const filteredOrders = allOrders.filter((o) =>
    statusFilter === 'ALL' ? true : o.status === statusFilter
  );

  const handleCreateOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const res = engine.orders.addOrder(newOrderId, newCustId);
    onAction(res.ok, 'M3:Orders', res.message);
    if (res.ok && res.data) {
      setTargetOrderId(res.data.id);
      setNewOrderId('');
      setNewCustId('');
    }
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number.parseInt(addQty, 10);
    const res = engine.orders.addItemToOrder(targetOrderId, addProdId, qty, engine.products);
    onAction(res.ok, 'M3:Orders', res.message);
  };

  const handleEnqueue = (id: string) => {
    const res = engine.orders.enqueuePending(id);
    onAction(res.ok, 'M3:Orders', res.message);
  };

  const handleEnqueueAll = () => {
    const count = engine.orders.enqueueAllPending();
    onAction(true, 'M3:Orders', `${count} eligible Pending order(s) added to the queue.`);
  };

  const handlePurgeCancelled = () => {
    const count = engine.orders.purgeCancelledFromQueue();
    onAction(true, 'M3:Orders', `${count} cancelled order(s) purged from queue.`);
  };

  const handleCancelOrder = (id: string) => {
    const res = engine.orders.cancelOrder(
      id,
      engine.products,
      (robotId) => engine.robots.releaseRobot(robotId),
      (orderId) => engine.plans.removeByOrder(orderId)
    );
    onAction(res.ok, 'M3:Orders', res.message);
  };

  const handleRequeueRemainder = (id: string) => {
    const res = engine.orders.requeueRemainder(id);
    onAction(res.ok, 'M3:Orders', res.message);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <ListOrdered className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              FCFS Pending Queue (Size: {queue.length})
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleEnqueueAll}
              className="px-2.5 py-1 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
            >
              Enqueue All Pending
            </button>
            <button
              onClick={handlePurgeCancelled}
              className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
            >
              Purge Cancelled
            </button>
          </div>
        </div>

        {queue.length === 0 ? (
          <div className="text-xs text-slate-400 italic py-2">The pending order queue is empty.</div>
        ) : (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {queue.map((o, idx) => (
              <React.Fragment key={o.id}>
                <div
                  className={`shrink-0 px-3 py-2 rounded border text-xs ${
                    idx === 0
                      ? 'bg-blue-50 border-blue-300'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-slate-900">
                      #{idx + 1} {o.id}
                    </span>
                    {idx === 0 && (
                      <span className="text-[10px] font-mono uppercase bg-blue-600 text-white px-1.5 py-0.5 rounded">
                        FRONT
                      </span>
                    )}
                    {idx === queue.length - 1 && idx !== 0 && (
                      <span className="text-[10px] font-mono uppercase bg-slate-600 text-white px-1.5 py-0.5 rounded">
                        REAR
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 mt-1">
                    {o.items.map((it) => `${it.productId}×${itemRemaining(it)}`).join(', ')}
                  </div>
                </div>
                {idx < queue.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-lg p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              All Orders ({filteredOrders.length})
            </h3>
            <div className="flex flex-wrap gap-1">
              {(['ALL', ...Object.values(OrderStatus)] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-2 py-1 text-[11px] rounded border cursor-pointer ${
                    statusFilter === st
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            {filteredOrders.map((o) => {
              const inQueue = engine.orders.queue.contains(o.id);
              const totalW = orderTotalWeight(o, engine.products);
              const remW = orderRemainingWeight(o, engine.products);
              const allowed = getAllowedTransitions(o.status);
              const canCancel =
                o.status !== OrderStatus.PARTIAL &&
                o.status !== OrderStatus.COMPLETED &&
                o.status !== OrderStatus.CANCELLED &&
                !o.items.some((it) => it.delivered > 0);

              return (
                <div
                  key={o.id}
                  className="p-3 rounded-md border border-slate-200 bg-slate-50/70 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-slate-900">{o.id}</span>
                      <span className="font-mono text-slate-500">Customer {o.customerId}</span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-medium ${STATUS_BADGE[o.status]}`}
                      >
                        {o.status}
                      </span>
                      {inQueue && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-mono text-[10px]">
                          IN QUEUE
                        </span>
                      )}
                      {o.assignedRobotId && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-mono text-[10px]">
                          Robot: {o.assignedRobotId}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {o.status === OrderStatus.PENDING && !inQueue && o.items.length > 0 && (
                        <button
                          onClick={() => handleEnqueue(o.id)}
                          className="px-2 py-1 text-[11px] font-medium bg-blue-600 text-white rounded hover:bg-blue-700 cursor-pointer"
                        >
                          Enqueue
                        </button>
                      )}
                      {o.status === OrderStatus.PARTIAL && !o.assignedRobotId && (
                        <button
                          onClick={() => handleRequeueRemainder(o.id)}
                          className="px-2 py-1 text-[11px] font-medium bg-amber-600 text-white rounded hover:bg-amber-700 cursor-pointer flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" /> Requeue Remainder
                        </button>
                      )}
                      {canCancel && (
                        <button
                          onClick={() => handleCancelOrder(o.id)}
                          className="px-2 py-1 text-[11px] font-medium bg-white border border-rose-300 text-rose-700 rounded hover:bg-rose-50 cursor-pointer flex items-center gap-1"
                        >
                          <XCircle className="w-3 h-3" /> Cancel
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {o.items.length === 0 && (
                      <div className="text-slate-400 italic">(no items yet)</div>
                    )}
                    {o.items.map((it) => {
                      const prod = engine.products.searchProduct(it.productId);
                      return (
                        <div
                          key={it.productId}
                          className="flex items-center justify-between px-2 py-1 bg-white border border-slate-200 rounded font-mono"
                        >
                          <span>
                            {it.productId} {prod ? `(${prod.name})` : ''}
                          </span>
                          <span>
                            {it.delivered}/{it.qty} deliv
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-500 pt-0.5">
                    <span>
                      Weight: {remW.toFixed(1)} kg remaining / {totalW.toFixed(1)} kg total
                    </span>
                    <span>
                      Next allowed:{' '}
                      <span className="font-mono text-slate-700">
                        {allowed.length > 0 ? allowed.join(', ') : 'final state'}
                      </span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-4">
          <form
            onSubmit={handleCreateOrder}
            className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-2.5"
          >
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-slate-500" />
              Create New Order
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Order ID (e.g. O111)"
                value={newOrderId}
                onChange={(e) => setNewOrderId(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
              <input
                type="text"
                placeholder="Cust ID (e.g. CU21)"
                value={newCustId}
                onChange={(e) => setNewCustId(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
            </div>
            <button
              type="submit"
              className="w-full py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
            >
              Create Pending Order
            </button>
          </form>

          <form
            onSubmit={handleAddItem}
            className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-2.5"
          >
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Trash2 className="w-4 h-4 text-slate-500 hidden" />
              Add Product to Pending Order
            </h3>
            <select
              value={targetOrderId}
              onChange={(e) => setTargetOrderId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
            >
              {allOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.id} ({o.status})
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <select
                value={addProdId}
                onChange={(e) => setAddProdId(e.target.value)}
                className="flex-1 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id} - {p.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={addQty}
                onChange={(e) => setAddQty(e.target.value)}
                className="w-20 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
            </div>
            <button
              type="submit"
              className="w-full py-1.5 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-700 cursor-pointer"
            >
              Add Item &amp; Merge Qty
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
