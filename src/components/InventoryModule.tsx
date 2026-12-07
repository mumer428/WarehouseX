import React, { useState } from 'react';
import { AlertCircle, Network, PackagePlus, Plus, Trash2 } from 'lucide-react';
import { ProductNode } from '../engine/types';
import { WarehouseEngine } from '../engine/warehouseEngine';

interface Props {
  engine: WarehouseEngine;
  onAction: (ok: boolean, module: string, msg: string) => void;
}

const AvlTreeNodeView: React.FC<{
  node: ProductNode | null;
  engine: WarehouseEngine;
  selectedId: string;
  onSelect: (id: string) => void;
}> = ({ node, engine, selectedId, onSelect }) => {
  if (!node) return null;
  const bf = engine.products.balanceFactor(node);
  const isSel = node.id === selectedId;
  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        onClick={() => onSelect(node.id)}
        className={`px-2.5 py-1.5 rounded border text-xs font-mono transition cursor-pointer ${
          isSel
            ? 'bg-blue-600 text-white border-blue-700 shadow-xs'
            : 'bg-white text-slate-900 border-slate-300 hover:border-blue-400'
        }`}
      >
        <div className="font-bold">{node.id}</div>
        <div className={`text-[10px] ${isSel ? 'text-blue-100' : 'text-slate-500'}`}>
          h={node.height} bf={bf >= 0 ? `+${bf}` : bf}
        </div>
      </button>
      {(node.left || node.right) && (
        <div className="flex items-start gap-4 mt-3 pt-2 border-t border-slate-200">
          <div className="flex flex-col items-center min-w-[64px]">
            <span className="text-[10px] text-slate-400 mb-1">L</span>
            {node.left ? (
              <AvlTreeNodeView
                node={node.left}
                engine={engine}
                selectedId={selectedId}
                onSelect={onSelect}
              />
            ) : (
              <span className="text-[10px] font-mono text-slate-300">null</span>
            )}
          </div>
          <div className="flex flex-col items-center min-w-[64px]">
            <span className="text-[10px] text-slate-400 mb-1">R</span>
            {node.right ? (
              <AvlTreeNodeView
                node={node.right}
                engine={engine}
                selectedId={selectedId}
                onSelect={onSelect}
              />
            ) : (
              <span className="text-[10px] font-mono text-slate-300">null</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const InventoryModule: React.FC<Props> = ({ engine, onAction }) => {
  const allProducts = engine.products.getAllProducts();
  const lowStock = engine.products.getLowStockProducts();
  const allRacks = engine.racks.getAll();

  const [selectedId, setSelectedId] = useState<string>(allProducts[0]?.id ?? '');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAvlTree, setShowAvlTree] = useState(false);

  const [newProdId, setNewProdId] = useState('');
  const [newProdName, setNewProdName] = useState('');
  const [newProdWeight, setNewProdWeight] = useState('');
  const [newProdReorder, setNewProdReorder] = useState('');

  const [addRackId, setAddRackId] = useState(allRacks[0]?.rackId ?? '');
  const [addRackQty, setAddRackQty] = useState('10');
  const [qtyEdits, setQtyEdits] = useState<Record<string, string>>({});

  const visibleProducts = allProducts.filter((p) => {
    const avail = engine.products.sumAvailable(p.racks);
    if (lowStockOnly && avail >= p.reorderLevel) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return p.id.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
    }
    return true;
  });

  const selectedProduct = engine.products.searchProduct(selectedId) ?? visibleProducts[0] ?? null;

  const handleInsertProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const w = Number.parseFloat(newProdWeight);
    const r = Number.parseInt(newProdReorder, 10);
    const res = engine.products.insertProduct(newProdId, newProdName, w, r);
    onAction(res.ok, 'M2:AVL', res.message);
    if (res.ok) {
      setSelectedId(newProdId.trim().toUpperCase());
      setNewProdId('');
      setNewProdName('');
      setNewProdWeight('');
      setNewProdReorder('');
    }
  };

  const handleDeleteProduct = (id: string) => {
    if (engine.orders.productInUse(id)) {
      onAction(
        false,
        'M2:AVL',
        `Cannot delete product ${id}: it is used by an order that is not Completed or Cancelled.`
      );
      return;
    }
    const res = engine.products.deleteProduct(id);
    onAction(res.ok, 'M2:AVL', res.message);
    if (res.ok && selectedId === id) {
      setSelectedId(engine.products.getAllProducts()[0]?.id ?? '');
    }
  };

  const handleAddRackEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    const qty = Number.parseInt(addRackQty, 10);
    const res = engine.products.addRackEntry(selectedProduct.id, addRackId, qty, engine.racks);
    onAction(res.ok, 'M2:Inventory', res.message);
  };

  const handleUpdateQty = (productId: string, rackId: string, currentTotal: number) => {
    const key = `${productId}:${rackId}`;
    const raw = qtyEdits[key] ?? String(currentTotal);
    const newTotal = Number.parseInt(raw, 10);
    const res = engine.products.setQuantityChecked(productId, rackId, newTotal);
    if (res.ok && res.data && res.data.oldQty !== newTotal) {
      engine.undo.recordQtyUpdate(productId, rackId, res.data.oldQty, newTotal);
    }
    onAction(res.ok, 'M2:Inventory', res.message);
  };

  const handleRemoveRack = (productId: string, rackId: string) => {
    const res = engine.products.removeRackEntry(productId, rackId);
    onAction(res.ok, 'M2:Inventory', res.message);
  };

  return (
    <div className="space-y-4">
      {lowStock.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {lowStock.length} product(s) below reorder level:{' '}
              <span className="font-mono">
                {lowStock.map((x) => `${x.product.id} (${x.available}/${x.product.reorderLevel})`).join(', ')}
              </span>
            </span>
          </div>
          <button
            onClick={() => setLowStockOnly((v) => !v)}
            className="px-2 py-1 rounded bg-amber-100 hover:bg-amber-200 font-medium cursor-pointer"
          >
            {lowStockOnly ? 'Show All Products' : 'Filter Low Stock'}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-lg p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                AVL Product Catalog ({allProducts.length} products)
              </h2>
              <p className="text-xs text-slate-500">
                Indexed in height-balanced AVL Tree using numeric-aware compareIds().
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID or name..."
                className="px-2.5 py-1 text-xs border border-slate-300 rounded w-44"
              />
              <button
                onClick={() => setShowAvlTree((v) => !v)}
                className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded bg-slate-50 hover:bg-slate-100 flex items-center gap-1.5 cursor-pointer"
              >
                <Network className="w-3.5 h-3.5 text-blue-600" />
                {showAvlTree ? 'Table View' : 'AVL Tree Shape'}
              </button>
            </div>
          </div>

          {showAvlTree ? (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md overflow-x-auto flex justify-center">
              <AvlTreeNodeView
                node={engine.products.getRoot()}
                engine={engine}
                selectedId={selectedProduct?.id ?? ''}
                onSelect={setSelectedId}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 font-medium">
                    <th className="py-2 pr-3">ID</th>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3 text-right">Weight</th>
                    <th className="py-2 pr-3 text-right">Total</th>
                    <th className="py-2 pr-3 text-right">Reserved</th>
                    <th className="py-2 pr-3 text-right">Available</th>
                    <th className="py-2 pr-3 text-right">Reorder</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleProducts.map((p) => {
                    const total = engine.products.sumTotal(p.racks);
                    const avail = engine.products.sumAvailable(p.racks);
                    const reserved = total - avail;
                    const isLow = avail < p.reorderLevel;
                    const isSel = selectedProduct?.id === p.id;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => setSelectedId(p.id)}
                        className={`cursor-pointer ${
                          isSel ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2 pr-3 font-mono font-semibold text-slate-900">{p.id}</td>
                        <td className="py-2 pr-3 font-medium text-slate-800">{p.name}</td>
                        <td className="py-2 pr-3 text-right font-mono text-slate-600">
                          {p.unitWeight.toFixed(1)} kg
                        </td>
                        <td className="py-2 pr-3 text-right font-mono">{total}</td>
                        <td className="py-2 pr-3 text-right font-mono text-amber-700">{reserved}</td>
                        <td
                          className={`py-2 pr-3 text-right font-mono font-semibold ${
                            isLow ? 'text-rose-600' : 'text-emerald-700'
                          }`}
                        >
                          {avail}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono text-slate-500">
                          {p.reorderLevel}
                        </td>
                        <td className="py-2 text-right">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteProduct(p.id);
                            }}
                            title="Delete product"
                            className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs">
            <h3 className="text-sm font-semibold text-slate-900 mb-2">
              {selectedProduct ? `Racks for ${selectedProduct.id} — ${selectedProduct.name}` : 'Select a product'}
            </h3>
            {selectedProduct ? (
              <div className="space-y-3">
                <div className="space-y-2">
                  {selectedProduct.racks.length === 0 && (
                    <div className="text-xs text-slate-400 italic">(no racks hold this product)</div>
                  )}
                  {selectedProduct.racks.map((r) => {
                    const loc = engine.racks.getLocationOfRack(r.rackId) ?? '?';
                    const key = `${selectedProduct.id}:${r.rackId}`;
                    const editVal = qtyEdits[key] ?? String(r.total);
                    return (
                      <div
                        key={r.rackId}
                        className="p-2.5 rounded border border-slate-200 bg-slate-50 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="font-mono font-bold text-slate-900">{r.rackId}</span>
                            <span className="text-slate-500 ml-1.5 font-mono">@ {loc}</span>
                          </div>
                          <div className="font-mono">
                            avail <span className="font-semibold text-emerald-700">{r.total - r.reserved}</span> /{' '}
                            {r.total} <span className="text-amber-700">(res {r.reserved})</span>
                          </div>
                        </div>

                        {r.reservations.length > 0 && (
                          <div className="text-[11px] font-mono text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                            Reservations:{' '}
                            {r.reservations.map((res) => `${res.orderId}:${res.qty}`).join(', ')}
                          </div>
                        )}

                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            value={editVal}
                            onChange={(e) =>
                              setQtyEdits((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                            className="w-20 px-2 py-1 text-xs font-mono bg-white border border-slate-300 rounded"
                          />
                          <button
                            onClick={() => handleUpdateQty(selectedProduct.id, r.rackId, r.total)}
                            className="px-2 py-1 text-[11px] font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
                          >
                            Update Qty
                          </button>
                          <button
                            onClick={() => handleRemoveRack(selectedProduct.id, r.rackId)}
                            className="ml-auto px-2 py-1 text-[11px] text-rose-700 border border-rose-200 bg-white rounded hover:bg-rose-50 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={handleAddRackEntry} className="pt-2 border-t border-slate-200 space-y-2">
                  <div className="text-xs font-medium text-slate-700 flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" /> Assign Rack to {selectedProduct.id}
                  </div>
                  <div className="flex gap-2">
                    <select
                      value={addRackId}
                      onChange={(e) => setAddRackId(e.target.value)}
                      className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                    >
                      {allRacks.map((rk) => (
                        <option key={rk.rackId} value={rk.rackId}>
                          {rk.rackId} ({rk.locationId})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={0}
                      value={addRackQty}
                      onChange={(e) => setAddRackQty(e.target.value)}
                      className="w-20 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-700 cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </form>
              </div>
            ) : null}
          </div>

          <form
            onSubmit={handleInsertProduct}
            className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs space-y-2.5"
          >
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <PackagePlus className="w-4 h-4 text-slate-500" />
              Insert New Product
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="ID (e.g. P12)"
                value={newProdId}
                onChange={(e) => setNewProdId(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
              <input
                type="text"
                placeholder="Product Name"
                value={newProdName}
                onChange={(e) => setNewProdName(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded"
              />
              <input
                type="number"
                step="0.1"
                min="0.01"
                placeholder="Weight (kg)"
                value={newProdWeight}
                onChange={(e) => setNewProdWeight(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
              <input
                type="number"
                min="0"
                placeholder="Reorder Level"
                value={newProdReorder}
                onChange={(e) => setNewProdReorder(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
              />
            </div>
            <button
              type="submit"
              className="w-full py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
            >
              Insert into AVL Tree
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
