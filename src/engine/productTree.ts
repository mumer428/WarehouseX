import { Graph, RackRegistry } from './graph';
import {
  ActionResult,
  AllocationStep,
  NO_ROUTE,
  ProductNode,
  RackEntry,
} from './types';
import {
  compareIds,
  isValidId,
  parseDoubleStrict,
  parseIntStrict,
  splitLine,
} from './utils';

function rackAvailable(r: RackEntry): number {
  return r.total - r.reserved;
}

function isBetterRack(distA: number, a: RackEntry, distB: number, b: RackEntry): boolean {
  if (distA !== distB) return distA < distB;
  const availA = rackAvailable(a);
  const availB = rackAvailable(b);
  if (availA !== availB) return availA > availB;
  return compareIds(a.rackId, b.rackId) < 0;
}

export class ProductTree {
  private root: ProductNode | null = null;

  clear(): void {
    this.root = null;
  }

  getRoot(): ProductNode | null {
    return this.root;
  }

  private heightOf(n: ProductNode | null): number {
    return n ? n.height : 0;
  }

  private updateHeight(n: ProductNode): void {
    n.height = 1 + Math.max(this.heightOf(n.left), this.heightOf(n.right));
  }

  balanceFactor(n: ProductNode | null): number {
    if (!n) return 0;
    return this.heightOf(n.left) - this.heightOf(n.right);
  }

  private rotateRight(y: ProductNode): ProductNode {
    const x = y.left!;
    const b = x.right;
    x.right = y;
    y.left = b;
    this.updateHeight(y);
    this.updateHeight(x);
    return x;
  }

  private rotateLeft(x: ProductNode): ProductNode {
    const y = x.right!;
    const b = y.left;
    y.left = x;
    x.right = b;
    this.updateHeight(x);
    this.updateHeight(y);
    return y;
  }

  private rebalance(n: ProductNode): ProductNode {
    this.updateHeight(n);
    const bf = this.balanceFactor(n);
    if (bf > 1) {
      if (this.balanceFactor(n.left) < 0) {
        n.left = this.rotateLeft(n.left!);
      }
      return this.rotateRight(n);
    }
    if (bf < -1) {
      if (this.balanceFactor(n.right) > 0) {
        n.right = this.rotateRight(n.right!);
      }
      return this.rotateLeft(n);
    }
    return n;
  }

  private insertNode(
    n: ProductNode | null,
    fresh: ProductNode,
    state: { inserted: boolean }
  ): ProductNode {
    if (!n) {
      state.inserted = true;
      return fresh;
    }
    const c = compareIds(fresh.id, n.id);
    if (c < 0) {
      n.left = this.insertNode(n.left, fresh, state);
    } else if (c > 0) {
      n.right = this.insertNode(n.right, fresh, state);
    } else {
      state.inserted = false;
      return n;
    }
    return this.rebalance(n);
  }

  private minNode(n: ProductNode): ProductNode {
    let cur = n;
    while (cur.left) cur = cur.left;
    return cur;
  }

  private deleteNode(n: ProductNode | null, id: string): ProductNode | null {
    if (!n) return null;
    const c = compareIds(id, n.id);
    if (c < 0) {
      n.left = this.deleteNode(n.left, id);
    } else if (c > 0) {
      n.right = this.deleteNode(n.right, id);
    } else {
      if (!n.left || !n.right) {
        return n.left ? n.left : n.right;
      }
      const succ = this.minNode(n.right);
      const succId = succ.id;
      n.id = succ.id;
      n.name = succ.name;
      n.unitWeight = succ.unitWeight;
      n.reorderLevel = succ.reorderLevel;
      n.racks = succ.racks;
      succ.racks = [];
      n.right = this.deleteNode(n.right, succId);
    }
    return this.rebalance(n);
  }

  searchProduct(rawId: string): ProductNode | null {
    const id = rawId.trim().toUpperCase();
    let n = this.root;
    while (n) {
      const c = compareIds(id, n.id);
      if (c === 0) return n;
      n = c < 0 ? n.left : n.right;
    }
    return null;
  }

  getAllProducts(): ProductNode[] {
    const list: ProductNode[] = [];
    const walk = (n: ProductNode | null) => {
      if (!n) return;
      walk(n.left);
      list.push(n);
      walk(n.right);
    };
    walk(this.root);
    return list;
  }

  getLowStockProducts(): Array<{ product: ProductNode; available: number }> {
    const res: Array<{ product: ProductNode; available: number }> = [];
    for (const p of this.getAllProducts()) {
      const avail = this.sumAvailable(p.racks);
      if (avail < p.reorderLevel) {
        res.push({ product: p, available: avail });
      }
    }
    return res;
  }

  sumTotal(racks: RackEntry[]): number {
    return racks.reduce((sum, r) => sum + r.total, 0);
  }

  sumAvailable(racks: RackEntry[]): number {
    return racks.reduce((sum, r) => sum + rackAvailable(r), 0);
  }

  totalStock(productId: string): number {
    const p = this.searchProduct(productId);
    return p ? this.sumTotal(p.racks) : -1;
  }

  availableStock(productId: string): number {
    const p = this.searchProduct(productId);
    return p ? this.sumAvailable(p.racks) : -1;
  }

  private productProblem(
    id: string,
    name: string,
    weight: number,
    reorder: number,
    duplicate: boolean
  ): string {
    if (!isValidId(id, 'P')) return `ID '${id}' must be 'P' followed by digits`;
    if (!name.trim()) return 'product name is empty';
    if (weight <= 0) return 'unit weight must be greater than 0';
    if (reorder < 0) return 'reorder level cannot be negative';
    if (duplicate) return `product ${id} already exists`;
    return '';
  }

  loadProducts(
    content: string,
    fileName = 'products.txt',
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
          `[${fileName} line ${lineNo}] REJECTED: expected 4 fields (ID,Name,weight,reorder) but found ${parts.length}: ${line}`
        );
        rejected++;
        return;
      }

      const id = parts[0].toUpperCase();
      const weightRes = parseDoubleStrict(parts[2]);
      const reorderRes = parseIntStrict(parts[3]);
      if (!weightRes.ok) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: unit weight '${parts[2]}' is not a number`);
        rejected++;
        return;
      }
      if (!reorderRes.ok) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: reorder level '${parts[3]}' is not a whole number`);
        rejected++;
        return;
      }

      const problem = this.productProblem(
        id,
        parts[1],
        weightRes.value,
        reorderRes.value,
        this.searchProduct(id) !== null
      );
      if (problem) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: ${problem}`);
        rejected++;
        return;
      }
      this.insertProduct(id, parts[1], weightRes.value, reorderRes.value);
      loaded++;
    });

    onLog?.('info', `${fileName}: ${loaded} product(s) loaded, ${rejected} line(s) rejected.`);
    return { loaded, rejected };
  }

  loadInventory(
    content: string,
    racks: RackRegistry,
    fileName = 'inventory.txt',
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
          `[${fileName} line ${lineNo}] REJECTED: expected 3 fields (ProductID,RackID,qty) but found ${parts.length}: ${line}`
        );
        rejected++;
        return;
      }

      const productId = parts[0].toUpperCase();
      const rackId = parts[1].toUpperCase();
      const qtyRes = parseIntStrict(parts[2]);
      if (!qtyRes.ok) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: quantity '${parts[2]}' is not a whole number`);
        rejected++;
        return;
      }

      const res = this.addRackEntry(productId, rackId, qtyRes.value, racks);
      if (!res.ok) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: ${res.message}`);
        rejected++;
        return;
      }
      loaded++;
    });

    onLog?.('info', `${fileName}: ${loaded} inventory line(s) loaded, ${rejected} line(s) rejected.`);
    return { loaded, rejected };
  }

  insertProduct(rawId: string, rawName: string, weight: number, reorder: number): ActionResult {
    const id = rawId.trim().toUpperCase();
    const name = rawName.trim();
    const problem = this.productProblem(id, name, weight, reorder, this.searchProduct(id) !== null);
    if (problem) {
      return { ok: false, message: `Cannot insert product: ${problem}.` };
    }
    const fresh: ProductNode = {
      id,
      name,
      unitWeight: weight,
      reorderLevel: reorder,
      racks: [],
      left: null,
      right: null,
      height: 1,
    };
    const state = { inserted: false };
    this.root = this.insertNode(this.root, fresh, state);
    if (!state.inserted) {
      return { ok: false, message: `Cannot insert product: ${id} already exists.` };
    }
    return { ok: true, message: `Product ${id} (${name}) inserted into AVL tree.` };
  }

  deleteProduct(rawId: string): ActionResult {
    const id = rawId.trim().toUpperCase();
    const p = this.searchProduct(id);
    if (!p) return { ok: false, message: `Cannot delete: product ${id} does not exist.` };

    const reservedRack = p.racks.find((r) => r.reserved > 0);
    if (reservedRack) {
      return {
        ok: false,
        message: `Cannot delete product ${id}: rack ${reservedRack.rackId} holds a reservation (${reservedRack.reserved} unit(s) reserved).`,
      };
    }
    this.root = this.deleteNode(this.root, id);
    return { ok: true, message: `Product ${id} deleted from AVL tree.` };
  }

  addRackEntry(
    rawProductId: string,
    rawRackId: string,
    qty: number,
    racks: RackRegistry
  ): ActionResult {
    const productId = rawProductId.trim().toUpperCase();
    const rackId = rawRackId.trim().toUpperCase();
    const p = this.searchProduct(productId);

    if (!p) return { ok: false, message: `product ${productId} does not exist` };
    if (!racks.rackExists(rackId)) return { ok: false, message: `rack ${rackId} is not in racks.txt` };
    if (p.racks.some((r) => r.rackId === rackId)) {
      return { ok: false, message: `product ${productId} already has rack ${rackId}` };
    }
    if (!Number.isInteger(qty) || qty < 0) {
      return { ok: false, message: 'quantity cannot be negative' };
    }

    p.racks.push({ rackId, total: qty, reserved: 0, reservations: [] });
    return { ok: true, message: `Rack ${rackId} added to ${productId} with ${qty} unit(s).` };
  }

  setQuantityChecked(
    rawProductId: string,
    rawRackId: string,
    newTotal: number
  ): ActionResult<{ oldQty: number }> {
    const productId = rawProductId.trim().toUpperCase();
    const rackId = rawRackId.trim().toUpperCase();
    const p = this.searchProduct(productId);
    if (!p) return { ok: false, message: `product ${productId} no longer exists` };
    const r = p.racks.find((entry) => entry.rackId === rackId);
    if (!r) return { ok: false, message: `rack entry ${rackId} no longer exists for product ${productId}` };
    if (!Number.isInteger(newTotal) || newTotal < 0) {
      return { ok: false, message: `quantity ${newTotal} cannot be negative` };
    }
    if (newTotal < r.reserved) {
      return {
        ok: false,
        message: `quantity ${newTotal} is below the reserved quantity ${r.reserved}`,
      };
    }
    const oldQty = r.total;
    r.total = newTotal;
    return {
      ok: true,
      message: `Quantity of ${productId} on ${rackId} updated from ${oldQty} to ${newTotal}.`,
      data: { oldQty },
    };
  }

  removeRackEntry(rawProductId: string, rawRackId: string): ActionResult {
    const productId = rawProductId.trim().toUpperCase();
    const rackId = rawRackId.trim().toUpperCase();
    const p = this.searchProduct(productId);
    if (!p) return { ok: false, message: `Cannot remove rack entry: product ${productId} does not exist.` };
    const idx = p.racks.findIndex((r) => r.rackId === rackId);
    if (idx === -1) {
      return { ok: false, message: `Cannot remove rack entry: product ${productId} has no rack ${rackId}.` };
    }
    const r = p.racks[idx];
    if (r.total !== 0 || r.reserved !== 0) {
      return {
        ok: false,
        message: `Cannot remove rack entry: rack ${rackId} still has ${r.total} unit(s) in stock and ${r.reserved} reserved (both must be 0).`,
      };
    }
    p.racks.splice(idx, 1);
    return { ok: true, message: `Rack ${rackId} removed from ${productId}.` };
  }

  allocateStock(
    productId: string,
    qty: number,
    refLocation: string,
    graph: Graph,
    reg: RackRegistry
  ): { allocations: AllocationStep[]; shortfall: number } {
    const p = this.searchProduct(productId);
    if (!p || qty <= 0) {
      return { allocations: [], shortfall: Math.max(0, qty) };
    }

    const allocations: AllocationStep[] = [];
    const usedRacks = new Set<string>();
    let remaining = qty;

    while (remaining > 0) {
      let bestFull: RackEntry | null = null;
      let bestFullDist = 0;
      let bestAny: RackEntry | null = null;
      let bestAnyDist = 0;

      for (const r of p.racks) {
        const avail = rackAvailable(r);
        if (avail <= 0 || usedRacks.has(r.rackId)) continue;
        const loc = reg.getLocationOfRack(r.rackId);
        if (!loc) continue;
        const d = graph.shortestDistance(refLocation, loc);
        if (d === NO_ROUTE) continue;

        if (!bestAny || isBetterRack(d, r, bestAnyDist, bestAny)) {
          bestAny = r;
          bestAnyDist = d;
        }
        if (avail >= remaining && (!bestFull || isBetterRack(d, r, bestFullDist, bestFull))) {
          bestFull = r;
          bestFullDist = d;
        }
      }

      const chosen = bestFull ?? bestAny;
      if (!chosen) break;
      const take = bestFull ? remaining : rackAvailable(chosen);
      allocations.push({ rackId: chosen.rackId, qty: take });
      usedRacks.add(chosen.rackId);
      remaining -= take;
    }

    return { allocations, shortfall: remaining };
  }

  reserveStock(productId: string, rackId: string, qty: number, orderId: string): ActionResult {
    const p = this.searchProduct(productId);
    const r = p?.racks.find((entry) => entry.rackId === rackId);
    if (!r) return { ok: false, message: `Cannot reserve: product ${productId} has no rack ${rackId}.` };
    const avail = rackAvailable(r);
    if (qty <= 0 || qty > avail) {
      return {
        ok: false,
        message: `Cannot reserve ${qty} unit(s) of ${productId} on ${rackId}: only ${avail} available.`,
      };
    }
    const existing = r.reservations.find((res) => res.orderId === orderId);
    if (existing) {
      existing.qty += qty;
    } else {
      r.reservations.push({ orderId, qty });
    }
    r.reserved += qty;
    return { ok: true, message: `Reserved ${qty} x ${productId} on ${rackId} for ${orderId}.` };
  }

  releaseOrderReservations(orderId: string): number {
    let releasedTotal = 0;
    for (const p of this.getAllProducts()) {
      for (const r of p.racks) {
        let releasedOnRack = 0;
        r.reservations = r.reservations.filter((res) => {
          if (res.orderId === orderId) {
            releasedOnRack += res.qty;
            return false;
          }
          return true;
        });
        r.reserved -= releasedOnRack;
        releasedTotal += releasedOnRack;
      }
    }
    return releasedTotal;
  }

  collectStock(productId: string, rackId: string, qty: number, orderId: string): boolean {
    const p = this.searchProduct(productId);
    const r = p?.racks.find((entry) => entry.rackId === rackId);
    if (!r || qty <= 0) return false;
    const resIdx = r.reservations.findIndex((res) => res.orderId === orderId);
    if (resIdx === -1) return false;
    const rec = r.reservations[resIdx];
    if (rec.qty < qty || r.total < qty || r.reserved < qty) return false;

    r.total -= qty;
    r.reserved -= qty;
    rec.qty -= qty;
    if (rec.qty === 0) {
      r.reservations.splice(resIdx, 1);
    }
    return true;
  }
}
