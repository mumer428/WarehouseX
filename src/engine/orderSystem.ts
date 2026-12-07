import { ProductTree } from './productTree';
import { ActionResult, Order, OrderItem, OrderStatus } from './types';
import { compareIds, isValidId, parseIntStrict, splitLine } from './utils';

export function isStatusTransitionAllowed(from: OrderStatus, to: OrderStatus): boolean {
  switch (from) {
    case OrderStatus.PENDING:
      return to === OrderStatus.RESERVED || to === OrderStatus.CANCELLED;
    case OrderStatus.RESERVED:
      return (
        to === OrderStatus.ASSIGNED ||
        to === OrderStatus.PENDING ||
        to === OrderStatus.CANCELLED
      );
    case OrderStatus.ASSIGNED:
      return (
        to === OrderStatus.PARTIAL ||
        to === OrderStatus.COMPLETED ||
        to === OrderStatus.PENDING ||
        to === OrderStatus.CANCELLED
      );
    case OrderStatus.PARTIAL:
      return to === OrderStatus.COMPLETED || to === OrderStatus.PENDING;
    case OrderStatus.COMPLETED:
    case OrderStatus.CANCELLED:
      return false;
  }
}

export function getAllowedTransitions(from: OrderStatus): OrderStatus[] {
  const all = [
    OrderStatus.PENDING,
    OrderStatus.RESERVED,
    OrderStatus.ASSIGNED,
    OrderStatus.PARTIAL,
    OrderStatus.COMPLETED,
    OrderStatus.CANCELLED,
  ];
  return all.filter((s) => isStatusTransitionAllowed(from, s));
}

export function itemRemaining(it: OrderItem): number {
  return it.qty - it.delivered;
}

export function orderHasRemaining(o: Order): boolean {
  return o.items.some((it) => itemRemaining(it) > 0);
}

export function orderIsFullyDelivered(o: Order): boolean {
  if (o.items.length === 0) return false;
  return o.items.every((it) => it.delivered === it.qty);
}

export function orderHasAnyDelivery(o: Order): boolean {
  return o.items.some((it) => it.delivered > 0);
}

export function orderRemainingWeight(o: Order, tree: ProductTree): number {
  let sum = 0;
  for (const it of o.items) {
    const p = tree.searchProduct(it.productId);
    if (p) sum += itemRemaining(it) * p.unitWeight;
  }
  return sum;
}

export function orderTotalWeight(o: Order, tree: ProductTree): number {
  let sum = 0;
  for (const it of o.items) {
    const p = tree.searchProduct(it.productId);
    if (p) sum += it.qty * p.unitWeight;
  }
  return sum;
}

export function orderHeaviestRemainingUnit(o: Order, tree: ProductTree): number {
  let heaviest = 0;
  for (const it of o.items) {
    if (itemRemaining(it) <= 0) continue;
    const p = tree.searchProduct(it.productId);
    if (p && p.unitWeight > heaviest) heaviest = p.unitWeight;
  }
  return heaviest;
}

export function findOrderItem(o: Order, productId: string): OrderItem | undefined {
  return o.items.find((it) => compareIds(it.productId, productId) === 0);
}

export class OrderQueue {
  private queue: Order[] = [];

  clear(): void {
    this.queue = [];
  }

  enqueue(o: Order): void {
    this.queue.push(o);
  }

  enqueueFront(o: Order): void {
    this.queue.unshift(o);
  }

  dequeue(): Order | null {
    return this.queue.shift() ?? null;
  }

  peek(): Order | null {
    return this.queue[0] ?? null;
  }

  removeById(orderId: string): boolean {
    const idx = this.queue.findIndex((o) => o.id === orderId);
    if (idx === -1) return false;
    this.queue.splice(idx, 1);
    return true;
  }

  contains(orderId: string): boolean {
    return this.queue.some((o) => o.id === orderId);
  }

  size(): number {
    return this.queue.length;
  }

  isEmpty(): boolean {
    return this.queue.length === 0;
  }

  getAll(): Order[] {
    return this.queue;
  }
}

export class OrderSystem {
  private orders: Order[] = [];
  readonly queue = new OrderQueue();

  clear(): void {
    this.orders = [];
    this.queue.clear();
  }

  getAllOrders(): Order[] {
    return this.orders;
  }

  findOrder(rawOrderId: string): Order | undefined {
    const orderId = rawOrderId.trim().toUpperCase();
    return this.orders.find((o) => compareIds(o.id, orderId) === 0);
  }

  private parseItem(
    piece: string,
    tree: ProductTree
  ): { ok: boolean; productId: string; qty: number; reason: string } {
    const parts = splitLine(piece, ':', 3);
    if (parts.length !== 2) {
      return {
        ok: false,
        productId: '',
        qty: 0,
        reason: `item '${piece}' must look like ProductID:quantity`,
      };
    }
    const productId = parts[0].toUpperCase();
    if (!productId) {
      return { ok: false, productId: '', qty: 0, reason: `item '${piece}' has no product ID` };
    }
    const qtyRes = parseIntStrict(parts[1]);
    if (!qtyRes.ok) {
      return {
        ok: false,
        productId,
        qty: 0,
        reason: `quantity '${parts[1]}' is not a whole number`,
      };
    }
    if (qtyRes.value <= 0) {
      return {
        ok: false,
        productId,
        qty: 0,
        reason: `quantity must be greater than 0 (item '${piece}')`,
      };
    }
    if (!tree.searchProduct(productId)) {
      return {
        ok: false,
        productId,
        qty: 0,
        reason: `product ${productId} does not exist`,
      };
    }
    return { ok: true, productId, qty: qtyRes.value, reason: '' };
  }

  loadOrders(
    content: string,
    tree: ProductTree,
    fileName = 'orders.txt',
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
      const orderId = (parts[0] ?? '').toUpperCase();
      const custId = (parts[1] ?? '').toUpperCase();

      if (parts.length !== 3) {
        onLog?.(
          'warn',
          `[${fileName} line ${lineNo}] REJECTED: expected 3 fields (OrderID,CustomerID,items) but found ${parts.length}`
        );
        rejected++;
        return;
      }
      if (!isValidId(orderId, 'O')) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: invalid order ID '${parts[0]}' (must be O + digits)`);
        rejected++;
        return;
      }
      if (!isValidId(custId, 'CU')) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: invalid customer ID '${parts[1]}' (must be CU + digits)`);
        rejected++;
        return;
      }
      if (this.findOrder(orderId)) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: duplicate order ID ${orderId}`);
        rejected++;
        return;
      }

      const rawItems = parts[2]
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      if (rawItems.length === 0) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: the order has no items`);
        rejected++;
        return;
      }

      const parsedItems: Array<{ productId: string; qty: number }> = [];
      let itemErr = '';
      for (const piece of rawItems) {
        const res = this.parseItem(piece, tree);
        if (!res.ok) {
          itemErr = res.reason;
          break;
        }
        parsedItems.push({ productId: res.productId, qty: res.qty });
      }
      if (itemErr) {
        onLog?.('warn', `[${fileName} line ${lineNo}] REJECTED: ${itemErr}`);
        rejected++;
        return;
      }

      const order: Order = {
        id: orderId,
        customerId: custId,
        status: OrderStatus.PENDING,
        items: [],
        assignedRobotId: '',
      };
      for (const pi of parsedItems) {
        const existing = findOrderItem(order, pi.productId);
        if (existing) existing.qty += pi.qty;
        else order.items.push({ productId: pi.productId, qty: pi.qty, delivered: 0 });
      }

      this.orders.push(order);
      this.queue.enqueue(order);
      loaded++;
    });

    onLog?.('info', `${fileName}: ${loaded} order(s) loaded, ${rejected} line(s) rejected.`);
    return { loaded, rejected };
  }

  addOrder(rawOrderId: string, rawCustId: string): ActionResult<Order> {
    const orderId = rawOrderId.trim().toUpperCase();
    const custId = rawCustId.trim().toUpperCase();
    if (!isValidId(orderId, 'O')) {
      return { ok: false, message: `Cannot add order: ID '${orderId}' must be 'O' followed by digits.` };
    }
    if (!isValidId(custId, 'CU')) {
      return { ok: false, message: `Cannot add order: customer ID '${custId}' must be 'CU' followed by digits.` };
    }
    if (this.findOrder(orderId)) {
      return { ok: false, message: `Cannot add order: order ${orderId} already exists.` };
    }
    const order: Order = {
      id: orderId,
      customerId: custId,
      status: OrderStatus.PENDING,
      items: [],
      assignedRobotId: '',
    };
    this.orders.push(order);
    return { ok: true, message: `Order ${orderId} created.`, data: order };
  }

  addItemToOrder(
    rawOrderId: string,
    rawProductId: string,
    qty: number,
    tree: ProductTree
  ): ActionResult {
    const orderId = rawOrderId.trim().toUpperCase();
    const productId = rawProductId.trim().toUpperCase();
    const order = this.findOrder(orderId);
    if (!order) return { ok: false, message: `Cannot add item: order ${orderId} does not exist.` };
    if (order.status !== OrderStatus.PENDING) {
      return {
        ok: false,
        message: `Cannot add item: order ${order.id} is ${order.status} (items can only be added to a Pending order).`,
      };
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      return { ok: false, message: 'Cannot add item: quantity must be greater than 0.' };
    }
    if (!tree.searchProduct(productId)) {
      return { ok: false, message: `Cannot add item: product ${productId} does not exist.` };
    }
    const existing = findOrderItem(order, productId);
    if (existing) {
      existing.qty += qty;
    } else {
      order.items.push({ productId, qty, delivered: 0 });
    }
    return { ok: true, message: `Added ${qty} x ${productId} to order ${order.id}.` };
  }

  enqueuePending(rawOrderId: string): ActionResult {
    const orderId = rawOrderId.trim().toUpperCase();
    const order = this.findOrder(orderId);
    if (!order) return { ok: false, message: `Cannot enqueue: order ${orderId} does not exist.` };
    if (order.status !== OrderStatus.PENDING) {
      return {
        ok: false,
        message: `Cannot enqueue: order ${order.id} is ${order.status} (only Pending orders can be queued).`,
      };
    }
    if (this.queue.contains(order.id)) {
      return { ok: false, message: `Order ${order.id} is already in the queue.` };
    }
    if (!orderHasRemaining(order)) {
      return { ok: false, message: `Cannot enqueue: order ${order.id} has no items to deliver.` };
    }
    this.queue.enqueue(order);
    return { ok: true, message: `Order ${order.id} joined the rear of the queue.` };
  }

  enqueueAllPending(): number {
    let added = 0;
    for (const o of this.orders) {
      if (o.status === OrderStatus.PENDING && !this.queue.contains(o.id) && orderHasRemaining(o)) {
        this.queue.enqueue(o);
        added++;
      }
    }
    return added;
  }

  purgeCancelledFromQueue(): number {
    let removed = 0;
    const cancelledIds = this.queue
      .getAll()
      .filter((o) => o.status === OrderStatus.CANCELLED)
      .map((o) => o.id);
    for (const id of cancelledIds) {
      if (this.queue.removeById(id)) removed++;
    }
    return removed;
  }

  setStatus(orderId: string, nextStatus: OrderStatus): ActionResult {
    const order = this.findOrder(orderId);
    if (!order) return { ok: false, message: `Cannot change status: order ${orderId} does not exist.` };
    if (!isStatusTransitionAllowed(order.status, nextStatus)) {
      return {
        ok: false,
        message: `Cannot change order ${order.id} from ${order.status} to ${nextStatus}.`,
      };
    }
    if (nextStatus === OrderStatus.COMPLETED && !orderIsFullyDelivered(order)) {
      return {
        ok: false,
        message: `Cannot complete order ${order.id}: not all ordered quantities have been delivered.`,
      };
    }
    if (
      nextStatus === OrderStatus.PARTIAL &&
      (!orderHasAnyDelivery(order) || orderIsFullyDelivered(order))
    ) {
      return {
        ok: false,
        message: `Cannot mark order ${order.id} Partially Fulfilled unless some, but not all, items have been delivered.`,
      };
    }
    order.status = nextStatus;
    return { ok: true, message: `Order ${order.id} is now ${nextStatus}.` };
  }

  cancelOrder(
    rawOrderId: string,
    tree: ProductTree,
    onReleaseRobot: (robotId: string) => void,
    onRemovePlan: (orderId: string) => void
  ): ActionResult {
    const orderId = rawOrderId.trim().toUpperCase();
    const order = this.findOrder(orderId);
    if (!order) return { ok: false, message: `Cannot cancel: order ${orderId} does not exist.` };

    if (
      order.status === OrderStatus.PARTIAL ||
      order.status === OrderStatus.COMPLETED ||
      order.status === OrderStatus.CANCELLED
    ) {
      return { ok: false, message: `Cannot cancel order ${order.id}: it is ${order.status}.` };
    }
    if (orderHasAnyDelivery(order)) {
      return { ok: false, message: `Cannot cancel order ${order.id}: a delivery has already been made.` };
    }

    this.queue.removeById(order.id);
    if (order.status === OrderStatus.RESERVED || order.status === OrderStatus.ASSIGNED) {
      tree.releaseOrderReservations(order.id);
      onRemovePlan(order.id);
      if (order.assignedRobotId) {
        onReleaseRobot(order.assignedRobotId);
        order.assignedRobotId = '';
      }
    }
    order.status = OrderStatus.CANCELLED;
    return { ok: true, message: `Order ${order.id} cancelled.` };
  }

  requeueRemainder(rawOrderId: string): ActionResult {
    const orderId = rawOrderId.trim().toUpperCase();
    const order = this.findOrder(orderId);
    if (!order) return { ok: false, message: `Cannot requeue: order ${orderId} does not exist.` };
    if (order.status !== OrderStatus.PARTIAL) {
      return {
        ok: false,
        message: `Cannot requeue: order ${order.id} is ${order.status} (it must be Partially Fulfilled).`,
      };
    }
    if (order.assignedRobotId) {
      return {
        ok: false,
        message: `Cannot requeue: order ${order.id} still has robot ${order.assignedRobotId}.`,
      };
    }
    if (!orderHasRemaining(order)) {
      return { ok: false, message: `Cannot requeue: order ${order.id} has nothing left to deliver.` };
    }
    order.status = OrderStatus.PENDING;
    this.queue.enqueue(order);
    return {
      ok: true,
      message: `Order ${order.id} is Pending again and joined the rear of the queue.`,
    };
  }

  productInUse(productId: string): boolean {
    return this.orders.some(
      (o) =>
        o.status !== OrderStatus.COMPLETED &&
        o.status !== OrderStatus.CANCELLED &&
        findOrderItem(o, productId) !== undefined
    );
  }
}
